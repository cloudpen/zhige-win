// 打包为 Windows 免安装目录（dist/ZhigeWin-win32-x64）
// 用法：npm run pack
process.env.ELECTRON_MIRROR = process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/';
const path = require('path');
const fs = require('fs');
const { packager } = require('@electron/packager');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));

(async () => {
  const appPaths = await packager({
    dir: root,
    name: 'ZhigeWin',
    executableName: 'ZhigeWin',
    platform: 'win32',
    arch: 'x64',
    out: path.join(root, 'dist'),
    overwrite: true,
    asar: true,
    icon: path.join(root, 'assets', 'icon.ico'),
    appVersion: pkg.version,
    appCopyright: 'MIT License · 枝格 Windows 版',
    win32metadata: { CompanyName: 'ZhigeWin', FileDescription: '枝格 — 画布式树状文件管理器', ProductName: '枝格 ZhigeWin', OriginalFilename: 'ZhigeWin.exe' },
    ignore: [/^\/(dist|shots|tools|\.git)(\/|$)/, /^\/README\.md$/, /^\/package-lock\.json$/],
    prune: true,
  });
  console.log('PACK_OK', appPaths.join(', '));
})().catch((e) => { console.error('PACK_FAIL', e); process.exit(1); });