import test from 'node:test';
import assert from 'node:assert/strict';
import { stripLegacyTheme } from '../lib/patch-core.mjs';

const clean = '<head><link href="/assets/native.css" rel="stylesheet"><script src="/assets/native.js"></script></head>';

test('removes the historical marker and static asset pair with either attribute order', () => {
  for (const legacy of [
    '<!-- p3r-inject --><link rel="stylesheet" href="/p3r.css"><script src="/p3r.js" defer></script>',
    "<!--  P3R-INJECT --><link href = '/p3r.css?v=1' rel=stylesheet/><script defer src = '/p3r.js#old'> \n</script>",
    '<link href=./p3r.css rel=stylesheet><script defer src=p3r.js></script>'
  ]) {
    const input = clean.replace('</head>', legacy + '</head>');
    assert.equal(stripLegacyTheme(input), clean);
    assert.equal(stripLegacyTheme(stripLegacyTheme(input)), clean);
  }
});

test('keeps unrelated asset tags and stock HTML verbatim', () => {
  const html = clean + '<script data-src="/p3r.js" src="/native.js"></script>' +
    '<link href="/assets/p3r.css"><script src="https://example.org/p3r.js"></script>';
  assert.equal(stripLegacyTheme(html), html);
  assert.equal(stripLegacyTheme(clean), clean);
});
