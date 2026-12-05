import sanitizeHtml from 'sanitize-html';

const OPTIONS = {
  allowedTags: [
    'p',
    'br',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'ul',
    'ol',
    'li',
    'h3',
    'h4',
    'a',
    'blockquote',
  ],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  transformTags: {
    // every link opens in a new tab and cannot reach back into the page
    a: (tag, attribs) => ({
      tagName: 'a',
      attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer nofollow' },
    }),
  },
};

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Formatted text from the editor, reduced to a short allow-list (no scripts, no styles, no event handlers). */
export const sanitizeRichHtml = (html) => sanitizeHtml(String(html ?? ''), OPTIONS).trim();

/**
 * What to show for a stored description. Anything written in the editor is already HTML. Older circulars hold plain
 * text, one item per line: those become a bullet list.
 */
export function richToHtml(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (/^\s*</.test(text)) return sanitizeRichHtml(text);
  const items = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return `<ul>${items.map((l) => `<li>${escapeText(l)}</li>`).join('')}</ul>`;
}
