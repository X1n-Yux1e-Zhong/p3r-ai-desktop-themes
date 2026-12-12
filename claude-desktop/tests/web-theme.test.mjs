import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { scopeCss, WEB_GUARD } from '../lib/css-scope.mjs';
import { root } from './_helpers.mjs';

test('scopeCss guards root and nested selectors without adding specificity', () => {
  const scoped = scopeCss(
    'html.cds-root :is(.model, .permission), /* comma, comment */ .with\\,comma, :root { color: red; }' +
    '@media screen { [data-name="a,b"] { display: flex; } }' +
    '@keyframes agP3rMotion { from { opacity: 0; } to { opacity: 1; } }'
  );
  assert.ok(scoped.includes(`html${WEB_GUARD}.cds-root :is(.model, .permission)`));
  assert.ok(scoped.includes('/* comma, comment */ :where(html.p3r-web-active:not(.p3r-original)) .with\\,comma'));
  assert.ok(scoped.includes(`:root${WEB_GUARD}{ color: red; }`));
  assert.ok(scoped.includes(':where(html.p3r-web-active:not(.p3r-original)) [data-name="a,b"]'));
  assert.ok(scoped.includes('@keyframes agP3rMotion { from { opacity: 0; } to { opacity: 1; } }'));
});

test('committed online assets match the 3P-to-online generator', () => {
  execFileSync(process.execPath, ['tools/build-web-theme.mjs', '--check'], { cwd: root });
});

test('online skin isolates appearance and offers recovery under the original skin', () => {
  const css = fs.readFileSync(path.join(root, 'src', 'p3r-web.css'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'src', 'p3r-web.js'), 'utf8');
  assert.match(css, /color-scheme: dark !important/);
  assert.doesNotMatch(css, /\[data-mode=|--(?:cds-font-sans|font-ui|font-claude-response):|font-variation-settings: normal !important/);
  assert.match(css, /p3r-original\) #ag-p3r-restore-tab:not\(\[hidden\]\)/);
  assert.match(js, /const \{ peek, originalSkin, \.\.\.persist \} = cfg;/);
  assert.doesNotMatch(js, /(?:setAttribute|removeAttribute)\('data-(?:mode|theme)'/);
  assert.match(js, /window\.__p3rWebCleanup = cleanup;\s*\/\/[^\n]*\s*window\.__ag_p3r_wp_cleanup = cleanup;/);
});
