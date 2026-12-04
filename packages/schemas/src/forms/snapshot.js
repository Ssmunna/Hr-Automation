import { FIELD_TYPES, compileForm } from './compile.js';

/** The frozen shape stored on a published version. Key order is fixed so the hash is stable. */
export const buildSnapshot = (fields) => ({
  fields: [...fields]
    .sort((a, b) => a.position - b.position)
    .map((f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      required: Boolean(f.required),
      config: f.config ?? {},
      isSensitive: Boolean(f.isSensitive),
      systemKey: f.systemKey ?? null,
    })),
});

const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        )
      : v;
export const canonicalJson = (snapshot) => JSON.stringify(canonical(snapshot));

/** What changed between two snapshots: shown before publishing and in version history. */
export function diffSnapshots(before, after) {
  const prev = new Map((before?.fields ?? []).map((f) => [f.key, f]));
  const next = new Map(after.fields.map((f) => [f.key, f]));
  const added = after.fields.filter((f) => !prev.has(f.key)).map((f) => f.key);
  const removed = [...prev.keys()].filter((k) => !next.has(k));
  const changed = after.fields
    .filter((f) => prev.has(f.key) && canonicalJson(prev.get(f.key)) !== canonicalJson(f))
    .map((f) => ({
      key: f.key,
      fields: Object.keys(f).filter(
        (p) => canonicalJson(prev.get(f.key)[p]) !== canonicalJson(f[p]),
      ),
    }));
  const order = (s) =>
    s.fields
      .map((f) => f.key)
      .filter((k) => prev.has(k) && next.has(k))
      .join(',');
  const reordered = Boolean(before) && order(before) !== order(after) && !added.length;
  return { added, removed, changed, reordered };
}

const KEY_RE = /^[a-z][a-z0-9_]{1,59}$/;

/** Structural checks a draft must pass before it can be published. Returns a list of human-readable problems. */
export function validateSnapshot(snapshot) {
  const problems = [];
  const keys = new Set();
  const inputs = snapshot.fields.filter((f) => f.type !== 'SECTION');
  if (!inputs.length) problems.push('The form has no fields');
  for (const f of snapshot.fields) {
    if (!FIELD_TYPES.includes(f.type)) problems.push(`${f.key}: unknown type ${f.type}`);
    if (!KEY_RE.test(f.key))
      problems.push(`${f.key}: key must be lower-case letters, digits and underscores`);
    if (keys.has(f.key)) problems.push(`${f.key}: duplicate key`);
    keys.add(f.key);
    if (!f.label?.trim()) problems.push(`${f.key}: label is empty`);
    if (f.systemKey && !f.required) problems.push(`${f.key}: a system field must stay required`);
  }
  const order = snapshot.fields.map((f) => f.key);
  for (const f of snapshot.fields) {
    const dep = f.config?.showIf?.field;
    if (dep && (!keys.has(dep) || order.indexOf(dep) >= order.indexOf(f.key)))
      problems.push(`${f.key}: "show if" must point at a field above it`);
  }
  try {
    compileForm(snapshot);
  } catch (e) {
    problems.push(e.message);
  }
  return problems;
}
