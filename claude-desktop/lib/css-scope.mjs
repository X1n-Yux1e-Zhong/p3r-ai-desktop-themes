// Minimal CSS selector scoper used to build src/p3r-web.css.
//
// The online runtime can disable every theme rule by changing classes on <html>.
// Use :where() to preserve the original selector's specificity.
//
// Handles top-level rules, @media/@supports/@layer/@container recursion, and
// leaves @keyframes/@font-face/@page untouched. No dependencies.

const PASSTHROUGH_AT = /^@(?:-webkit-)?keyframes\b|^@font-face\b|^@page\b|^@charset\b|^@import\b|^@namespace\b|^@property\b|^@counter-style\b/i;
const RECURSE_AT = /^@(?:media|supports|layer|container|document)\b/i;
export const WEB_GUARD = ':where(.p3r-web-active:not(.p3r-original))';

export function splitSelectors(list) {
  const out = [];
  let depth = 0, start = 0, quote = null;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '\\') { i++; continue; }
    if (c === '/' && list[i + 1] === '*') {
      const end = list.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { out.push(list.slice(start, i)); start = i + 1; }
  }
  out.push(list.slice(start));
  return out;
}

export function scopeSelector(selector) {
  let raw = selector;
  let prefix = '';
  const lead = /^(\s*(?:\/\*[\s\S]*?\*\/\s*)*)/.exec(raw);
  if (lead) { prefix = lead[1]; raw = raw.slice(prefix.length); }
  raw = raw.trim();
  if (!raw) return selector;
  if (/^html(?=$|[.:#\[\s>+~])/i.test(raw)) return prefix + raw.replace(/^html/i, `html${WEB_GUARD}`);
  if (/^:root(?=$|[.:#\[\s>+~])/i.test(raw)) return prefix + raw.replace(/^:root/i, `:root${WEB_GUARD}`);
  return prefix + `:where(html.p3r-web-active:not(.p3r-original)) ${raw}`;
}

function transformPrelude(prelude, body, keepSelector) {
  const head = prelude.trim();
  if (PASSTHROUGH_AT.test(head)) return `${prelude}{${body}}`;
  if (RECURSE_AT.test(head)) {
    const inner = scopeCss(body, keepSelector);
    return inner.trim() ? `${prelude}{${inner}}` : '';
  }
  if (head.startsWith('@')) return `${prelude}{${body}}`;
  const scoped = splitSelectors(prelude).filter(keepSelector).map(scopeSelector).join(',');
  return scoped ? `${scoped}{${body}}` : '';
}

export function scopeCss(css, keepSelector = () => true) {
  let out = '';
  let i = 0;
  const n = css.length;
  while (i < n) {
    // Comments and whitespace between rules.
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      const j = end < 0 ? n : end + 2;
      out += css.slice(i, j); i = j; continue;
    }
    if (/\s/.test(css[i])) { out += css[i]; i++; continue; }

    // Read the prelude up to `{` or `;` at depth 0 (ignoring strings/comments).
    let j = i, depth = 0, quote = null;
    while (j < n) {
      const c = css[j];
      if (quote) {
        if (c === '\\') { j += 2; continue; }
        if (c === quote) quote = null;
        j++; continue;
      }
      if (c === '"' || c === "'") { quote = c; j++; continue; }
      if (c === '/' && css[j + 1] === '*') {
        const end = css.indexOf('*/', j + 2);
        j = end < 0 ? n : end + 2; continue;
      }
      if (c === '(') { depth++; j++; continue; }
      if (c === ')') { depth--; j++; continue; }
      if (depth === 0 && (c === '{' || c === ';')) break;
      j++;
    }
    if (j >= n) { out += css.slice(i); break; }
    if (css[j] === ';') { out += css.slice(i, j + 1); i = j + 1; continue; }

    // Read the matching `}`.
    let k = j + 1, depth2 = 1, quote2 = null;
    while (k < n && depth2 > 0) {
      const c = css[k];
      if (quote2) {
        if (c === '\\') { k += 2; continue; }
        if (c === quote2) quote2 = null;
        k++; continue;
      }
      if (c === '"' || c === "'") { quote2 = c; k++; continue; }
      if (c === '/' && css[k + 1] === '*') {
        const end = css.indexOf('*/', k + 2);
        k = end < 0 ? n : end + 2; continue;
      }
      if (c === '{') depth2++;
      else if (c === '}') depth2--;
      k++;
    }
    if (depth2 !== 0) throw new Error('unbalanced CSS block near offset ' + i);

    const prelude = css.slice(i, j);
    const body = css.slice(j + 1, k - 1);
    out += transformPrelude(prelude, body, keepSelector);
    i = k;
  }
  return out;
}

export function assertScoped(css) {
  const opens = (css.match(/\{/g) || []).length;
  const closes = (css.match(/\}/g) || []).length;
  if (opens !== closes) throw new Error(`brace mismatch after scoping: ${opens} vs ${closes}`);
  if (!css.includes(WEB_GUARD)) throw new Error('scoping produced no guarded selectors');
  if (/^\s*html\.cds-root/m.test(css)) throw new Error('unscoped html.cds-root rule survived');
}
