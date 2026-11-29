// 用法: node build.mjs
// 把 src/p3r.css 和 src/p3r.js 复制到 dist/ 并做基本校验（非空、语法检查交给 node -c）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, 'dist');
fs.mkdirSync(dist, { recursive: true });

const css = fs.readFileSync(path.join(here, 'src', 'p3r.css'), 'utf8');
const js  = fs.readFileSync(path.join(here, 'src', 'p3r.js'), 'utf8');

if (!css.includes('cds-root')) throw new Error('p3r.css 未包含 cds-root 选择器，可能文件错了');
if (!js.includes('ag-p3r-live-wallpaper')) throw new Error('p3r.js 未包含壁纸容器，可能文件错了');
if (js.includes('__AG_') || js.includes('data-ag-theme-mode'))
  throw new Error('p3r.js 残留 Antigravity 专属标记');

fs.writeFileSync(path.join(dist, 'p3r.css'), css, 'utf8');
fs.writeFileSync(path.join(dist, 'p3r.js'),  js,  'utf8');
console.log('dist/p3r.css', fs.statSync(path.join(dist, 'p3r.css')).size, 'bytes');
console.log('dist/p3r.js ', fs.statSync(path.join(dist, 'p3r.js')).size,  'bytes');
