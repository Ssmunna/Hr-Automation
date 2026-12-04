import Handlebars from 'handlebars';
import sanitizeHtml from 'sanitize-html';
import { AppError } from '../../lib/errors.js';
import { dhakaDate } from '../../lib/time.js';

const hb = Handlebars.create();

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const toDate = (v) => (v instanceof Date ? v : new Date(v));
const dhakaParts = (v) => {
  const d = new Date(toDate(v).getTime() + 6 * 3600 * 1000);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth(),
    day: d.getUTCDate(),
    h: d.getUTCHours(),
    min: d.getUTCMinutes(),
  };
};
const pad = (n) => String(n).padStart(2, '0');

// Helper names allowed in templates (docs: 08-notifications-templates.md §5). All dates render in Dhaka time.
const HELPERS = {
  formatDate(v) {
    const p = dhakaParts(v);
    return `${p.day} ${MONTHS[p.m]} ${p.y}`;
  },
  formatTime(v) {
    const p = dhakaParts(v);
    const h12 = p.h % 12 || 12;
    return `${h12}:${pad(p.min)} ${p.h < 12 ? 'AM' : 'PM'}`;
  },
  formatDateTime(v) {
    return `${HELPERS.formatDate(v)}, ${HELPERS.formatTime(v)}`;
  },
  money(v) {
    return `BDT ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  },
  mapLink(location) {
    return new hb.SafeString(
      location?.mapUrl
        ? `<a href="${hb.escapeExpression(location.mapUrl)}">${hb.escapeExpression(location.name)}</a>`
        : hb.escapeExpression(location?.name ?? ''),
    );
  },
  ifEquals(a, b, options) {
    return a === b ? options.fn(this) : options.inverse(this);
  },
};
for (const [name, fn] of Object.entries(HELPERS)) hb.registerHelper(name, fn);
const BUILTIN_BLOCKS = new Set(['if', 'unless', 'each', 'with', 'lookup', 'log']);
const KNOWN_HELPERS = new Set([...Object.keys(HELPERS), ...BUILTIN_BLOCKS]);

/** Compiles in strict mode (a missing variable throws) with HTML escaping on. */
export const compile = (source) => hb.compile(source ?? '', { strict: true });

export function render(source, variables) {
  return compile(source)(variables);
}

/** Global variables available in every template. */
export const globalVariables = ({ companyName, appUrl, recipientName }) => ({
  company: { name: companyName },
  app: { url: appUrl },
  recipient: { name: recipientName },
  today: dhakaDate(),
});

// ---- Variable validation on publish ------------------------------------------------------------

/**
 * Every `{{path}}` in a template, with the sample scope it is resolved against. `#each` and `#with` move the
 * scope to the first item / the object, as Handlebars does at render time. Throws on invalid syntax.
 */
export function referencedPaths(source, sample) {
  const ast = hb.parse(source ?? '');
  const found = [];
  const resolve = (scope, parts) => parts.reduce((v, p) => v?.[p], scope.value);
  const climb = (scope, depth) => {
    let s = scope;
    for (let i = 0; i < depth && s; i += 1) s = s.parent;
    return s;
  };
  const walkExpr = (expr, scope) => {
    if (expr?.type === 'PathExpression')
      found.push({
        path: expr.original,
        parts: expr.parts,
        depth: expr.depth,
        data: expr.data,
        scope,
      });
    else if (expr?.type === 'SubExpression') walkCall(expr, scope);
  };
  const walkCall = (node, scope) => {
    const callee = node.path;
    const hasArgs = (node.params?.length ?? 0) > 0 || (node.hash?.pairs?.length ?? 0) > 0;
    // `{{formatDate x}}` and `{{#if x}}` call a helper; a bare `{{a.b}}` reads a variable.
    if (!(hasArgs && callee.type === 'PathExpression' && KNOWN_HELPERS.has(callee.original)))
      walkExpr(callee, scope);
    for (const p of node.params ?? []) walkExpr(p, scope);
    for (const pair of node.hash?.pairs ?? []) walkExpr(pair.value, scope);
  };
  const walkProgram = (program, scope) => {
    for (const s of program?.body ?? []) {
      if (s.type === 'MustacheStatement') walkCall(s, scope);
      else if (s.type === 'BlockStatement') {
        walkCall(s, scope);
        const target = s.params?.[0];
        let inner = scope;
        if (
          (s.path.original === 'each' || s.path.original === 'with') &&
          target?.type === 'PathExpression'
        ) {
          const outer = climb(scope, target.depth ?? 0);
          const v = outer ? resolve(outer, target.parts) : undefined;
          inner = { value: Array.isArray(v) ? v[0] : v, parent: scope };
        }
        walkProgram(s.program, inner);
        walkProgram(s.inverse, scope);
      }
    }
  };
  walkProgram(ast, { value: sample, parent: null });
  return found.map((f) => ({ ...f, resolve: () => (f.data ? true : climbValue(f)) }));

  function climbValue(f) {
    const s = climb(f.scope, f.depth ?? 0);
    return s ? resolve(s, f.parts) : undefined;
  }
}

/** The variable paths a template uses that do not exist in `sample`. */
export function findUnknownVariables(source, sample) {
  const unknown = new Set();
  for (const ref of referencedPaths(source, sample)) {
    if (ref.parts.length === 0) continue; // `this`
    if (ref.resolve() === undefined) unknown.add(ref.path);
  }
  return [...unknown];
}

/** Allow-list sanitiser for admin-authored HTML (no scripts, no event handlers). */
export function sanitizeEmailHtml(html) {
  return sanitizeHtml(html, {
    allowedTags: [
      'p',
      'br',
      'b',
      'strong',
      'i',
      'em',
      'u',
      'a',
      'ul',
      'ol',
      'li',
      'h1',
      'h2',
      'h3',
      'h4',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'div',
      'span',
      'hr',
      'img',
      'blockquote',
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      '*': ['style'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowedStyles: {
      '*': {
        color: [/^#[0-9a-f]{3,8}$/i, /^[a-z]+$/],
        'font-size': [/^\d+(px|em|rem|%)$/],
        'text-align': [/^(left|right|center)$/],
        'font-weight': [/^\w+$/],
        padding: [/^[\d\s.pxem%]+$/],
        margin: [/^[\d\s.pxem%a-z-]+$/],
        'max-width': [/^\d+(px|%)$/],
        'font-family': [/^[\w\s,'"-]+$/],
      },
    },
    // `{{{body}}}` and `{{x}}` survive because they are text, not tags.
  });
}

export function assertCompiles(source, label) {
  try {
    compile(source);
    hb.parse(source ?? '');
  } catch (e) {
    throw new AppError(
      'VALIDATION_FAILED',
      `${label} is not a valid template: ${e.message.split('\n')[0]}`,
    );
  }
}

export const stripHtml = (html) =>
  html
    .replace(/<\/(p|div|h\d|li|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
