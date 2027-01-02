// 枝格 Windows 版 · 目录卡片独立窗口脚本（v2.7.0，复刻 macOS 原版 StandaloneCardWindowController / CardToolbarView / PreviewPanelView）
(function () {
  const Z = window.Z;
  const api = window.zhige;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => Z.esc(s == null ? '' : String(s));

  const S = {
    path: '', name: '', color: '#4587d1',
    ws: { theme: 'system', appearance: 'classic', cardPalette: 'paper' }, fontSize: 11,
    showHidden: false, canUndo: false, canRedo: false, undoLabel: '', redoLabel: '',
    drives: [], home: '',
    entries: [], selected: new Set(), anchor: null,
    nav: [], navIndex: 0,
    previewVisible: false, prefPreviewW: 320, pvToken: 0, pvKey: '',
    dirEpoch: 0, dirSizeCache: new Map(),
    ready: false,
  };

  /* ---------------------------------------------- 基础工具（与主窗口状态栏一致） ---------------------------------------------- */
  const pad2 = (x) => String(x).padStart(2, '0');
  const fmtZhDate = (ms) => {
    if (!ms) return '';
    const d = new Date(ms), now = new Date();
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}月${d.getDate()}日 ${hm}` : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  };
  const typeDesc = (name, isDir) => {
    if (isDir) return '文件夹';
    const ext = Z.extOf(name || '');
    return ext ? `${ext.toUpperCase()} 文件` : '文件';
  };
  /** 与主窗口 SB.crumbs 一致：C 盘显示「本地磁盘 (C:)」，其余显示「磁盘 (X:)」 */
  const crumbs = (p) => {
    const std = String(p || '').replace(/\//g, '\\');
    const m = /^([A-Za-z]):\\(.*)$/.exec(std);
    if (!m) return [std];
    const d = (S.drives || []).find((x) => String(x.letter).toUpperCase() === m[1].toUpperCase());
    const label = d ? ((d.label ? d.label + ' ' : '') + (d.letter === 'C' ? '本地磁盘 (C:)' : `磁盘 (${d.letter}:)`)) : (m[1].toUpperCase() + ':\\');
    const rest = m[2].split('\\').filter(Boolean);
    return [label, ...rest];
  };
  const crumbsHtml = (p, trailing) => crumbs(p).map((c, i) => (i > 0 ? '<span class="sbar-sep">&gt;</span>' : '') + `<span class="${i === crumbs(p).length - 1 ? 'sbar-last' : ''}">${esc(c)}</span>`).join('') + (trailing ? `<span class="sbar-tag">${esc(trailing)}</span>` : '');
  const abbrevPath = (p) => {
    if (!p) return '';
    if (S.home && p.toLowerCase().startsWith(S.home.toLowerCase())) return '~' + p.slice(S.home.length);
    return p;
  };
  const folderText = (count, bytes) => {
    let text = count === 0 ? '空文件夹' : `共 ${count} 项`;
    if (bytes != null) text += ' · 占用 ' + Z.fmtSize(bytes);
    return text;
  };
  const isRootPath = (p) => /^[a-z]:\\?$/i.test(String(p || '')) || !Z.dirName(p) || Z.dirName(p) === p;
  const ARCHIVE_RE = /\.(zip|tar|gz|tgz|bz2|tbz2|xz|txz|7z|rar)$/i;

  /* ---------------------------------------------- 主题与窗口外观 ---------------------------------------------- */
  const hexFromCss = (v, fb) => {
    const s = String(v || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('');
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
    if (m) return '#' + [m[1], m[2], m[3]].map((x) => Math.max(0, Math.min(255, Math.round(Number(x)))).toString(16).padStart(2, '0')).join('');
    return fb || '#000000';
  };
  function applyTheme() {
    const w = Object.assign({ theme: 'system', appearance: 'classic', cardPalette: 'paper', canvasBackground: 'theme', pattern: 'none' }, S.ws || {});
    try { Z.applyTheme({ theme: w.theme, appearance: w.appearance, cardPalette: w.cardPalette, canvasBackground: 'theme', pattern: 'none' }); } catch (e) { console.warn(e); }
    document.documentElement.style.setProperty('--fs', (12.5 * (S.fontSize || 11) / 11).toFixed(2) + 'px');
    // 原生窗口按钮（叠加在标题栏右上角）配色跟随卡片标题栏
    requestAnimationFrame(() => {
      const cs = getComputedStyle(document.documentElement);
      try {
        api.standaloneSetChrome({
          color: hexFromCss(cs.getPropertyValue('--card-header'), '#ffffff'),
          symbolColor: hexFromCss(cs.getPropertyValue('--fg'), '#222222'),
          height: 40,
        });
      } catch (e) {}
    });
  }

  /* ---------------------------------------------- 轻提示 ---------------------------------------------- */
  function toast(msg, kind, ms) {
    const wrap = $('solo-toast'); if (!wrap) return;
    const el = document.createElement('div'); el.className = 'toast' + (kind ? ' ' + kind : ''); el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .25s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 280); }, ms || 1800);
  }

  /* ---------------------------------------------- 标题栏 / 快捷按钮栏 ---------------------------------------------- */
  function renderHead() {
    const name = Z.baseName(S.path) || S.path;
    S.name = name;
    $('solo-title').textContent = name;
    $('solo-title').title = S.path;
    $('solo-dot').style.background = S.color;
    const vis = visibleEntries();
    const cnt = $('solo-count');
    cnt.textContent = vis.length ? String(vis.length) : '';
    document.title = name + ' — 枝格';
    try { api.standaloneSetTitle(name + ' — 枝格'); } catch (e) {}
  }
  function updateToolbar() {
    const back = $('tb-back'), fwd = $('tb-forward'), up = $('tb-up'), hid = $('tb-hidden'), un = $('tb-undo'), re = $('tb-redo'), pv = $('tb-preview');
    back.disabled = S.navIndex <= 0; back.title = '后退';
    fwd.disabled = S.navIndex >= S.nav.length - 1; fwd.title = '前进';
    up.disabled = isRootPath(S.path); up.title = '上级文件夹';
    hid.innerHTML = Z.icon(S.showHidden ? 'eye' : 'eyeOff', 17);
    hid.classList.toggle('active', !!S.showHidden);
    hid.title = S.showHidden ? '隐藏隐藏文件（Ctrl+.）' : '显示隐藏文件（Ctrl+.）';
    un.disabled = !S.canUndo; un.title = S.canUndo ? `撤销：${S.undoLabel || ''}（Ctrl+Z）` : '撤销（Ctrl+Z）';
    re.disabled = !S.canRedo; re.title = S.canRedo ? `重做：${S.redoLabel || ''}（Ctrl+Shift+Z）` : '重做（Ctrl+Shift+Z）';
    pv.innerHTML = Z.icon('sidebarRight', 17);
    pv.classList.toggle('active', S.previewVisible);
    pv.title = S.previewVisible ? '隐藏预览面板' : '显示预览面板';
  }
  function applyState(st) {
    if (!st) return;
    S.canUndo = !!st.canUndo; S.canRedo = !!st.canRedo; S.undoLabel = st.undoLabel || ''; S.redoLabel = st.redoLabel || '';
    S.showHidden = !!st.showHidden;
    if (st.fontSize) S.fontSize = st.fontSize;
    if (st.workspace) { const changed = JSON.stringify(st.workspace) !== JSON.stringify(S.ws); S.ws = st.workspace; if (changed && S.ready) applyTheme(); }
    updateToolbar();
  }

  /* ---------------------------------------------- 目录读取与列表 ---------------------------------------------- */
  const visibleEntries = () => S.entries.filter((e) => S.showHidden || !e.hidden);
  const sortedVisible = () => visibleEntries().slice().sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return String(a.name).localeCompare(String(b.name), 'zh-CN', { numeric: true, sensitivity: 'base' });
  });

  function renderRows() {
    const rows = $('solo-rows');
    if (S.error) { rows.innerHTML = `<div class="rows-msg">无法读取此文件夹<br>${esc(S.error)}</div>`; return; }
    const list = sortedVisible();
    if (!list.length) { rows.innerHTML = `<div class="rows-msg">${S.entries.length ? '没有可显示的条目（隐藏文件已隐藏，按 Ctrl+. 显示）' : '空文件夹'}</div>`; return; }
    rows.innerHTML = list.map((e) => `<div class="row${e.hidden ? ' hidden-file' : ''}${S.selected.has(e.path) ? ' sel' : ''}" role="option" data-path="${esc(e.path)}">${Z.fileIcon(e.name, e.isDir, false)}<span class="rname">${esc(e.name)}</span><span class="rsize">${e.isDir ? '—' : Z.fmtSize(e.size || 0)}</span><span class="rdate">${esc(fmtZhDate(e.mtime))}</span></div>`).join('');
  }
  function refreshRowStates() {
    const rows = $('solo-rows');
    rows.querySelectorAll('.row').forEach((r) => r.classList.toggle('sel', S.selected.has(r.dataset.path)));
  }
  function scrollSelectedIntoView() {
    const sel = [...S.selected][0]; if (!sel) return;
    const row = [...$('solo-rows').querySelectorAll('.row')].find((r) => r.dataset.path === sel);
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  }

  async function loadDir(path, opts = {}) {
    const epoch = ++S.dirEpoch;
    const res = await api.readDir(path);
    if (epoch !== S.dirEpoch) return;
    if (!res || !res.ok) { S.entries = []; S.error = (res && res.error) || '读取失败'; }
    else { S.entries = res.entries || []; S.error = null; }
    S.path = path;
    if (opts.keepSelection) {
      const exist = new Set(S.entries.map((e) => e.path));
      S.selected = new Set([...S.selected].filter((p) => exist.has(p)));
      if (S.anchor && !exist.has(S.anchor)) S.anchor = null;
    } else { S.selected.clear(); S.anchor = null; }
    renderHead(); renderRows(); updateStatus(); updateToolbar(); refreshPreview();
    if (!S.dirSizeCache.has(path)) prefetchDirSize(path);
  }

  function navigate(path) {
    if (!path) return;
    if (S.navIndex >= 0 && S.nav[S.navIndex] === path) { loadDir(path, { keepSelection: true }); return; }
    S.nav = S.nav.slice(0, S.navIndex + 1); S.nav.push(path); S.navIndex = S.nav.length - 1;
    loadDir(path);
  }
  function goBack() { if (S.navIndex > 0) { S.navIndex--; loadDir(S.nav[S.navIndex]); } }
  function goForward() { if (S.navIndex < S.nav.length - 1) { S.navIndex++; loadDir(S.nav[S.navIndex]); } }
  function goUp() {
    const parent = Z.dirName(S.path);
    if (!parent || parent === S.path || isRootPath(S.path)) return;
    navigate(parent);
  }
  async function refreshCurrent(opts = {}) {
    S.dirSizeCache.clear();
    await loadDir(S.path, { keepSelection: opts.keepSelection !== false });
  }

  /* ---------------------------------------------- 选择与操作 ---------------------------------------------- */
  async function openEntry(e) {
    if (!e) return;
    if (e.isDir) { navigate(e.path); return; }
    if (ARCHIVE_RE.test(e.name)) { toast('压缩包请在主窗口画布中展开浏览', '', 2000); return; }
    try { await api.open(e.path); } catch (err) { toast('无法打开：' + ((err && err.message) || err), 'err', 2400); }
  }
  function afterSelectionChange() {
    refreshRowStates(); updateStatus(); refreshPreview();
  }
  function selectRange(fromPath, toPath) {
    const list = sortedVisible();
    const a = list.findIndex((e) => e.path === fromPath), b = list.findIndex((e) => e.path === toPath);
    if (a < 0 || b < 0) return;
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    S.selected.clear();
    for (let i = lo; i <= hi; i++) S.selected.add(list[i].path);
  }
  function handleRowMouseDown(e) {
    hideMenu();
    const row = e.target.closest && e.target.closest('.row');
    if (!row) {
      if (e.button === 0 && S.selected.size) { S.selected.clear(); S.anchor = null; afterSelectionChange(); }
      return;
    }
    if (e.button !== 0) return;
    const p = row.dataset.path;
    if (e.shiftKey && S.anchor) { selectRange(S.anchor, p); }
    else if (e.ctrlKey || e.metaKey) {
      if (S.selected.has(p)) S.selected.delete(p); else S.selected.add(p);
      S.anchor = p;
    } else {
      S.selected.clear(); S.selected.add(p); S.anchor = p;
    }
    afterSelectionChange();
  }
  function moveSelection(delta) {
    const list = sortedVisible(); if (!list.length) return;
    let idx = list.findIndex((e) => S.selected.has(e.path));
    if (idx < 0) idx = delta > 0 ? 0 : list.length - 1; else idx = Math.max(0, Math.min(list.length - 1, idx + delta));
    S.selected.clear(); S.selected.add(list[idx].path); S.anchor = list[idx].path;
    afterSelectionChange(); scrollSelectedIntoView();
  }
  function selectedEntries() {
    const map = new Map(S.entries.map((e) => [e.path, e]));
    return [...S.selected].map((p) => map.get(p)).filter(Boolean);
  }

  /* ---------------------------------------------- 状态栏 ---------------------------------------------- */
  function selectionText(entries) {
    if (!entries.length) return '';
    if (entries.length === 1) {
      const e = entries[0]; const parts = [];
      if (!e.isDir) parts.push(Z.fmtSize(e.size || 0));
      parts.push(typeDesc(e.name, e.isDir));
      if (e.mtime) parts.push(fmtZhDate(e.mtime));
      return parts.join(' · ');
    }
    const n = entries.length;
    let total = 0, dirs = 0, known = 0;
    for (const e of entries) { known++; if (e.isDir) { dirs++; continue; } total += (e.size || 0); }
    if (known === n && dirs === 0) return `已选 ${n} 项 · 合计 ${Z.fmtSize(total)}`;
    return `已选 ${n} 项 · 含 ${dirs} 个文件夹`;
  }
  function prefetchDirSize(path) {
    if (S.dirSizeCache.has(path)) return;
    S.dirSizeCache.set(path, null);
    api.dirSize(path).then((n) => {
      if (S.dirSizeCache.size > 80) S.dirSizeCache.delete(S.dirSizeCache.keys().next().value);
      S.dirSizeCache.set(path, typeof n === 'number' ? n : (n && n.size) || 0);
      if (S.path === path) updateStatus();
    }).catch(() => { S.dirSizeCache.set(path, 0); });
  }
  function updateStatus() {
    const sel = selectedEntries();
    const pEl = $('solo-sb-path'), sEl = $('solo-sb-stats');
    if (sel.length) {
      const first = sel[0];
      pEl.innerHTML = crumbsHtml(first.path, sel.length > 1 ? `等 ${sel.length - 1} 项` : '');
      pEl.title = first.path;
      sEl.textContent = selectionText(sel);
      sEl.title = sEl.textContent;
      return;
    }
    pEl.innerHTML = crumbsHtml(S.path, '');
    pEl.title = S.path;
    const count = visibleEntries().length;
    const bytes = S.dirSizeCache.has(S.path) ? S.dirSizeCache.get(S.path) : null;
    let text = count === 0 ? '空文件夹' : `共 ${count} 项`;
    if (bytes != null) text += ' · 占用 ' + Z.fmtSize(bytes);
    sEl.textContent = text; sEl.title = text;
  }

  /* ---------------------------------------------- 预览面板（复刻 PreviewPanelView） ---------------------------------------------- */
  const THUMB_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|tiff?|heic|mp4|mov|m4v|avi|mkv|webm|pdf)$/i;
  const TEXT_EXT = /\.(txt|text|md|markdown|swift|m|mm|h|c|cc|cpp|hpp|py|rb|js|mjs|cjs|ts|tsx|jsx|json|xml|yml|yaml|toml|ini|conf|cfg|css|scss|less|sh|zsh|bash|bat|cmd|ps1|sql|log|csv|tsv|plist|env|gitignore)$/i;
  const isThumbExt = (name) => THUMB_EXT.test(name || '');
  const isTextExt = (name) => TEXT_EXT.test(name || '');

  function previewPanel() { return $('solo-preview'); }
  function previewThumbHeight(aspect) {
    const pv = previewPanel(); const panelH = Math.max(160, pv.clientHeight - 30);
    const maxH = Math.min(460, Math.max(200, panelH * 0.58));
    if (aspect) { const contentW = Math.max(100, pv.clientWidth - 24); return Math.min(Math.max(contentW / Math.max(aspect, 0.15), 110), maxH); }
    return Math.min(92 + 20, maxH);
  }
  function paintPreview(o) {
    const pv = previewPanel();
    pv.innerHTML = `<div class="solo-pv-scroll">
      <div class="solo-pv-thumb" id="pv-thumb" style="height:${Math.round(previewThumbHeight(o.aspect))}px">${o.thumbHtml || ''}</div>
      <div class="solo-pv-name" id="pv-name" title="${esc(o.nameTip || o.name || '')}">${esc(o.name || '')}</div>
      <div class="solo-pv-kind" title="${esc(o.kind || '')}">${esc(o.kind || '')}</div>
      <div class="solo-pv-divider"></div>
      <div class="solo-pv-info">${(o.items || []).map((it) => `<div class="solo-pv-row"><span class="k">${esc(it[0])}</span><span class="v${it[2] ? ' path' : ''}"${it[2] ? ` title="${esc(it[2])}"` : ''}>${esc(it[1])}</span></div>`).join('')}</div>
      ${o.excerpt ? `<div class="solo-pv-excerpt"><div class="ex-div"></div><div class="ex-cap">文本摘录</div><pre>${esc(o.excerpt)}</pre></div>` : ''}
    </div>`;
  }
  function normalizeExcerpt(r) {
    if (!r || !r.ok || !r.text) return null;
    let text = String(r.text).replace(/\r\n?/g, '\n').trim();
    if (!text) return null;
    if (text.length > 1600) text = text.slice(0, 1600) + '…';
    return text;
  }
  const folderBytes = async (p) => { try { const n = await api.dirSize(p); return typeof n === 'number' ? n : (n && n.size) || 0; } catch { return 0; } };

  function refreshPreview() {
    if (!S.previewVisible) return;
    const token = ++S.pvToken;
    const paths = [...S.selected];
    if (paths.length > 1) renderPreviewMulti(paths, token);
    else if (paths.length === 1) renderPreviewSingle(paths[0], true, token);
    else renderPreviewSingle(S.path, false, token);
  }
  function renderPreviewMulti(paths, token) {
    const list = selectedEntries();
    const first = list[0] || { name: Z.baseName(paths[0]) || paths[0], isDir: false };
    const parents = new Set(paths.map((p) => Z.dirName(p) || p));
    const items = [];
    if (parents.size === 1) { const par = [...parents][0]; items.push(['所在位置', abbrevPath(par), par]); }
    else items.push(['所在位置', '多个位置', '']);
    paintPreview({
      thumbHtml: `<div class="pv-icon">${Z.fileIcon(first.name, first.isDir)}</div>`, aspect: null,
      name: `已选择 ${paths.length} 个项目`, kind: selectionText(list), items, excerpt: null,
    });
  }
  async function renderPreviewSingle(target, isSel, token) {
    let st = null; try { st = await api.stat(target); } catch (e) {}
    if (token !== S.pvToken) return;
    const entry = S.entries.find((e) => e.path === target);
    const isDir = st && st.ok ? st.isDir : !!(entry && entry.isDir);
    const name = Z.baseName(target) || target;
    const kind = typeDesc(name, isDir); // 与底部状态栏的类型说明保持一致（文件夹 / EXT 文件 / 文件）
    const items = [];
    if (isDir) {
      let cnt = null;
      if (isSel) { try { const r = await api.readDir(target); cnt = r && r.ok ? r.entries.length : null; } catch (e) {} }
      else cnt = visibleEntries().length;
      const bytes = await folderBytes(target);
      if (token !== S.pvToken) return;
      items.push(['大小', folderText(cnt == null ? 0 : cnt, bytes)]);
    } else {
      const size = st && st.ok ? st.size : ((entry && entry.size) || 0);
      items.push(['大小', Z.fmtSize(size || 0)]);
    }
    if (st && st.ok) { if (st.mtime) items.push(['修改时间', fmtZhDate(st.mtime)]); if (st.ctime) items.push(['创建时间', fmtZhDate(st.ctime)]); }
    const parent = Z.dirName(target) || target;
    items.push(['所在位置', abbrevPath(parent), parent]);
    const placeholder = `<div class="pv-icon">${Z.fileIcon(name, isDir)}</div>`;
    paintPreview({ name, kind, items, thumbHtml: placeholder, aspect: null, excerpt: null, nameTip: target });
    // 文本摘录（≤ 400 KB，最多 1600 字符）
    if (!isDir && isTextExt(name) && (!st || !st.ok || st.size <= 400000)) {
      try {
        const r = await api.textPreview(target, 400000);
        if (token !== S.pvToken) return;
        const ex = normalizeExcerpt(r);
        if (ex) {
          const scroll = previewPanel().querySelector('.solo-pv-scroll');
          if (scroll) { const d = document.createElement('div'); d.className = 'solo-pv-excerpt'; d.innerHTML = `<div class="ex-div"></div><div class="ex-cap">文本摘录</div><pre>${esc(ex)}</pre>`; scroll.appendChild(d); }
        }
      } catch (e) {}
    }
    // 页面缩略图：图片 / 视频 / PDF（Windows 缩略图由系统提供，失败时保留类型图标）
    if (!isDir && isThumbExt(name)) {
      try {
        const r = await api.thumb(target, 480);
        if (token !== S.pvToken) return;
        if (r && r.ok && r.dataUrl) {
          const th = $('pv-thumb'); if (!th) return;
          const aspect = r.width && r.height ? r.width / r.height : 1;
          th.style.height = Math.round(previewThumbHeight(aspect)) + 'px';
          th.innerHTML = `<img src="${r.dataUrl}" alt="${esc(name)}" draggable="false">`;
        }
      } catch (e) {}
    }
  }

  /* ---------------------------------------------- 预览面板显隐与分隔条拖动 ---------------------------------------------- */
  function layoutPreviewWidth() {
    const pv = previewPanel(); const sp = $('solo-splitter');
    if (!S.previewVisible) { pv.hidden = true; sp.hidden = true; return; }
    const maxW = Math.max(240, window.innerWidth - 360);
    const w = Math.max(240, Math.min(S.prefPreviewW, maxW));
    pv.hidden = false; sp.hidden = false; pv.style.width = w + 'px';
    const th = $('pv-thumb'); if (th) { const img = th.querySelector('img'); if (img) { const aspect = (img.naturalWidth && img.naturalHeight) ? img.naturalWidth / img.naturalHeight : null; if (aspect) th.style.height = Math.round(previewThumbHeight(aspect)) + 'px'; } }
  }
  async function setPreview(visible, expand) {
    if (visible === S.previewVisible) { if (visible) layoutPreviewWidth(); return; }
    S.previewVisible = visible;
    const width = Math.max(240, Math.min(800, S.prefPreviewW));
    try { await api.standalonePreview({ visible, width, expand: !!expand, restore: !visible }); } catch (e) {}
    layoutPreviewWidth(); updateToolbar(); refreshPreview();
  }
  function bindSplitter() {
    const sp = $('solo-splitter'); if (!sp) return;
    let startX = 0, startW = 320, dragging = false;
    const onMove = (e) => {
      if (!dragging) return;
      const dx = startX - e.clientX;                    // 向左拖 → 面板变宽
      const maxW = Math.max(240, window.innerWidth - 360);
      S.prefPreviewW = Math.max(240, Math.min(800, maxW, startW + dx));
      layoutPreviewWidth();
    };
    const onUp = async () => {
      if (!dragging) return;
      dragging = false; sp.classList.remove('dragging');
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp);
      try { await api.standalonePreview({ visible: true, width: Math.round(S.prefPreviewW), expand: false }); } catch (e) {}
    };
    sp.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true; startX = e.clientX; startW = previewPanel().getBoundingClientRect().width;
      sp.classList.add('dragging');
      window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
    });
    window.addEventListener('resize', () => { layoutPreviewWidth(); });
  }

  /* ---------------------------------------------- 右键菜单（精简：打开 / 显示于资源管理器 / 复制路径） ---------------------------------------------- */
  function hideMenu() { const m = $('solo-menu'); if (m) m.hidden = true; }
  function showMenu(x, y, entry) {
    const m = $('solo-menu');
    const items = [
      { icon: entry.isDir ? 'folderOpen' : 'external', label: entry.isDir ? '打开' : '打开（系统默认应用）', run: () => openEntry(entry) },
      { icon: 'path', label: '在资源管理器中显示', run: () => api.reveal(entry.path) },
      { icon: 'copy', label: '复制完整路径', run: () => { api.setClipboardText(entry.path); toast('已复制路径', 'ok', 1200); } },
    ];
    m.innerHTML = items.map((it, i) => `<div class="mi" data-i="${i}">${Z.icon(it.icon, 15)}<span>${esc(it.label)}</span></div>`).join('');
    m.hidden = false;
    const rect = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4)) + 'px';
    m.onclick = (e) => { const mi = e.target.closest('.mi'); if (!mi) return; hideMenu(); items[Number(mi.dataset.i)].run(); };
  }

  /* ---------------------------------------------- 快捷按钮栏命令 ---------------------------------------------- */
  async function runCommand(cmd) {
    let r = null;
    try { r = await api.standaloneCommand(cmd); } catch (e) { r = null; }
    if (!r) { toast('主窗口暂时不可用', 'err', 1800); return; }
    if (r.state) applyState(r.state);
    if (r.message) toast(r.message, 'err', 3000);
    if (r.changed) await refreshCurrent();
  }
  async function toggleHidden() { await runCommand('toggleHidden'); }

  /* ---------------------------------------------- 键盘与事件绑定 ---------------------------------------------- */
  function bindEvents() {
    const rows = $('solo-rows');
    rows.addEventListener('mousedown', handleRowMouseDown);
    rows.addEventListener('dblclick', (e) => {
      const row = e.target.closest && e.target.closest('.row'); if (!row) return;
      const ent = S.entries.find((x) => x.path === row.dataset.path); openEntry(ent);
    });
    rows.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const row = e.target.closest && e.target.closest('.row');
      if (!row) { hideMenu(); return; }
      const p = row.dataset.path;
      if (!S.selected.has(p)) { S.selected.clear(); S.selected.add(p); S.anchor = p; afterSelectionChange(); }
      const ent = S.entries.find((x) => x.path === p); if (ent) showMenu(e.clientX, e.clientY, ent);
    });
    document.addEventListener('mousedown', (e) => { const m = $('solo-menu'); if (m && !m.hidden && !m.contains(e.target)) hideMenu(); }, true);
    window.addEventListener('blur', hideMenu);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { hideMenu(); return; }
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); runCommand('undo'); return; }
      if (ctrl && ((e.shiftKey && (e.key === 'z' || e.key === 'Z')) || (!e.shiftKey && (e.key === 'y' || e.key === 'Y')))) { e.preventDefault(); runCommand('redo'); return; }
      if (ctrl && e.key === '.') { e.preventDefault(); toggleHidden(); return; }
      if (e.key === 'F5') { e.preventDefault(); refreshCurrent(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); return; }
      if (e.key === 'Home') { e.preventDefault(); const l = sortedVisible(); if (l.length) { S.selected.clear(); S.selected.add(l[0].path); S.anchor = l[0].path; afterSelectionChange(); scrollSelectedIntoView(); } return; }
      if (e.key === 'End') { e.preventDefault(); const l = sortedVisible(); if (l.length) { S.selected.clear(); S.selected.add(l[l.length - 1].path); S.anchor = l[l.length - 1].path; afterSelectionChange(); scrollSelectedIntoView(); } return; }
      if (e.key === 'Enter' || e.key === ' ') {
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const sel = selectedEntries();
        if (e.key === 'Enter' && sel.length === 1) { e.preventDefault(); openEntry(sel[0]); }
        return;
      }
      if (e.key === 'Backspace') { e.preventDefault(); goUp(); return; }
      if (ctrl && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); S.selected = new Set(sortedVisible().map((x) => x.path)); afterSelectionChange(); return; }
    });

    $('tb-back').onclick = goBack;
    $('tb-forward').onclick = goForward;
    $('tb-up').onclick = goUp;
    $('tb-hidden').onclick = toggleHidden;
    $('tb-undo').onclick = () => runCommand('undo');
    $('tb-redo').onclick = () => runCommand('redo');
    $('tb-preview').onclick = () => setPreview(!S.previewVisible, true);
    bindSplitter();
  }

  /* ---------------------------------------------- 启动 ---------------------------------------------- */
  async function init(payload) {
    if (!payload || !payload.path) return;
    S.path = payload.path; S.name = payload.name || Z.baseName(payload.path) || payload.path;
    S.color = payload.color || '#4587d1';
    S.nav = [payload.path]; S.navIndex = 0;
    applyState(payload.state);
    applyTheme();
    try { const info = await api.info(); S.drives = info.drives || []; S.home = info.home || ''; } catch (e) {}
    S.ready = true;
    updateToolbar();
    await loadDir(payload.path);
    if (payload.debugPreview) setTimeout(() => {
      setPreview(true, true);
      // 截图演示：若有 README.md 则选中它以展示文件预览与文本摘录
      const demo = sortedVisible().find((e) => !e.isDir && /^README\.md$/i.test(e.name));
      if (demo) { S.selected.clear(); S.selected.add(demo.path); S.anchor = demo.path; afterSelectionChange(); scrollSelectedIntoView(); }
    }, 350);
  }

  bindEvents();
  // 图标先绘入按钮（初始状态）
  $('tb-back').innerHTML = Z.icon('chevronLeft', 17);
  $('tb-forward').innerHTML = Z.icon('chevronRight', 17);
  $('tb-up').innerHTML = Z.icon('chevronUp', 17);
  $('tb-undo').innerHTML = Z.icon('undo', 17);
  $('tb-redo').innerHTML = Z.icon('redo', 17);
  updateToolbar();

  if (api && api.onStandaloneInit) api.onStandaloneInit((payload) => { init(payload); });
  // 供自动化自测/截图脚本探测
  window.__solo = { state: S, ready: () => !!S.ready };
})();
