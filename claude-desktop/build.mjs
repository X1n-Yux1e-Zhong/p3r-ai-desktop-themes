// 用法: node build.mjs
// 校验并复制主题源文件到 dist/：
//   src/p3r.css / p3r.js         -> 3P 网关热加载
//   src/p3r-web.css / p3r-web.js -> 官号在线壳（主进程热加载）版
//   src/p3r-main.js              -> 注入 app.asar 的主进程纯视觉钩子
// 只做静态校验，不修改任何输入文件。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assertScoped } from './lib/css-scope.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, 'src');
const dist = path.join(here, 'dist');
fs.mkdirSync(dist, { recursive: true });

const read = (name) => fs.readFileSync(path.join(src, name), 'utf8');
const parse = (name, code) => {
  new vm.Script(code, { filename: name }); // syntax gate only
  return code;
};
const fail = (msg) => { throw new Error(msg); };
const sha = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

// ---- 3P (ion-dist.asar) --------------------------------------------------
const css = read('p3r.css');
const js = parse('p3r.js', read('p3r.js'));
if (!css.includes('cds-root')) fail('p3r.css 未包含 cds-root 选择器，可能文件错了');
if (!js.includes('ag-p3r-live-wallpaper')) fail('p3r.js 未包含壁纸容器，可能文件错了');
if (js.includes('__AG_') || js.includes('data-ag-theme-mode')) fail('p3r.js 残留 Antigravity 专属标记');

// ---- 官号在线壳（主进程热加载）-------------------------------------------
const webCss = read('p3r-web.css');
const webJs = parse('p3r-web.js', read('p3r-web.js'));
const mainJs = parse('p3r-main.js', read('p3r-main.js'));

assertScoped(webCss);
if (!webCss.includes('--desktop-titlebar-inset')) fail('p3r-web.css 未读取 --desktop-titlebar-inset');
if (webCss.includes('data-p3r-gateway-name') || webCss.includes('.ag-p3r-gateway-name')) fail('p3r-web.css 残留 3P 网关栏名覆盖');
for (const needle of ['__p3rWebActive', '__p3rWebCleanup', 'ag-p3r-chk-original', '--desktop-titlebar-inset', 'readTitleOffset']) {
  if (!webJs.includes(needle)) fail(`p3r-web.js 缺少 ${needle}`);
}
if (webJs.includes('gatewayName') || webJs.includes('GATEWAY_LABEL')) fail('p3r-web.js 残留 3P 网关栏名覆盖');
if (/window\.__ag_(?!p3r_wp_cleanup\b)/.test(webJs)) fail('p3r-web.js 残留 Antigravity 全局名');
if (!webJs.includes('window.__ag_p3r_wp_cleanup = cleanup;')) fail('p3r-web.js 缺少已安装钩子的清理入口');

if (!mainJs.includes('function __p3rMainInstall(')) fail('p3r-main.js 缺少 __p3rMainInstall()');
for (const needle of ['onHeadersReceived', 'insertCSS', 'executeJavaScript', 'did-finish-load', 'mode.json', '__p3rAssetStem']) {
  if (!mainJs.includes(needle)) fail(`p3r-main.js 缺少 ${needle}`);
}
for (const banned of ['onBeforeSendHeaders', 'onBeforeRequest', 'session.cookies', 'net.request', 'Set-Cookie', 'Authorization']) {
  if (mainJs.includes(banned)) fail(`p3r-main.js 触碰红线: ${banned}`);
}

// ---- 写出 dist ------------------------------------------------------------
const outputs = {
  'p3r.css': css,
  'p3r.js': js,
  'p3r-web.css': webCss,
  'p3r-web.js': webJs,
  'p3r-main.js': mainJs
};
const manifest = {};
for (const [name, text] of Object.entries(outputs)) {
  fs.writeFileSync(path.join(dist, name), text, 'utf8');
  manifest[name] = { bytes: Buffer.byteLength(text), sha256: sha(text) };
  console.log(`dist/${name}`.padEnd(22), String(manifest[name].bytes).padStart(8), 'bytes', manifest[name].sha256.slice(0, 16));
}
fs.writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('build ok');
