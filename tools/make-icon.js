// 由原作者 macOS 版 AppIcon.iconset 生成 Windows 图标文件：
//   assets/icon.png  ← icon_512x512@2x.png（1024，与原版图标一致）
//   assets/icon.ico  ← iconset 中各尺寸 PNG 直接封装（16/32/64/128/256，PNG 压缩条目）
// 用法：node tools/make-icon.js
const fs = require('fs');
const path = require('path');

const assets = path.join(__dirname, '..', 'assets');
const set = path.join(assets, 'iconset');
const copy = (from, to) => fs.copyFileSync(path.join(set, from), path.join(assets, to));

copy('icon_512x512@2x.png', 'icon.png');

const picks = [['icon_16x16.png', 16], ['icon_32x32.png', 32], ['icon_64x64.png', 64], ['icon_128x128.png', 128], ['icon_256x256.png', 256]];
const entries = picks.map(([f, s]) => ({ s, data: fs.readFileSync(path.join(set, f)) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(entries.length, 4);
let offset = 6 + 16 * entries.length; const dir = []; const blobs = [];
for (const e of entries) {
  const d = Buffer.alloc(16);
  d.writeUInt8(e.s >= 256 ? 0 : e.s, 0); d.writeUInt8(e.s >= 256 ? 0 : e.s, 1);
  d.writeUInt8(0, 2); d.writeUInt8(0, 3);
  d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6);
  d.writeUInt32LE(e.data.length, 8); d.writeUInt32LE(offset, 12);
  offset += e.data.length; dir.push(d); blobs.push(e.data);
}
fs.writeFileSync(path.join(assets, 'icon.ico'), Buffer.concat([header, ...dir, ...blobs]));
console.log('ICON_OK', fs.statSync(path.join(assets, 'icon.png')).size, fs.statSync(path.join(assets, 'icon.ico')).size);