// asar 读写公共库：读取文件头、替换/新增文件、重写文件头并计算 Electron 校验用的头哈希。
import crypto from 'node:crypto';

export const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const BLOCK = 4194304;

export function integrity(buf) {
  const blocks = [];
  for (let o = 0; o < buf.length; o += BLOCK) blocks.push(sha(buf.subarray(o, o + BLOCK)));
  return { algorithm: 'SHA256', hash: sha(buf), blockSize: BLOCK, blocks };
}

// 文件头是 pickle 格式：[4][头 pickle 大小][负载大小][字符串长度][JSON][补齐到 4 字节]
// 数据区起点 = 8 + 头 pickle 大小（JSON 长度不是 4 的倍数时，后面有填充字节）
export function readAsar(buf) {
  const strLen = buf.readUInt32LE(12);
  const dataBase = 8 + buf.readUInt32LE(4);
  const headerStr = buf.subarray(16, 16 + strLen);
  const header = JSON.parse(headerStr.toString('utf8'));
  const node = (p) => {
    let d = header;
    for (const part of p.split('/')) { d = d.files?.[part]; if (!d) return undefined; }
    return d;
  };
  const read = (p) => {
    const e = node(p);
    if (!e || e.files || e.unpacked) throw new Error('asar 里没有可读的文件: ' + p);
    const at = dataBase + Number(e.offset);
    return buf.subarray(at, at + e.size);
  };
  return { buf, header, dataBase, headerHash: sha(headerStr), node, read };
}

// edits: { '路径': Buffer | null }。null 删除目录项，原数据区和其他文件偏移保留。
export function rebuildAsar(asar, edits) {
  if (Object.keys(edits).length === 0) {
    return { buf: asar.buf, oldHash: asar.headerHash, newHash: asar.headerHash };
  }
  const header = structuredClone(asar.header);
  let dataLen = asar.buf.length - asar.dataBase;
  const appended = [];
  for (const [p, content] of Object.entries(edits)) {
    const parts = p.split('/');
    const name = parts.pop();
    let dir = header;
    for (const part of parts) { dir = dir.files?.[part]; if (!dir?.files) throw new Error('asar 里没有目录: ' + p); }
    const old = dir.files[name];
    if (old && (old.files || old.unpacked)) throw new Error('不能替换目录或 unpacked 文件: ' + p);
    if (content === null) { delete dir.files[name]; continue; }
    dir.files[name] = { ...(old || {}), size: content.length, offset: String(dataLen), integrity: integrity(content) };
    appended.push(content);
    dataLen += content.length;
  }
  // JSON 用空格补齐到 4 字节，这样就没有填充字节，头哈希 = sha256(JSON)
  let json = JSON.stringify(header);
  while (Buffer.byteLength(json) % 4) json += ' ';
  const jb = Buffer.from(json, 'utf8');
  const pre = Buffer.alloc(16);
  pre.writeUInt32LE(4, 0);
  pre.writeUInt32LE(jb.length + 8, 4);
  pre.writeUInt32LE(jb.length + 4, 8);
  pre.writeUInt32LE(jb.length, 12);
  const buf = Buffer.concat([pre, jb, asar.buf.subarray(asar.dataBase), ...appended]);
  return { buf, oldHash: asar.headerHash, newHash: sha(jb) };
}

// 把 exe 里的旧头哈希原位换成新头哈希；必须恰好出现一次
export function swapHash(exe, oldHash, newHash, label) {
  const needle = Buffer.from(oldHash, 'ascii');
  const at = exe.indexOf(needle);
  if (at < 0) throw new Error(`claude.exe 里找不到 ${label} 的头哈希`);
  if (exe.indexOf(needle, at + 1) >= 0) throw new Error(`claude.exe 里 ${label} 的头哈希出现多次，不敢替换`);
  Buffer.from(newHash, 'ascii').copy(exe, at);
  return at;
}
