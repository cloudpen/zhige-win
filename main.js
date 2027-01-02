// 枝格 Windows 版 · Electron 主进程
// 负责：窗口管理、全部文件系统能力（读取 / 移动 / 复制 / 重命名 / 回收站 / 压缩解压 / 检索 / 预览）与持久化。
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, clipboard, Menu, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const AdmZip = require('adm-zip');

const APP_NAME = '枝格';
const isScreenshot = process.argv.includes('--screenshot');
let mainWindow = null;
// v2.7.0：目录卡片独立窗口（最大化时托出为类 Finder 的独立窗口；主窗口随之隐藏，关闭即还原回画布）
let standaloneWin = null;
let standaloneFrameBeforePreview = null;
if (isScreenshot || process.argv.includes('--selftest')) {
  // 截图/自测使用临时配置目录，避免污染真实工作区
  const tmpProfile = path.join(os.tmpdir(), 'zhige-win-shot-profile');
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
  fs.mkdirSync(tmpProfile, { recursive: true });
  app.setPath('userData', tmpProfile);
}

/* ---------------------------------- 存储路径 ---------------------------------- */
const dataDir = () => path.join(app.getPath('userData'));
const storeFile = () => path.join(dataDir(), 'workspaces.json');
const logFile = () => path.join(dataDir(), 'operation_log.json');
const trashDir = () => path.join(dataDir(), 'trash');
const trashIndex = () => path.join(trashDir(), 'index.json');

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/* ---------------------------------- 工具函数 ---------------------------------- */
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  let candidate = path.join(dir, name);
  if (!fs.existsSync(candidate)) return candidate;
  for (const suffix of [' 副本', ' 副本 2', ' 副本 3', ' 副本 4', ' 副本 5']) {
    candidate = path.join(dir, base + suffix + ext);
    if (!fs.existsSync(candidate)) return candidate;
  }
  let i = 6;
  while (fs.existsSync((candidate = path.join(dir, `${base} 副本 ${i}${ext}`)))) i++;
  return candidate;
}
function uniqueName(dir, name) {
  return path.basename(uniquePath(dir, name));
}
function isSubPath(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
function validName(name) {
  if (!name || !name.trim()) return false;
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name)) return false;
  if (/[. ]+$/.test(name)) return false;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name)) return false;
  return true;
}
async function movePath(src, dst) {
  try {
    await fsp.rename(src, dst);
  } catch (e) {
    if (e.code !== 'EXDEV' && e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
    await fsp.cp(src, dst, { recursive: true, force: false, errorOnExist: false, filter: (s) => !fs.lstatSync(s).isSymbolicLink() });
    await fsp.rm(src, { recursive: true, force: true });
  }
}
function dirSize(p) {
  let total = 0;
  try {
    const st = fs.lstatSync(p);
    if (!st.isDirectory()) return st.size;
    for (const name of fs.readdirSync(p)) {
      try { total += dirSize(path.join(p, name)); } catch {}
    }
  } catch {}
  return total;
}

/* ---------------------------------- 回收站（应用内，可撤销） ---------------------------------- */
function ensureTrash() { fs.mkdirSync(trashDir(), { recursive: true }); }
function loadTrash() { return readJSON(trashIndex(), []); }
function saveTrash(list) { ensureTrash(); writeJSON(trashIndex(), list); }

function trashPaths(paths) {
  ensureTrash();
  const list = loadTrash();
  const moved = [];
  for (const p of paths) {
    try {
      const st = fs.lstatSync(p);
      const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
      const stored = path.join(trashDir(), id + '.bin');
      fs.renameSync(p, stored);
      const rec = { id, name: path.basename(p), originalPath: p, stored, isDir: st.isDirectory(), deletedAt: Date.now() };
      list.push(rec);
      moved.push(rec);
    } catch (e) {
      moved.push({ error: e.message, originalPath: p });
    }
  }
  saveTrash(list);
  return moved;
}
function restoreTrash(ids) {
  const list = loadTrash();
  const out = [];
  for (const id of ids) {
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) continue;
    const rec = list[idx];
    try {
      let dst = rec.originalPath;
      if (fs.existsSync(dst)) dst = uniquePath(path.dirname(dst), path.basename(dst));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.renameSync(rec.stored, dst);
      list.splice(idx, 1);
      out.push({ ok: true, restoredTo: dst, originalPath: rec.originalPath });
    } catch (e) { out.push({ ok: false, error: e.message }); }
  }
  saveTrash(list);
  return out;
}
function purgeTrash(ids) {
  let list = loadTrash();
  if (!ids || !ids.length) ids = list.map((r) => r.id);
  for (const id of ids) {
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) continue;
    try { fs.rmSync(list[idx].stored, { recursive: true, force: true }); } catch {}
    list.splice(idx, 1);
  }
  saveTrash(list);
  return list;
}

/* ---------------------------------- 操作记录 ---------------------------------- */
function appendLog(entry) {
  let list = readJSON(logFile(), []);
  list.push({ time: Date.now(), ...entry });
  if (list.length > 3000) list = list.slice(-3000);
  try { writeJSON(logFile(), list); } catch {}
}

/* ---------------------------------- 文件检索 ---------------------------------- */
const searchTasks = new Map();
const SKIP_DIRS = new Set(['$recycle.bin', 'system volume information', 'windows', 'windowsapps', 'winsxs', 'node_modules', '$windows.~bt', '$windows.~ws', 'msocache', 'programdata', 'recovery', 'perflogs', 'config.msi']);
const KIND_EXT = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'tif', 'tiff', 'heic', 'avif', 'psd'],
  doc: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'rtf', 'csv', 'epub', 'odt', 'ods', 'odp', 'wps', 'et', 'dps', 'log'],
  media: ['mp4', 'mov', 'mkv', 'avi', 'wmv', 'flv', 'webm', 'm4v', 'mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'wma', 'ape'],
  archive: ['zip', '7z', 'rar', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'iso', 'cab'],
  code: ['js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'kt', 'html', 'htm', 'css', 'scss', 'less', 'json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'sh', 'bat', 'ps1', 'sql', 'vue', 'svelte', 'lua', 'dart'],
};
const TEXT_EXT = new Set([...KIND_EXT.doc, ...KIND_EXT.code, 'jsonc', 'cfg', 'conf', 'env', 'properties', 'gitignore', 'editorconfig'].map((s) => s.toLowerCase()));
const MAX_CONTENT_BYTES = 2 * 1024 * 1024;

function parseQuery(raw) {
  const tokens = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m;
  while ((m = re.exec(raw))) tokens.push(m[1] ?? m[2]);
  const q = { nameTerms: [], ext: null, kind: null, sizeMin: null, sizeMax: null, after: null, before: null, content: null, tag: null };
  for (const t of tokens) {
    const lower = t.toLowerCase();
    if (lower.startsWith('ext:')) q.ext = lower.slice(4).replace(/^\./, '').split(',').filter(Boolean);
    else if (lower.startsWith('kind:')) q.kind = lower.slice(5);
    else if (lower.startsWith('size:')) {
      const mm = /^size:(>=|<=|>|<)?\s*([\d.]+)\s*(kb|mb|gb|b)?$/i.exec(t);
      if (mm) {
        const mult = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[(mm[3] || 'b').toLowerCase()];
        const val = parseFloat(mm[2]) * mult;
        if (mm[1] === '<' || mm[1] === '<=') q.sizeMax = val; else q.sizeMin = val;
      }
    } else if (lower.startsWith('dm:')) {
      const mm = /^dm:(>=|<=|>|<)?(.+)$/.exec(t);
      if (mm) { const ts = Date.parse(mm[2]); if (!isNaN(ts)) { if (mm[1] === '<' || mm[1] === '<=') q.before = ts; else q.after = ts; } }
    } else if (lower.startsWith('tag:')) q.tag = t.slice(4);
    else if (lower.startsWith('content:')) q.content = t.slice(8);
    else q.nameTerms.push(lower);
  }
  return q;
}
function kindMatches(kind, ext, isDir) {
  if (!kind) return true;
  if (kind === 'folder') return isDir;
  if (isDir) return false;
  if (kind === 'image') return KIND_EXT.image.includes(ext);
  if (kind === 'document' || kind === 'doc') return KIND_EXT.doc.includes(ext);
  if (kind === 'media') return KIND_EXT.media.includes(ext);
  if (kind === 'archive') return KIND_EXT.archive.includes(ext);
  if (kind === 'code') return KIND_EXT.code.includes(ext);
  return true;
}
function looksText(file, size) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (TEXT_EXT.has(ext)) return true;
  if (size > 512 * 1024) return false;
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(512);
    const n = fs.readSync(fd, buf, 0, 512, 0);
    fs.closeSync(fd);
    for (let i = 0; i < n; i++) if (buf[i] === 0) return false;
    return true;
  } catch { return false; }
}

async function runSearch(taskId, payload, sender) {
  const q = parseQuery(payload.query || '');
  const includeContent = !!payload.includeContent || q.content !== null;
  const roots = (payload.roots || []).filter((r) => r && fs.existsSync(r));
  const truncated = { value: false };
  const hits = [];
  const started = Date.now();
  const maxResults = payload.maxResults || 3000;
  const contentTerms = [q.content, ...(includeContent && q.nameTerms.length ? q.nameTerms : [])].filter(Boolean);
  let pending = [];
  let lastFlush = Date.now();
  const flush = (force) => {
    if (!pending.length) return;
    if (!force && pending.length < 24 && Date.now() - lastFlush < 120) return;
    sender.send('search:batch', { taskId, hits: pending });
    pending = []; lastFlush = Date.now();
  };
  const cancelled = () => searchTasks.get(taskId)?.cancelled;
  const stack = roots.map((r) => ({ dir: r, depth: 0 }));
  let visited = 0;
  while (stack.length && !cancelled()) {
    const { dir, depth } = stack.pop();
    let ents;
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const ent of ents) {
      if (cancelled()) break;
      const full = path.join(dir, ent.name);
      const isDir = ent.isDirectory();
      visited++;
      let st = null;
      try { st = await fsp.lstat(full); } catch { continue; }
      if (isDir) {
        if (depth < 24 && !ent.isSymbolicLink() && !(depth === 0 && roots.length && roots.some((r) => r.length <= 3) && SKIP_DIRS.has(ent.name.toLowerCase()))) {
          if (!['$recycle.bin', 'system volume information', 'node_modules', '.git'].includes(ent.name.toLowerCase())) stack.push({ dir: full, depth: depth + 1 });
        }
      }
      const nameLower = ent.name.toLowerCase();
      const ext = isDir ? '' : path.extname(ent.name).slice(1).toLowerCase();
      // 过滤条件
      if (q.ext && (isDir || !q.ext.includes(ext))) continue;
      if (q.kind && !kindMatches(q.kind, ext, isDir)) continue;
      if (q.sizeMin !== null && (isDir || st.size < q.sizeMin)) continue;
      if (q.sizeMax !== null && (isDir || st.size > q.sizeMax)) continue;
      if (q.after !== null && st.mtimeMs < q.after) continue;
      if (q.before !== null && st.mtimeMs > q.before) continue;
      let score = 0;
      let nameOk = true;
      for (const term of q.nameTerms) {
        const idx = nameLower.indexOf(term);
        if (idx < 0) { nameOk = false; break; }
        score += idx === 0 ? 12 : 8;
        if (nameLower === term) score += 20;
      }
      let matchedInContent = false;
      let snippet = '';
      if (!nameOk) {
        if (!includeContent || isDir || st.size > MAX_CONTENT_BYTES || !contentTerms.length) continue;
        if (!looksText(full, st.size)) continue;
        try {
          const text = (await fsp.readFile(full, 'utf8')).toLowerCase();
          if (!contentTerms.every((t) => text.includes(t))) continue;
          matchedInContent = true;
          score = 4;
          const pos = text.indexOf(contentTerms[contentTerms.length - 1]);
          snippet = text.slice(Math.max(0, pos - 20), pos + 60).replace(/\s+/g, ' ').trim();
        } catch { continue; }
      } else if (includeContent && q.content) {
        if (isDir || st.size > MAX_CONTENT_BYTES || !looksText(full, st.size)) continue;
        try {
          const text = (await fsp.readFile(full, 'utf8')).toLowerCase();
          if (!text.includes(q.content.toLowerCase())) continue;
        } catch { continue; }
      }
      score += Math.min(6, Math.log10(st.size + 10));
      hits.push({ name: ent.name, path: full, isDir, size: isDir ? null : st.size, mtime: st.mtimeMs, score, matchedInContent, snippet });
      pending.push(hits[hits.length - 1]);
      flush(false);
      if (hits.length >= maxResults) { truncated.value = true; break; }
    }
    if (truncated.value) break;
  }
  hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'zh-CN'));
  flush(true);
  const top = hits.slice(0, maxResults);
  sender.send('search:done', { taskId, hits: top, total: top.length, truncated: truncated.value, visited, elapsed: Date.now() - started, cancelled: cancelled() });
  searchTasks.delete(taskId);
}

/* ---------------------------------- 压缩包卡片浏览（复刻 ArchiveBrowser.swift） ---------------------------------- */
// 双击压缩包时不解压到原目录、也不改动压缩包本身：内容在隐藏缓存目录中展开，卡片像普通目录一样可逐层打开。
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz']);
const ARCHIVE_META = '.zhige-archive-meta';
const archiveCacheBase = () => path.join(dataDir(), 'archive-cache');
function archiveContentRoot(dir) {
  try {
    const items = fs.readdirSync(dir).filter((n) => n !== ARCHIVE_META && !n.startsWith('._') && n !== '.DS_Store');
    if (items.length === 1) {
      const cand = path.join(dir, items[0]);
      try { if (fs.statSync(cand).isDirectory()) return cand; } catch {}
    }
  } catch {}
  return dir;
}
async function archiveExpand(archivePath) {
  let st;
  try { st = fs.statSync(archivePath); } catch { return { ok: false, error: '无法读取压缩包信息' }; }
  if (st.isDirectory()) return { ok: false, error: '不是压缩包文件' };
  const base = archiveCacheBase();
  fs.mkdirSync(base, { recursive: true });
  const token = `${archivePath}|${st.size}|${Math.floor(st.mtimeMs / 1000)}`;
  const digest = crypto.createHash('sha1').update(token).digest('hex');
  const slot = path.join(base, digest);
  const marker = path.join(base, digest + '.meta');   // 标记放在缓存槽之外，槽内只有压缩包内容
  const metaText = token + '\n' + slot;
  try {
    if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === metaText && fs.existsSync(slot)) {
      return { ok: true, root: archiveContentRoot(slot), archivePath };
    }
  } catch {}
  const tmp = path.join(os.tmpdir(), 'zhige-archive-' + crypto.randomBytes(6).toString('hex'));
  try {
    fs.mkdirSync(tmp, { recursive: true });
    const ext = path.extname(archivePath).slice(1).toLowerCase();
    if (ext === 'zip') {
      const zip = new AdmZip(archivePath);
      const target = path.resolve(tmp);
      for (const e of zip.getEntries()) {
        const p = path.resolve(target, e.entryName);
        if (!p.startsWith(target + path.sep) && p !== target) { fs.rmSync(tmp, { recursive: true, force: true }); return { ok: false, error: '压缩包包含非法路径' }; }
      }
      await new Promise((resolve, reject) => zip.extractAllToAsync(tmp, true, false, (err) => (err ? reject(err) : resolve())));
    } else if (['tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz'].includes(ext)) {
      // Windows 10 1803+ 自带 bsdtar：支持 tar / gz / tgz / bz2 / xz
      const r = spawnSync('tar.exe', ['-xf', archivePath, '-C', tmp], { windowsHide: true, encoding: 'utf8' });
      if (r.error || r.status !== 0) { fs.rmSync(tmp, { recursive: true, force: true }); return { ok: false, error: (r.error && r.error.message) || (r.stderr || '').trim() || '无法展开压缩包' }; }
    } else {
      fs.rmSync(tmp, { recursive: true, force: true });
      return { ok: false, error: 'Windows 版暂只支持在卡片中展开 zip / tar / gz / tgz / bz2 / xz' };
    }
    if (fs.existsSync(slot)) fs.rmSync(slot, { recursive: true, force: true });
    fs.renameSync(tmp, slot);
    fs.writeFileSync(marker, metaText, 'utf8');
    return { ok: true, root: archiveContentRoot(slot), archivePath };
  } catch (e) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    return { ok: false, error: e.message || String(e) };
  }
}

/* ---------------------------------- 新建文件（复刻 NewFileTemplates.swift） ---------------------------------- */
const TEMPLATE_DIR = () => path.join(__dirname, 'assets', 'templates');
function createFileFromTemplate(dir, fileName, payload) {
  try {
    if (!fs.existsSync(dir)) return { ok: false, error: '目标目录不存在' };
    if (!validName(fileName)) return { ok: false, error: 'invalid' };
    const dst = uniquePath(dir, fileName);
    let data = Buffer.alloc(0);
    const p = payload || {};
    if (p.kind === 'builtin') {
      const f = path.join(TEMPLATE_DIR(), path.basename(p.resource || ''));
      if (fs.existsSync(f)) data = fs.readFileSync(f);
    } else if (p.kind === 'text') {
      data = Buffer.from(String(p.text || ''), 'utf8');
    } else if (p.kind === 'base64') {
      data = Buffer.from(String(p.data || ''), 'base64');
    }
    fs.writeFileSync(dst, data);
    return { ok: true, path: dst, name: path.basename(dst) };
  } catch (e) { return { ok: false, error: e.message }; }
}

/* ---------------------------------- 打开指定路径：~ 展开与目录补全 ---------------------------------- */
function expandUserPath(input) {
  let s = String(input || '').trim().replace(/^"|"$/g, '');
  if (!s) return '';
  if (s === '~') return os.homedir();
  if (/^~[\\/]/.test(s)) s = path.join(os.homedir(), s.slice(2));
  s = s.replace(/\//g, path.sep);
  if (!path.isAbsolute(s)) s = path.join(os.homedir(), s);
  return path.normalize(s);
}
function completePath(input) {
  const raw = String(input || '').trim().replace(/^"|"$/g, '').replace(/\//g, path.sep);
  if (!raw) return { dir: '', prefix: '', suggestions: [] };
  const expanded = /^~([\\/]|$)/.test(raw) ? path.join(os.homedir(), raw.slice(1).replace(/^[\\/]/, '')) : raw;
  let dir = expanded, prefix = '';
  try {
    if (fs.existsSync(expanded) && fs.statSync(expanded).isDirectory() && /[\\/]$/.test(raw)) { dir = expanded; prefix = ''; }
    else { dir = path.dirname(expanded); prefix = path.basename(expanded); if (dir === expanded) { dir = path.dirname(dir); prefix = path.basename(expanded); } }
  } catch { return { dir: '', prefix: '', suggestions: [] }; }
  let names = [];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !(dir.length <= 3 && SKIP_DIRS.has(d.name.toLowerCase()))).map((d) => d.name);
  } catch { return { dir, prefix, suggestions: [] }; }
  const low = prefix.toLowerCase();
  const matched = names.filter((n) => n.toLowerCase().startsWith(low)).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  return { dir, prefix, suggestions: matched.slice(0, 60).map((n) => path.join(dir, n)) };
}
function resolvePath(input) {
  const p = expandUserPath(input);
  if (!p) return { ok: false, error: '请输入路径' };
  try {
    const st = fs.statSync(p);
    return { ok: true, path: p, isDir: st.isDirectory(), size: st.size };
  } catch (e) { return { ok: false, path: p, error: '找不到该路径' }; }
}

/* ---------------------------------- IPC 注册 ---------------------------------- */
function registerIPC() {
  ipcMain.handle('app:info', () => {
    const drives = [];
    try {
      for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
        const root = letter + ':\\';
        try { fs.accessSync(root); } catch { continue; }
        let total = 0, free = 0, label = '';
        try {
          const sf = fs.statfsSync(root);
          total = sf.bsize * sf.blocks; free = sf.bsize * sf.bavail;
        } catch {}
        drives.push({ root, letter, label, total, free });
      }
    } catch {}
    const home = os.homedir();
    const special = {};
    for (const k of ['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos']) {
      try { special[k] = app.getPath(k); } catch { special[k] = ''; }
    }
    return {
      version: app.getVersion(), electron: process.versions.electron, node: process.versions.node,
      platform: process.platform, home, special, drives: drives.sort((a, b) => (a.letter === 'C' ? -1 : b.letter === 'C' ? 1 : 0)),
      trashCount: loadTrash().length, appData: dataDir(),
    };
  });

  ipcMain.handle('store:load', () => readJSON(storeFile(), null));
  ipcMain.handle('store:save', (_e, data) => { try { writeJSON(storeFile(), data); return true; } catch (e) { return String(e.message || e); } });

  ipcMain.handle('fs:readDir', async (_e, dir) => {
    try {
      const ents = await fsp.readdir(dir, { withFileTypes: true });
      const out = [];
      for (const ent of ents) {
        const full = path.join(dir, ent.name);
        let st = null;
        try { st = await fsp.lstat(full); } catch { continue; }
        let hidden = false;
        if (process.platform === 'win32') hidden = ent.name.startsWith('.') || ent.name.startsWith('$') || /^(desktop\.ini|thumbs\.db)$/i.test(ent.name);
        out.push({ path: full, name: ent.name, isDir: ent.isDirectory(), isLink: ent.isSymbolicLink(), size: ent.isDirectory() ? null : st.size, mtime: st.mtimeMs, hidden });
      }
      return { ok: true, entries: out };
    } catch (e) { return { ok: false, error: e.message, code: e.code }; }
  });
  ipcMain.handle('fs:stat', async (_e, p) => {
    try {
      const st = await fsp.stat(p);
      return { ok: true, size: st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs || st.ctimeMs, isDir: st.isDirectory(), mode: st.mode };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:exists', (_e, p) => fs.existsSync(p));
  ipcMain.handle('fs:dirSize', (_e, p) => dirSize(p));

  ipcMain.handle('fs:open', async (_e, p) => {
    const err = await shell.openPath(p);
    return err ? { ok: false, error: err } : { ok: true };
  });
  ipcMain.handle('fs:openWith', async (_e, p) => {
    try { spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', p], { detached: true, stdio: 'ignore' }).unref(); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:reveal', (_e, p) => { shell.showItemInFolder(p); return true; });
  ipcMain.handle('fs:terminal', (_e, dir) => {
    try { spawn('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/K', 'cd /d "' + dir + '"'], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref(); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:openExternal', (_e, url) => {
    if (/^(https?:|mailto:)/i.test(url)) { shell.openExternal(url); return true; }
    return false;
  });

  ipcMain.handle('dialog:openFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, { title: '打开文件夹', properties: ['openDirectory', 'multiSelections'] });
    return res.canceled ? [] : res.filePaths;
  });
  ipcMain.handle('dialog:pickFolder', async (_e, title) => {
    const res = await dialog.showOpenDialog(mainWindow, { title: title || '选择文件夹', properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('fs:mkdir', async (_e, dir) => {
    try {
      const name = uniqueName(dir, '新建文件夹');
      const p = path.join(dir, name);
      await fsp.mkdir(p);
      return { ok: true, path: p, name };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:rename', async (_e, p, newName) => {
    if (!validName(newName)) return { ok: false, error: 'invalid' };
    try {
      const dst = path.join(path.dirname(p), newName);
      if (path.resolve(dst) === path.resolve(p)) return { ok: true, path: p };
      if (fs.existsSync(dst)) return { ok: false, error: 'exists' };
      await fsp.rename(p, dst);
      return { ok: true, path: dst };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:move', async (_e, paths, destDir) => {
    if (Array.isArray(destDir)) destDir = destDir[0];
    const out = [];
    for (const src of paths) {
      try {
        if (!fs.existsSync(src)) { out.push({ src, error: '源不存在' }); continue; }
        const same = path.dirname(path.resolve(src)) === path.resolve(destDir);
        if (isSubPath(destDir, src)) { out.push({ src, error: '不能移动到自身或其子目录' }); continue; }
        if (same) { out.push({ src, dst: src, skipped: true }); continue; }
        const dst = uniquePath(destDir, path.basename(src));
        await movePath(src, dst);
        out.push({ src, dst });
      } catch (e) { out.push({ src, error: e.message }); }
    }
    return out;
  });
  ipcMain.handle('fs:copy', async (_e, paths, destDir) => {
    const out = [];
    for (const src of paths) {
      try {
        if (!fs.existsSync(src)) { out.push({ src, error: '源不存在' }); continue; }
        if (isSubPath(destDir, src)) { out.push({ src, error: '不能复制到自身或其子目录' }); continue; }
        const dst = uniquePath(destDir, path.basename(src));
        await fsp.cp(src, dst, { recursive: true, force: false, errorOnExist: false, filter: (s) => { try { return !fs.lstatSync(s).isSymbolicLink(); } catch { return true; } } });
        out.push({ src, dst });
      } catch (e) { out.push({ src, error: e.message }); }
    }
    return out;
  });

  ipcMain.handle('trash:list', () => loadTrash());
  ipcMain.handle('trash:put', (_e, paths) => trashPaths(paths));
  ipcMain.handle('trash:restore', (_e, ids) => restoreTrash(ids));
  ipcMain.handle('trash:purge', (_e, ids) => purgeTrash(ids));
  ipcMain.handle('trash:empty', () => purgeTrash([]));

  ipcMain.handle('fs:zip', async (_e, paths, targetZip) => {
    try {
      if (!paths.length) return { ok: false, error: 'empty' };
      const baseDir = path.dirname(paths[0]);
      const zipName = targetZip || uniqueName(baseDir, (paths.length === 1 ? path.basename(paths[0], path.extname(paths[0])) : path.basename(baseDir) || '归档') + '.zip');
      const zipPath = path.join(baseDir, zipName);
      const zip = new AdmZip();
      for (const p of paths) {
        const st = fs.lstatSync(p);
        if (st.isDirectory()) zip.addLocalFolder(p, path.basename(p));
        else zip.addLocalFile(p, '');
      }
      await new Promise((resolve, reject) => zip.writeZip(zipPath, (err) => (err ? reject(err) : resolve())));
      return { ok: true, path: zipPath, name: path.basename(zipPath) };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:zipPreview', (_e, zipPath) => {
    try { const z = new AdmZip(zipPath); return { ok: true, entries: z.getEntries().map((e) => ({ name: e.entryName, isDir: e.isDirectory, size: e.header.size })) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:unzip', async (_e, zipPath, mode) => {
    try {
      const zip = new AdmZip(zipPath);
      const dir = path.dirname(zipPath);
      const base = path.basename(zipPath, path.extname(zipPath));
      let dest;
      if (mode === 'here') {
        dest = dir;
        // 防止 zip-slip：AdmZip extractAllTo 内部已做一定处理，这里再校验
        const target = path.resolve(dir);
        for (const e of zip.getEntries()) { const p = path.resolve(target, e.entryName); if (!p.startsWith(target + path.sep) && p !== target) return { ok: false, error: '压缩包包含非法路径' }; }
      } else {
        dest = path.join(dir, base);
        let i = 2; while (fs.existsSync(dest)) dest = path.join(dir, `${base} ${i++}`);
        fs.mkdirSync(dest, { recursive: true });
      }
      await new Promise((resolve, reject) => zip.extractAllToAsync(dest, true, false, (err) => (err ? reject(err) : resolve())));
      return { ok: true, dest, created: mode === 'here' ? null : dest };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('fs:textPreview', async (_e, p, maxBytes) => {
    try {
      const limit = maxBytes || 200 * 1024;
      const st = await fsp.stat(p);
      const fd = await fsp.open(p, 'r');
      const buf = Buffer.alloc(Math.min(limit, st.size));
      await fd.read(buf, 0, buf.length, 0);
      await fd.close();
      let text = buf.toString('utf8');
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      return { ok: true, text, truncated: st.size > buf.length, size: st.size };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('fs:thumb', async (_e, p, size) => {
    try {
      const img = await nativeImage.createThumbnailFromPath(p, { width: size || 1024, height: size || 1024 });
      if (img.isEmpty()) return { ok: false };
      return { ok: true, dataUrl: img.toDataURL(), width: img.getSize().width, height: img.getSize().height };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  // v2.1+ 压缩包卡片浏览
  ipcMain.handle('archive:expand', (_e, archivePath) => archiveExpand(archivePath));
  // v2.4+ 新建文件（模板）
  ipcMain.handle('fs:createFile', (_e, dir, name, payload) => createFileFromTemplate(dir, name, payload));
  ipcMain.handle('fs:clipboardText', () => { try { return clipboard.readText() || ''; } catch { return ''; } });
  ipcMain.handle('fs:setClipboardText', (_e, t) => { try { clipboard.writeText(String(t || '')); return true; } catch { return false; } });
  // v2.4+ 打开指定路径
  ipcMain.handle('path:complete', (_e, input) => completePath(input));
  ipcMain.handle('path:resolve', (_e, input) => resolvePath(input));

  ipcMain.handle('search:start', (e, taskId, payload) => { searchTasks.set(taskId, { cancelled: false }); runSearch(taskId, payload, e.sender); return true; });
  ipcMain.handle('search:cancel', (_e, taskId) => { const t = searchTasks.get(taskId); if (t) t.cancelled = true; return true; });

  ipcMain.handle('log:list', () => readJSON(logFile(), []));
  ipcMain.handle('log:append', (_e, entry) => { appendLog(entry); return true; });
  ipcMain.handle('log:clear', () => { writeJSON(logFile(), []); return true; });

  // 窗口控制
  ipcMain.handle('win:minimize', () => mainWindow.minimize());
  ipcMain.handle('win:toggleMax', () => { if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize(); return mainWindow.isMaximized(); });
  ipcMain.handle('win:close', () => mainWindow.close());
  ipcMain.handle('win:isMax', () => mainWindow.isMaximized());
  ipcMain.handle('win:setTitle', (_e, title) => { mainWindow.setTitle(title); });

  /* ---------- v2.7.0：目录卡片独立窗口 ---------- */
  // 由主窗口渲染进程发起：卡片从画布托出为独立窗口（原生标题栏按钮叠加在卡片标题栏右上角）
  ipcMain.handle('standalone:open', async (_e, payload) => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: '主窗口不可用' };
      if (standaloneWin && !standaloneWin.isDestroyed()) { try { standaloneWin.destroy(); } catch {} standaloneWin = null; }
      const rect = payload.cardRect || { x: 0, y: 0, width: 456, height: 360 };
      const wb = mainWindow.getBounds();
      const area = screen.getDisplayMatching(wb).workArea;
      const w = Math.max(640, Math.min(Math.max(rect.width, 640), area.width - 48));
      const h = Math.max(430, Math.min(Math.max(rect.height, 430), area.height - 48));
      let x = wb.x + rect.x;
      let y = wb.y + rect.y;
      x = Math.max(area.x + 12, Math.min(x, area.x + area.width - w - 12));
      y = Math.max(area.y + 12, Math.min(y, area.y + area.height - h - 12));
      const icon = (() => { const ico = path.join(__dirname, 'assets', 'icon.ico'); return fs.existsSync(ico) ? ico : path.join(__dirname, 'assets', 'icon.png'); })();
      const win = new BrowserWindow({
        x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h),
        minWidth: 480, minHeight: 320, show: false, title: payload.title || '枝格',
        icon, backgroundColor: payload.backgroundColor || '#ffffff',
        titleBarStyle: 'hidden',
        titleBarOverlay: Object.assign({ height: 40 }, payload.overlay || {}),
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          contextIsolation: true, nodeIntegration: false, sandbox: false,
          spellcheck: false, backgroundThrottling: false,
        },
      });
      standaloneWin = win;
      standaloneFrameBeforePreview = null;
      win.once('ready-to-show', () => {
        if (win.isDestroyed()) return;
        try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide(); } catch {}
        win.show();
        win.focus();
      });
      win.on('closed', () => {
        if (standaloneWin === win) standaloneWin = null;
        standaloneFrameBeforePreview = null;
        if (mainWindow && !mainWindow.isDestroyed()) {
          try { mainWindow.show(); mainWindow.focus(); } catch {}
          try { mainWindow.webContents.send('standalone:closed'); } catch {}
        }
      });
      win.webContents.once('did-finish-load', () => {
        if (win.isDestroyed()) return;
        win.webContents.send('standalone:init', Object.assign({}, payload.init || {}, {
          overlay: Object.assign({ height: 40 }, payload.overlay || {}),
          backgroundColor: payload.backgroundColor || '#ffffff',
        }));
      });
      const view = process.argv.includes('--selftest') || isScreenshot;
      if (view) win.webContents.on('console-message', (a, level, message, line, sourceId) => console.log('[standalone]', (a && a.message !== undefined) ? a.message : message));
      await win.loadFile(path.join(__dirname, 'src', 'standalone.html'));
      return { ok: true };
    } catch (e) {
      standaloneWin = null;
      return { ok: false, error: String((e && e.message) || e) };
    }
  });
  // 独立窗口快捷按钮栏 → 主窗口统一撤销栈 / 隐藏文件开关：经 executeJavaScript 在主窗口渲染进程执行并回传最新状态
  ipcMain.handle('standalone:command', async (_e, cmd) => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    try {
      return await mainWindow.webContents.executeJavaScript(`window.Z && Z.v270 ? Z.v270.handleCommand(${JSON.stringify(String(cmd || ''))}) : null`, true);
    } catch (e) { return { error: String((e && e.message) || e) }; }
  });
  ipcMain.handle('standalone:close', () => {
    if (standaloneWin && !standaloneWin.isDestroyed()) { try { standaloneWin.close(); } catch {} }
    return true;
  });
  // 原生窗口按钮配色随卡片主题
  ipcMain.handle('standalone:set-chrome', (_e, opts) => {
    if (standaloneWin && !standaloneWin.isDestroyed() && opts) {
      try { standaloneWin.setTitleBarOverlay({ color: opts.color || '#000000', symbolColor: opts.symbolColor || '#ffffff', height: opts.height || 40 }); } catch {}
    }
    return true;
  });
  // 预览面板显隐：打开时尽量向右扩展窗口让出面板宽度（保持左侧列表宽度不变），关闭时恢复原窗口帧；窗口最大化时不动窗口
  ipcMain.handle('standalone:preview', (_e, opts) => {
    const win = standaloneWin;
    if (!win || win.isDestroyed() || !opts) return { ok: false };
    try {
      const width = Math.max(240, Math.min(800, Math.round(opts.width || 320)));
      const maxed = win.isMaximized();
      if (opts.visible) {
        win.setMinimumSize(480 + width, 320);
        if (opts.expand && !maxed) {
          const b = win.getBounds();
          const area = screen.getDisplayMatching(b).workArea;
          const targetW = Math.min(b.width + width, area.width);
          const delta = targetW - b.width;
          if (delta > 1) {
            standaloneFrameBeforePreview = b;
            let x = b.x;
            if (x + targetW > area.x + area.width) x = Math.max(area.x, area.x + area.width - targetW);
            win.setBounds({ x: Math.round(x), y: b.y, width: Math.round(targetW), height: b.height });
          }
        }
      } else {
        win.setMinimumSize(480, 320);
        if (opts.restore && !maxed && standaloneFrameBeforePreview) {
          const f = standaloneFrameBeforePreview; standaloneFrameBeforePreview = null;
          if (f.width > 0) win.setBounds(f);
        }
      }
      return { ok: true, bounds: win.getBounds() };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
  ipcMain.handle('standalone:set-title', (_e, title) => { if (standaloneWin && !standaloneWin.isDestroyed()) { try { standaloneWin.setTitle(String(title || '枝格')); } catch {} } return true; });
  ipcMain.handle('debug:shot', async (_e, outPath) => {
    const img = await mainWindow.webContents.capturePage();
    fs.writeFileSync(outPath, img.toPNG());
    return true;
  });
  ipcMain.handle('debug:testDir', () => {
    const dir = path.join(os.tmpdir(), 'zhige-win-selftest');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello world 枝格自测');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'second file');
    fs.writeFileSync(path.join(dir, 'c.md'), '# 标题\n内容内容');
    fs.writeFileSync(path.join(dir, 'sub', 'd.txt'), 'inner file hello');
    return dir;
  });
}

/* ---------------------------------- 窗口 ---------------------------------- */
function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640,
    frame: false, backgroundColor: '#14161a', show: false,
    title: '枝格',
    icon: (() => { const ico = path.join(__dirname, 'assets', 'icon.ico'); return fs.existsSync(ico) ? ico : path.join(__dirname, 'assets', 'icon.png'); })(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      spellcheck: false, backgroundThrottling: false,
    },
  });
  mainWindow.once('ready-to-show', () => { mainWindow.show(); });
  mainWindow.on('maximize', () => mainWindow.webContents.send('win:state', { maximized: true }));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('win:state', { maximized: false }));
  mainWindow.on('enter-full-screen', () => mainWindow.webContents.send('win:state', { maximized: true }));
  mainWindow.on('leave-full-screen', () => mainWindow.webContents.send('win:state', { maximized: false }));
  const shotViewArg = process.argv.find((a) => a.startsWith('--shot-view='));
  const shotHash = isScreenshot ? (shotViewArg ? shotViewArg.slice(12) : 'canvas') : '';
  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'), shotHash ? { hash: 'shot=' + shotHash } : undefined);

  const argFolder = process.argv.find((a) => a.startsWith('--folder='));
  // 自测 / 截图模式下把渲染进程的 console 输出转发到终端，便于排查
  if (isScreenshot || process.argv.includes('--selftest')) {
    mainWindow.webContents.on('console-message', (a, level, message, line, sourceId) => {
      const msg = (a && a.message !== undefined) ? a.message : message;
      const src = (a && a.sourceId) || sourceId || '';
      const ln = (a && a.lineNumber) || line || '';
      console.log('[renderer]', msg, src ? `${src}:${ln}` : '');
    });
  }
  mainWindow.webContents.once('did-finish-load', () => {
    if (argFolder) mainWindow.webContents.send('app:openFolder', argFolder.slice(9));
    if (process.argv.includes('--selftest')) {
      const outArg = process.argv.find((a) => a.startsWith('--selftest-out='));
      setTimeout(async () => {
        let res;
        try { res = await mainWindow.webContents.executeJavaScript('window.__selftest ? window.__selftest() : "no selftest"', true); }
        catch (e) { res = 'ERR ' + ((e && e.message) || e); }
        const text = typeof res === 'string' ? res : JSON.stringify(res, null, 2);
        if (outArg) { try { fs.writeFileSync(outArg.slice(15), text, 'utf8'); } catch {} }
        console.log('SELFTEST_RESULT');
        console.log(text);
        app.quit();
      }, 1800);
    }
    if (isScreenshot) {
      const shotArg = process.argv.find((a) => a.startsWith('--shot-out='));
      const out = shotArg ? shotArg.slice(11) : path.join(__dirname, 'shot.png');
      const delayArg = process.argv.find((a) => a.startsWith('--shot-delay='));
      const delay = delayArg ? parseInt(delayArg.slice(13), 10) : 3200;
      setTimeout(async () => {
        try {
          const target = standaloneWin && !standaloneWin.isDestroyed() ? standaloneWin : mainWindow;
          const img = await target.webContents.capturePage(); fs.writeFileSync(out, img.toPNG());
        } catch (e) { console.error(e); }
        try { if (standaloneWin && !standaloneWin.isDestroyed()) standaloneWin.destroy(); } catch {}
        try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy(); } catch {}
        app.exit(0);
      }, delay);
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    const f = argv.find((a) => a.startsWith('--folder='));
    if (f) mainWindow.webContents.send('app:openFolder', f.slice(9));
  });
  app.whenReady().then(() => { registerIPC(); createWindow(); });
  app.on('window-all-closed', () => app.quit());
}