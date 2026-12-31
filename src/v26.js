// 枝格 Windows 版 · v2.1–v2.6.1 新功能移植（对齐 macOS 原版 CHANGELOG）
// 覆盖：新建 ▸ 模板与命名规则 / 行内重命名 / 轻量文件标记 / 待放置中转胶囊 / 拖拽废纸篓胶囊 /
//       落点预览与安全确认 / 虚拟选集卡片 / 打开指定路径 / 隐藏文件开关 / 新建文件设置页
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;
  const ws = () => Z.ws();

  /* ============================================================ 1. 新建文件模板与命名规则（NewFileTemplates.swift） ============================================================ */
  Z.DEFAULT_TEMPLATES = [
    { id: 't-txt', name: '文本文档', ext: 'txt', nameRule: '', contentKind: 'empty', content: '', enabled: true },
    { id: 't-md', name: 'Markdown 文档', ext: 'md', nameRule: '', contentKind: 'text', content: '# $name\n\n', enabled: true },
    { id: 't-rtf', name: '富文本文档', ext: 'rtf', nameRule: '', contentKind: 'text', content: '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Helvetica;}}\\f0\\fs24 }', enabled: true },
    { id: 't-csv', name: 'CSV 表格', ext: 'csv', nameRule: '', contentKind: 'empty', content: '', enabled: true },
    { id: 't-json', name: 'JSON 文件', ext: 'json', nameRule: '', contentKind: 'text', content: '{\n  \n}\n', enabled: true },
    { id: 't-docx', name: 'Word 文档', ext: 'docx', nameRule: '', contentKind: 'builtin', builtinResource: 'blank.docx', enabled: true },
    { id: 't-xlsx', name: 'Excel 表格', ext: 'xlsx', nameRule: '', contentKind: 'builtin', builtinResource: 'blank.xlsx', enabled: true },
    { id: 't-pptx', name: 'PowerPoint 演示文稿', ext: 'pptx', nameRule: '', contentKind: 'builtin', builtinResource: 'blank.pptx', enabled: true },
    { id: 't-html', name: 'HTML 网页', ext: 'html', nameRule: '', contentKind: 'text', content: '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<title>$name</title>\n</head>\n<body>\n\n</body>\n</html>\n', enabled: true },
    { id: 't-sh', name: 'Shell 脚本', ext: 'sh', nameRule: '', contentKind: 'text', content: '#!/bin/zsh\n\n', enabled: true },
  ];
  Z.templates = () => {
    const c = Z.state.collection;
    if (!Array.isArray(c.newFileTemplates) || !c.newFileTemplates.length) c.newFileTemplates = JSON.parse(JSON.stringify(Z.DEFAULT_TEMPLATES));
    return c.newFileTemplates;
  };
  Z.NAME_VARS = [
    ['$date(yyyyMMdd)', '当前日期（支持 yyyy / MM / dd / HH / mm / ss 等格式字符）'],
    ['$name', '模板名称'],
    ['$ext', '文件后缀'],
    ['$folder', '所在文件夹名'],
    ['$clipboard', '剪贴板首行文本'],
    ['$seq', '自动递增序号（从 1 起，遇到重名自动 +1）'],
    ['$n', '同 $seq，须独立成词'],
    ['$$', '输出一个 $ 字符'],
  ];
  function sanitizeName(raw) {
    let s = String(raw == null ? '' : raw);
    for (const ch of ['/', '\\', ':', '*', '?', '"', '<', '>', '|']) s = s.split(ch).join('-');
    s = s.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    while (s.endsWith('.') || s.endsWith(' ')) s = s.slice(0, -1);
    while (s.startsWith('.')) s = s.slice(1);
    if (s.length > 180) s = s.slice(0, 180);
    return s || '新建文件';
  }
  function formatDate(d, fmt) {
    const p2 = (n) => String(n).padStart(2, '0');
    const map = { yyyy: d.getFullYear(), yy: String(d.getFullYear()).slice(-2), MM: p2(d.getMonth() + 1), M: d.getMonth() + 1, dd: p2(d.getDate()), d: d.getDate(), HH: p2(d.getHours()), H: d.getHours(), hh: p2(d.getHours() % 12 || 12), mm: p2(d.getMinutes()), ss: p2(d.getSeconds()) };
    return String(fmt || 'yyyyMMdd').replace(/yyyy|yy|MM|M|dd|d|HH|H|hh|mm|ss/g, (m) => map[m] !== undefined ? String(map[m]) : m);
  }
  /** 解析命名规则（复刻 NewFileNameResolver.resolve） */
  Z.resolveRule = (pattern, ctx, sequence, clipboardText) => {
    let s = String(pattern == null ? '' : pattern);
    s = s.replace(/\$date\(([^)]*)\)/g, (_m, f) => formatDate(new Date(), f));
    s = s.split('$$').join('\u0001');
    const seq = String(sequence || 1);
    const clipLine = String(clipboardText || '').split(/\r?\n/)[0];
    const clip = sanitizeName(clipLine).slice(0, 60);
    const rep = [['$clipboard', clipLine ? clip : ''], ['$folder', Z.baseName(ctx.directory) || ''], ['$name', ctx.templateName || ''], ['$ext', ctx.ext || ''], ['$seq', seq]];
    for (const [k, v] of rep) s = s.split(k).join(v);
    s = s.replace(/\$n\b/g, seq);
    s = s.split('\u0001').join('$');
    return sanitizeName(s);
  };
  /** 生成不与目录现有项目冲突的完整文件名（$seq/$n 时递增，否则 " 2"、" 3" 附加） */
  Z.buildNewFileName = async (tpl, dir) => {
    const effectiveRule = (tpl.nameRule && tpl.nameRule.trim()) || (Z.state.collection.newFileNameRule || '').trim() || '$name';
    const ext = String(tpl.ext || '').replace(/^\./, '');
    const clip = await api.clipboardText().catch(() => '');
    const hasSeq = /\$(seq|n)\b/.test(effectiveRule);
    const candidate = (seq) => { const stem = Z.resolveRule(effectiveRule, { templateName: tpl.name, ext, directory: dir }, seq, clip); return ext ? `${stem}.${ext}` : stem; };
    if (hasSeq) {
      for (let seq = 1; seq <= 999; seq++) { const nm = candidate(seq); if (!(await api.exists(Z.joinPath(dir, nm)))) return nm; }
      return candidate(1);
    }
    const base = candidate(1);
    if (!(await api.exists(Z.joinPath(dir, base)))) return base;
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base, pe = dot > 0 ? base.slice(dot) : '';
    for (let i = 2; i <= 999; i++) { const nm = stem + ' ' + i + pe; if (!(await api.exists(Z.joinPath(dir, nm)))) return nm; }
    return base;
  };
  Z.templatePayload = (tpl, dir, nameNoExt) => {
    if (tpl.contentKind === 'builtin') return { kind: 'builtin', resource: tpl.builtinResource || '' };
    if (tpl.contentKind === 'text') return { kind: 'text', text: Z.resolveRule(tpl.content || '', { templateName: nameNoExt || tpl.name, ext: tpl.ext || '', directory: dir }, 1, '') };
    return { kind: 'empty' };
  };
  /** 从模板新建文件：创建 → 重载 → 行内重命名（只选主名）→ 可撤销 */
  Z.createFromTemplate = async (dir, tpl) => {
    if (!dir) return null;
    const name = await Z.buildNewFileName(tpl, dir);
    const payload = Z.templatePayload(tpl, dir, name.replace(/\.[^.]+$/, ''));
    const r = await api.createFile(dir, name, payload);
    if (!r.ok) { Z.toast('新建文件失败：' + (r.error === 'invalid' ? '名称包含非法字符或为保留名' : r.error), 'err'); return null; }
    Z.log('新建文件', r.path, { dst: r.path });
    let finalPath = r.path;
    Z.push({
      label: '新建 ' + r.name,
      undo: async () => { await api.trashPut([finalPath]); await Z.reloadAll(); },
      redo: async () => { const b = await api.createFile(dir, Z.baseName(finalPath), payload); if (b.ok) { const old = finalPath; finalPath = b.path; if (old !== b.path) Z.rewritePaths(old, b.path); } await Z.reloadAll(); },
    });
    await Z.reloadAll();
    const node = ws().nodes.find((n) => !n.isCollection && Z.samePath(n.path, dir));
    if (node && Z.Card.els.get(node.id) && !window.__noInlineRename) finalPath = await Z.Card.startInlineRename(node, finalPath);
    Z.toast('已新建「' + Z.baseName(finalPath) + '」', 'ok');
    return finalPath;
  };
  /** 「新建 ▸」菜单：新建文件夹 + 启用的模板 + 自定义 */
  Z.newMenuItems = (dir) => {
    const items = [{ label: '新建文件夹', icon: 'folderPlus', hint: 'Ctrl+Shift+N', action: () => Z.ops.newFolder(dir) }];
    const tpls = Z.templates().filter((t) => t.enabled !== false);
    if (tpls.length) items.push({ sep: true });
    for (const t of tpls) items.push({ label: t.name + (t.ext ? '（.' + t.ext + '）' : ''), icon: 'filePlus', action: () => Z.createFromTemplate(dir, t) });
    items.push({ sep: true });
    items.push({
      label: '自定义…', icon: 'plus', action: async () => {
        const nm = await Z.prompt({ title: '新建文件', label: '文件名（可带扩展名，如 notes.md）', value: '', placeholder: '新文件.txt', okText: '新建' });
        if (nm === null || !nm.trim()) return;
        const raw = nm.trim().replace(/[<>:"/\\|?*]/g, '-');
        const tpl = { name: raw.replace(/\.[^.]+$/, ''), ext: (Z.extOf(raw) || ''), nameRule: '$$custom', contentKind: 'empty', content: '' };
        // 自定义名称：直接用用户输入的文件名，不套用命名规则
        const r = await api.createFile(dir, raw, { kind: 'empty' });
        if (!r.ok) { Z.toast('新建文件失败：' + (r.error === 'invalid' ? '名称包含非法字符或为保留名' : r.error), 'err'); return; }
        let finalPath = r.path;
        Z.push({ label: '新建 ' + r.name, undo: async () => { await api.trashPut([finalPath]); await Z.reloadAll(); }, redo: async () => { const b = await api.createFile(dir, raw, { kind: 'empty' }); if (b.ok) finalPath = b.path; await Z.reloadAll(); } });
        await Z.reloadAll();
        const node = ws().nodes.find((n) => !n.isCollection && Z.samePath(n.path, dir));
        if (node && Z.Card.els.get(node.id)) finalPath = await Z.Card.startInlineRename(node, finalPath);
        Z.toast('已新建「' + Z.baseName(finalPath) + '」', 'ok');
      },
    });
    return items;
  };
  /** v2.1+ 新建文件夹后直接进入行内重命名 */
  Z.ops.newFolder = async (dir) => {
    const r = await api.mkdir(dir);
    if (!r.ok) { Z.toast('新建文件夹失败：' + r.error, 'err'); return null; }
    Z.log('新建文件夹', r.path, { dst: r.path });
    let finalPath = r.path;
    Z.push({ label: '新建文件夹', undo: async () => { await api.trashPut([finalPath]); await Z.reloadAll(); }, redo: async () => { await api.mkdir(dir); await Z.reloadAll(); } });
    await Z.reloadAll();
    const node = ws().nodes.find((n) => !n.isCollection && Z.samePath(n.path, dir));
    if (node && Z.Card.els.get(node.id) && !window.__noInlineRename) finalPath = await Z.Card.startInlineRename(node, finalPath);
    Z.toast('已新建文件夹「' + Z.baseName(finalPath) + '」', 'ok');
    return finalPath;
  };
  /** v2.1+ 重命名走行内编辑（回车 / F2 只选主名） */
  Z.renameEntry = async (ent) => {
    if (!ent) return;
    const w = ws();
    for (const n of w.nodes) {
      if (n.isCollection || n.isSearchCard || n.archivePath) continue;
      if (Z.samePath(Z.dirName(ent.path), n.path) && Z.Card.els.get(n.id)) {
        if (Z.isArchiveName(ent.name)) { /* 压缩包条目照常行内重命名 */ }
        await Z.Card.startInlineRename(n, ent.path);
        return;
      }
    }
    const name = await Z.prompt({ title: ent.isDir ? '重命名文件夹' : '重命名', label: '新名称', value: ent.name, okText: '重命名' });
    if (name === null || name === ent.name) return;
    await Z.ops.rename(ent.path, name.trim());
  };

  /* ============================================================ 2. 轻量文件标记（fileMarks：● 待处理 / ✓ 已完成） ============================================================ */
  Z.fileMarkOf = (p) => (ws().fileMarks || {})[p] || '';
  Z.setFileMark = (p, mark) => {
    const w = ws(); w.fileMarks = w.fileMarks || {};
    if (mark) w.fileMarks[p] = mark; else delete w.fileMarks[p];
    for (const n of w.nodes) if (!n.isCollection && !n.isSearchCard && Z.Card.els.get(n.id)) Z.Card.renderRows(n);
    Z.save();
  };
  /** 单击行首标记：无 → 待处理(●) → 已完成(✓) → 无 */
  Z.toggleFileMark = (p) => {
    const cur = Z.fileMarkOf(p);
    const next = cur === '' ? 'todo' : cur === 'todo' ? 'done' : '';
    Z.setFileMark(p, next);
    Z.toast(next === 'todo' ? '已标记为待处理' : next === 'done' ? '已标记为已完成' : '已清除标记', '', 1100);
  };

  /* ============================================================ 3. 拖拽胶囊：废纸篓 / 待放置 / 落点预览 ============================================================ */
  Z.dropRisk = (dest) => {
    const d = String(dest || '').toLowerCase().replace(/\//g, '\\').replace(/\\+$/, '');
    if (!d) return false;
    if (/^[a-z]:$/.test(d)) return true;                       // 卷根（C:\ 等）
    for (const r of ['c:\\windows', 'c:\\program files', 'c:\\program files (x86)', 'c:\\programdata', 'c:\\$recycle.bin']) {
      if (d === r || d.startsWith(r + '\\')) return true;
    }
    return false;
  };
  Z.showDragCapsules = (on) => {
    const t = document.getElementById('trash-capsule'), s = document.getElementById('staging-capsule');
    if (t) t.classList.toggle('on', !!on);
    if (s) s.classList.toggle('drag-visible', !!on);
    if (on) Z.renderStaging();
  };
  Z.showDropCapsule = (ev, text, kind) => {
    const c = document.getElementById('drop-capsule'); if (!c) return;
    if (!text || kind === 'none' || !ev) { c.classList.remove('show'); return; }
    c.textContent = text; c.dataset.kind = kind || 'ok';
    c.style.left = Math.min(window.innerWidth - 330, ev.clientX + 14) + 'px';
    c.style.top = (ev.clientY + 48) + 'px';
    c.classList.add('show');
  };
  /** v2.2+ 「待放置」中转：拖入 / 右键加入，之后「全部放置」到目标文件夹（一条撤销记录） */
  Z.stagingAdd = async (paths, items) => {
    const w = ws(); w.stagingItems = w.stagingItems || [];
    const have = new Set(w.stagingItems.map((x) => (typeof x === 'string' ? x : x.path).toLowerCase()));
    let added = 0;
    for (const it of items) {
      if (have.has(it.path.toLowerCase())) continue;
      have.add(it.path.toLowerCase());
      w.stagingItems.push({ path: it.path, name: it.name || Z.baseName(it.path), isDir: !!it.isDir, size: it.size ?? null, mtime: it.mtime || 0 });
      added++;
    }
    if (!added) { Z.toast('这些项目已在待放置中'); return 0; }
    w.stagingCollapsed = false;
    Z.save(); Z.renderStaging();
    Z.toast(`已加入待放置 ${added} 项`, 'ok');
    return added;
  };
  Z.stagingRemove = (p, opts = {}) => {
    const w = ws(); if (!w.stagingItems) return;
    const idx = w.stagingItems.findIndex((x) => (typeof x === 'string' ? x : x.path) === p);
    if (idx < 0) return;
    const [removed] = w.stagingItems.splice(idx, 1);
    if (!opts.skipUndo) Z.push({ label: '从待放置移除', undo: async () => { Z.stagingRestoreAt(idx, removed); Z.save(); Z.renderStaging(); }, redo: async () => { Z.stagingRemove(p, { skipUndo: true }); } });
    Z.save(); Z.renderStaging();
  };
  Z.stagingRestoreAt = (idx, item) => { const w = ws(); w.stagingItems = w.stagingItems || []; if (!w.stagingItems.some((x) => (typeof x === 'string' ? x : x.path) === (typeof item === 'string' ? item : item.path))) w.stagingItems.splice(Math.min(idx, w.stagingItems.length), 0, item); };
  Z.stagingClear = async () => {
    const w = ws(); const old = (w.stagingItems || []).slice();
    if (!old.length) return;
    w.stagingItems = []; Z.save(); Z.renderStaging();
    Z.push({ label: '清空待放置', undo: async () => { const w2 = ws(); w2.stagingItems = old.slice(); Z.save(); Z.renderStaging(); } });
    Z.toast('已清空待放置列表（未改动磁盘文件）');
  };
  Z.stagingPlaceAll = async (destDir) => {
    const w = ws(); const items = (w.stagingItems || []).slice();
    if (!items.length) return;
    const paths = items.map((x) => (typeof x === 'string' ? x : x.path));
    const old = items.slice();
    const res = await api.move(paths, destDir);
    const moved = res.filter((r) => r.dst && !r.skipped);
    const errors = res.filter((r) => r.error);
    if (errors.length) Z.toast(errors[0].error, 'err');
    if (!moved.length) { if (!errors.length) Z.toast('已在目标位置'); return; }
    for (const r of moved) Z.rewritePaths(r.src, r.dst);
    // 保留未成功移动的条目
    const movedSrc = new Set(moved.map((r) => r.src));
    w.stagingItems = old.filter((x) => !movedSrc.has(typeof x === 'string' ? x : x.path));
    Z.push({
      label: '放置待放置 ' + moved.length + ' 项',
      undo: async () => {
        const back = await api.move(moved.map((r) => r.dst), [...new Set(moved.map((r) => Z.dirName(r.src)))]);
        back.forEach((b, i) => { if (b.dst) Z.rewritePaths(moved[i].dst, b.dst); });
        // 撤销：条目恢复回「待放置」，而不是留在原目录
        const w2 = ws(); w2.stagingItems = old.slice(); Z.save(); Z.renderStaging();
        await Z.reloadAll();
      },
      redo: async () => { await api.move(moved.map((r) => r.src), destDir); const w2 = ws(); w2.stagingItems = (w2.stagingItems || []).filter((x) => !movedSrc.has(typeof x === 'string' ? x : x.path)); Z.save(); Z.renderStaging(); await Z.reloadAll(); },
    });
    await Z.reloadAll();
    Z.toast(`已放置 ${moved.length} 项到「${Z.baseName(destDir) || destDir}」`, 'ok');
  };
  Z.renderStaging = () => {
    const el = document.getElementById('staging-capsule'); if (!el) return;
    const w = ws(); const items = (w.stagingItems || []);
    el.classList.toggle('empty', !items.length);
    if (!items.length) { el.innerHTML = `<div class="cap-head"><span class="cap-ic">${Z.icon('tray', 15)}</span><span class="cap-title">待放置</span></div>`; return; }
    const collapsed = !!w.stagingCollapsed;
    if (collapsed) {
      el.innerHTML = `<div class="cap-head" data-st-toggle><span class="cap-ic">${Z.icon('tray', 15)}</span><span class="cap-title">待放置</span><span class="cap-count">${items.length}</span><span class="cap-chev">${Z.icon('chevronDown', 13)}</span></div>`;
      return;
    }
    el.innerHTML = `<div class="cap-head" data-st-toggle><span class="cap-ic">${Z.icon('tray', 15)}</span><span class="cap-title">待放置</span><span class="cap-count">${items.length}</span><span class="cap-chev open">${Z.icon('chevronDown', 13)}</span></div>
      <div class="st-list">${items.map((it, i) => { const p = typeof it === 'string' ? it : it.path; const nm = typeof it === 'string' ? Z.baseName(it) : (it.name || Z.baseName(p)); return `<div class="st-item" data-st-path="${Z.esc(p)}" title="${Z.esc(p)}">${Z.fileIcon(nm, it.isDir, false)}<span class="st-name">${Z.esc(nm)}</span><span class="st-size">${it.isDir ? '文件夹' : (it.size != null ? Z.fmtSize(it.size) : '')}</span><button class="st-rm" data-st-rm="${Z.esc(p)}" title="从待放置移除">${Z.icon('x', 11)}</button></div>`; }).join('')}</div>
      <div class="st-foot"><button class="btn small primary" data-st-place>全部放置</button><button class="btn small" data-st-clear>清空</button></div>`;
  };
  function bindStagingCapsule() {
    const el = document.getElementById('staging-capsule'); if (!el) return;
    el.addEventListener('click', async (e) => {
      const w = ws();
      if (e.target.closest('[data-st-toggle]')) { w.stagingCollapsed = !w.stagingCollapsed; Z.save(); Z.renderStaging(); return; }
      const rm = e.target.closest('[data-st-rm]'); if (rm) { e.stopPropagation(); Z.stagingRemove(rm.dataset.stRm); return; }
      if (e.target.closest('[data-st-clear]')) { Z.stagingClear(); return; }
      if (e.target.closest('[data-st-place]')) {
        // 选择放置目标：画布上已打开的目录卡片
        const targets = w.nodes.filter((n) => !n.isCollection && !n.isSearchCard && !n.archivePath);
        if (!targets.length) { Z.toast('画布上没有可放置的目录卡片', 'err'); return; }
        const r = el.getBoundingClientRect();
        Z.menu.show(Math.max(8, r.right - 200), r.bottom + 6, targets.map((n) => ({ label: Z.baseName(n.path) || n.path, icon: 'folderOpen', hint: Z.baseName(Z.dirName(n.path)) || '', action: () => Z.stagingPlaceAll(n.path) })));
        return;
      }
      const it = e.target.closest('.st-item'); if (it) { Z.Canvas.focusEntry(it.dataset.stPath, false); }
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); Z.menu.close(); });
    el.addEventListener('wheel', (e) => { e.stopPropagation(); }, { passive: true });
    el.addEventListener('dblclick', (e) => e.stopPropagation());
  }

  /* ============================================================ 4. 跨目录虚拟选集卡片（CollectionCardView.swift） ============================================================ */
  Z.forEachCollectionNode = (fn) => {
    const col = Z.state.collection; if (!col) return;
    for (const w of col.workspaces || []) for (const n of w.nodes || []) if (n.isCollection) fn(n, w);
  };
  Z.collectionsOf = () => ws().nodes.filter((n) => n.isCollection);
  Z.collectionRecent = () => {
    const w = ws(); const meta = new Map((w.collections || []).map((c) => [c.id, c.lastUsedAt || 0]));
    return Z.collectionsOf(); // 已按创建顺序；最近使用排序：
  };
  Z.touchCollection = (node) => {
    const w = ws(); w.collections = w.collections || [];
    const m = w.collections.find((c) => c.id === node.id);
    if (m) { m.lastUsedAt = Date.now(); m.name = node.name; } else w.collections.push({ id: node.id, name: node.name, lastUsedAt: Date.now() });
  };
  Z.createCollection = async (name, seedItems) => {
    const w = ws();
    if (name === undefined) {
      name = await Z.prompt({ title: '新建选集', label: '选集名称（跨目录引用文件，不移动原文件）', value: '选集 ' + (Z.collectionsOf().length + 1), okText: '创建' });
      if (name === null) return null;
    }
    name = String(name || '').trim() || ('选集 ' + (Z.collectionsOf().length + 1));
    const used = new Set(w.nodes.map((n) => n.colorIndex));
    let colorIndex = 0; for (let k = 0; k < 16; k++) if (!used.has(k)) { colorIndex = k; break; }
    const width = 456, height = 320;
    const spot = Z.Canvas.findFreeSpot(width, height);
    const node = Z.newNode('', null, colorIndex, { isCollection: true, name, items: [], width, height, x: spot.x, y: spot.y, autoHeight: false });
    w.nodes.push(node);
    if (seedItems && seedItems.length) { for (const it of seedItems) node.items.push({ path: it.path, isDir: !!it.isDir, size: it.size ?? null, mtime: it.mtime || 0 }); }
    Z.touchCollection(node);
    Z.Canvas.relayout();
    await Z.loadNode(node);
    Z.Canvas.relayout();
    // v2.6.3：选集卡片同样先原地展开，完全展开后再平移画布带入视野
    Z.Canvas.animateOpen(node.id, null, 300, () => { if (Z.node(node.id)) Z.Canvas.revealNodeIfOutside(node.id, { full: true }); });
    Z.Canvas.setSelectedCards(new Set([node.id]));
    Z.save(); Z.refreshSidebar && Z.refreshSidebar(); Z.updateEmpty && Z.updateEmpty();
    Z.toast('已新建选集「' + name + '」' + (seedItems && seedItems.length ? `（含 ${seedItems.length} 项）` : ''), 'ok');
    return node;
  };
  Z.renameCollection = async (node) => {
    if (!node || !node.isCollection) return;
    const name = await Z.prompt({ title: '重命名选集', label: '选集名称', value: node.name || '', okText: '保存' });
    if (name === null || !name.trim()) return;
    node.name = name.trim(); Z.touchCollection(node);
    Z.Card.renderHead(node); Z.Canvas.syncMinis(); Z.Canvas.drawWires(); Z.save(); Z.refreshSidebar && Z.refreshSidebar();
  };
  Z.collectionAddItems = (node, items, opts = {}) => {
    if (!node || !node.isCollection) return 0;
    const w = ws(); node.items = node.items || [];
    const existing = new Set(node.items.map((it) => (typeof it === 'string' ? it : it.path).toLowerCase()));
    const added = [];
    for (const it of items) {
      const p = typeof it === 'string' ? it : it.path;
      if (!p || existing.has(p.toLowerCase())) continue;
      existing.add(p.toLowerCase());
      const rec = { path: p, isDir: !!(typeof it === 'object' && it.isDir), size: typeof it === 'object' ? (it.size ?? null) : null, mtime: typeof it === 'object' ? (it.mtime || 0) : 0 };
      node.items.push(rec); added.push(rec);
    }
    if (!added.length) { if (!opts.silent) Z.toast('这些项目已在选集“' + node.name + '”中'); return 0; }
    Z.touchCollection(node);
    const addedPaths = added.map((a) => a.path);
    if (!opts.skipUndo) {
      Z.push({
        label: `加入选集 ${added.length} 项`,
        undo: async () => { Z.collectionRemoveItems(node, addedPaths, { silent: true, skipUndo: true }); await Z.loadNode(node); Z.Canvas.relayout(); Z.save(); Z.refreshSidebar && Z.refreshSidebar(); },
        redo: async () => { Z.collectionAddItems(node, added, { silent: true, skipUndo: true }); await Z.loadNode(node); Z.Canvas.relayout(); Z.save(); Z.refreshSidebar && Z.refreshSidebar(); },
      });
    }
    Z.loadNode(node).then(() => { Z.Canvas.relayout(); Z.save(); Z.updateCollectionSourceHighlight && Z.updateCollectionSourceHighlight(); Z.refreshSidebar && Z.refreshSidebar(); });
    if (!opts.silent) Z.toast(`将 ${added.length} 项加入选集“${node.name}”（仅引用）`, 'ok');
    return added.length;
  };
  Z.collectionRemoveItems = (node, paths, opts = {}) => {
    if (!node || !node.isCollection) return 0;
    const set = new Set(paths.map((p) => p.toLowerCase()));
    const old = (node.items || []).slice();
    const kept = old.filter((it) => !set.has((typeof it === 'string' ? it : it.path).toLowerCase()));
    const removed = old.length - kept.length;
    if (!removed) return 0;
    node.items = kept;
    if (!opts.skipUndo) {
      Z.push({
        label: `从选集移除 ${removed} 项`,
        undo: async () => { node.items = old.slice(); await Z.loadNode(node); Z.Canvas.relayout(); Z.save(); Z.refreshSidebar && Z.refreshSidebar(); },
        redo: async () => { Z.collectionRemoveItems(node, paths, { silent: true, skipUndo: true }); await Z.loadNode(node); Z.Canvas.relayout(); Z.save(); Z.refreshSidebar && Z.refreshSidebar(); },
      });
    }
    if (!opts.noRender) { Z.loadNode(node).then(() => { Z.Canvas.relayout(); Z.save(); Z.refreshSidebar && Z.refreshSidebar(); }); }
    if (!opts.silent) Z.toast(`已从选集移除 ${removed} 项（仅删除引用，磁盘文件不变，可 Ctrl+Z 撤销）`, 'ok');
    return removed;
  };
  Z.openCollectionItem = async (node, ent) => {
    if (!ent) return;
    if (ent.missing) { Z.toast('原位置已失效：' + ent.path, 'err'); return; }
    if (ent.isDir) { await Z.openRoot(ent.path); return; }
    const r = await api.open(ent.path);
    if (r && r.ok === false) Z.toast('无法打开：' + r.error, 'err');
  };
  /** 选中选集条目时高亮来源卡与来源行（平时不画来源线） */
  Z.updateCollectionSourceHighlight = () => {
    const w = ws(); if (!w) return;
    for (const el of Z.Card.els.values()) el.classList.remove('col-source');
    document.querySelectorAll('.row.col-source').forEach((r) => r.classList.remove('col-source'));
    const cols = Z.collectionsOf(); if (!cols.length) return;
    for (const cn of cols) {
      const d = Z.getData(cn.id); if (!d.selected.size) continue;
      const sel = [...d.selected].map((p) => p.toLowerCase());
      CN: for (const n of w.nodes) {
        if (n.isCollection || n.isSearchCard || n.archivePath) continue;
        const hit = [...d.selected].some((p) => Z.samePath(Z.dirName(p), n.path));
        if (!hit) continue;
        Z.Card.els.get(n.id)?.classList.add('col-source');
        Z.Card.els.get(n.id)?.querySelectorAll('.rows > .row').forEach((row) => { if (sel.includes(String(row.dataset.path).toLowerCase())) row.classList.add('col-source'); });
        break CN;
      }
    }
  };
  Z.showCollectionEntryMenu = (x, y, node) => {
    const d = Z.getData(node.id);
    const sel = [...d.selected].map((p) => Z.Card.entryFor(node, p)).filter(Boolean);
    const single = sel[0], multi = sel.length > 1;
    const items = [];
    if (sel.length) {
      items.push({ label: multi ? `打开所选 ${sel.length} 项` : (single.isDir ? '在画布中展开' : '打开'), icon: 'folderOpen', disabled: !single && !multi, action: () => { if (multi) sel.forEach((e) => api.open(e.path)); else Z.openCollectionItem(node, single); } });
      items.push({ label: '快速查看', icon: 'eye', hint: 'Space', action: () => Z.quicklook.show(sel.filter((e) => !e.isDir && !e.missing), 0) });
    }
    items.push({ sep: true });
    items.push({ label: '加入条目', icon: 'plus', sub: () => Z.collectionAddMenu(node) });
    items.push({ label: Z.Canvas.sourceShowId === node.id ? '隐藏来源关系' : '显示来源关系', icon: 'path', action: () => { Z.Canvas.sourceShowId = Z.Canvas.sourceShowId === node.id ? null : node.id; Z.Canvas.drawWires(); Z.toast(Z.Canvas.sourceShowId ? '已显示来源关系（细浅虚线）' : '已隐藏来源关系'); } });
    const canReveal = single && !single.missing;
    items.push({ label: '在来源卡片中显示', icon: 'external', disabled: !single, action: () => { if (!single) return; const dir = Z.dirName(single.path); const src = ws().nodes.find((n) => !n.isCollection && !n.isSearchCard && Z.samePath(n.path, dir)); if (src) { Z.state.selectedCards.size && Z.Canvas.setSelectedCards(new Set([src.id])); Z.Canvas.focusNode(src.id); const sd = Z.getData(src.id); sd.selected.clear(); sd.selected.add(single.path); sd.anchor = single.path; Z.Card.refreshRowStates(src.id); const row = Z.Card.els.get(src.id)?.querySelector(`.rows > .row[data-path="${String(single.path).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`); row && row.scrollIntoView({ block: 'center' }); } else Z.revealInCanvas(single.path); } });
    if (sel.length) items.push({ label: `从选集中移除${multi ? ' ' + sel.length + ' 项' : ''}`, icon: 'x', hint: 'Delete', disabled: false, action: () => Z.collectionRemoveItems(node, sel.map((e) => e.path)) });
    items.push({ sep: true });
    items.push({ label: '重命名选集…', icon: 'rename', action: () => Z.renameCollection(node) });
    items.push({ label: '复制选集清单', icon: 'copy', action: () => Z.copyText((node.items || []).map((it) => (typeof it === 'string' ? it : it.path)).join('\n')) });
    items.push({ sep: true });
    items.push({ label: '关闭卡片', icon: 'x', danger: true, action: () => Z.closeCard(node.id) });
    Z.menu.show(x, y, items);
  };
  /** 「加入选集 ▸」子菜单：最近用排序至多 8 个 + 新建选集… */
  Z.collectionAddMenu = (items) => {
    const list = Z.collectionsOf().slice().sort((a, b) => {
      const meta = (n) => ((ws().collections || []).find((c) => c.id === n.id)?.lastUsedAt) || 0;
      return meta(b) - meta(a);
    }).slice(0, 8);
    const out = list.map((c) => ({ label: c.name || '选集', icon: 'collection', hint: String((c.items || []).length), action: () => Z.collectionAddItems(c, items) }));
    if (out.length) out.push({ sep: true });
    out.push({ label: '新建选集…', icon: 'plus', action: async () => {
      const name = await Z.prompt({ title: '新建选集', label: '选集名称（将把所选条目引用到新选集，不移动原文件）', value: '选集 ' + (Z.collectionsOf().length + 1), okText: '创建' });
      if (name === null) return;
      const node = await Z.createCollection(name.trim() || ('选集 ' + (Z.collectionsOf().length + 1)));
      if (node && items && items.length) Z.collectionAddItems(node, items);
    } });
    return out;
  };
  Z.addSelectionToCollection = () => {
    const fn = Z.focusNode(); if (!fn) { Z.toast('请先选中一张卡片'); return; }
    const ents = fn.isCollection ? Z.selectedEntries(fn).map((e) => ({ path: e.path, name: e.name, isDir: e.isDir, size: e.size, mtime: e.mtime })) : Z.selectedEntries(fn).filter((e) => !e.isSearch).map((e) => ({ path: e.path, name: e.name, isDir: e.isDir, size: e.size, mtime: e.mtime }));
    if (!ents.length) { Z.toast('请先选中要加入选集的文件或文件夹'); return; }
    const r = document.activeElement && document.activeElement.getBoundingClientRect ? document.activeElement.getBoundingClientRect() : { left: innerWidth / 2, bottom: 100 };
    Z.menu.show(Math.min(innerWidth - 240, r.left), r.bottom + 4, Z.collectionAddMenu(ents));
  };

  /* ============================================================ 5. 在画布中显示所在目录（v2.5.2） ============================================================ */
  Z.revealInCanvas = async (p) => {
    if (!p) return;
    const dir = Z.dirName(p);
    const existing = ws().nodes.find((n) => !n.isCollection && !n.isSearchCard && Z.samePath(n.path, dir));
    if (existing && !existing.archivePath) {
      const d = Z.getData(existing.id); d.selected.clear(); d.selected.add(p); d.anchor = p;
      Z.Card.refreshRowStates(existing.id);
      if (existing.minimized) Z.Canvas.restoreMinimized(existing.id);
      Z.Canvas.focusNode(existing.id);
      const row = Z.Card.els.get(existing.id)?.querySelector(`.rows > .row[data-path="${String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`);
      row && row.scrollIntoView({ block: 'center' });
      return existing;
    }
    const node = await Z.openRoot(Z.dirName(dir) === dir ? dir : dir, { focus: true });
    if (node) {
      const d = Z.getData(node.id); d.selected.clear(); d.selected.add(p); d.anchor = p;
      await new Promise((r) => setTimeout(r, 60));
      Z.Card.refreshRowStates(node.id);
      const row = Z.Card.els.get(node.id)?.querySelector(`.rows > .row[data-path="${String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`);
      row && row.scrollIntoView({ block: 'center' });
    }
    return node;
  };

  /* ============================================================ 6. 打开指定路径窗口（OpenPathWindowController.swift） ============================================================ */
  Z.openPathDialog = () => {
    const recents = (ws().recents || []).slice(0, 8);
    const wrap = document.createElement('div');
    wrap.className = 'openpath-wrap';
    wrap.innerHTML = `<div class="hint" style="margin-bottom:8px">输入文件夹路径，回车直接打开为卡片；支持 ~ 与 Tab 补全。</div>
      <div class="op-row"><span class="op-label">路径</span><input class="text-input op-input" type="text" placeholder="例如 C:\\Users\\你的名字\\Documents 或 ~/Documents" spellcheck="false"></div>
      <div class="op-status hint"></div>
      <div class="op-list"></div>`;
    const input = wrap.querySelector('.op-input'), listEl = wrap.querySelector('.op-list'), statusEl = wrap.querySelector('.op-status');
    let suggestions = [], recentsList = recents, sel = -1;
    const draw = () => {
      const rows = [];
      suggestions.forEach((p, i) => rows.push(`<div class="op-item ${i === sel ? 'sel' : ''}" data-kind="sug" data-v="${Z.esc(p)}" data-i="${i}">${Z.icon('folderOpen', 15)}<span class="op-path">${Z.esc(p)}</span></div>`));
      if (!suggestions.length) recentsList.forEach((p) => rows.push(`<div class="op-item" data-kind="recent" data-v="${Z.esc(p)}">${Z.icon('refresh', 14)}<span class="op-path">${Z.esc(p)}</span><span class="op-tag">最近</span></div>`));
      if (!suggestions.length && !recentsList.length) rows.push('<div class="op-empty">没有匹配的目录。可输入完整路径，或从侧栏打开文件夹。</div>');
      listEl.innerHTML = `<div class="op-list-title">${suggestions.length ? '目录补全（Tab 填入，↑↓ 选择）' : '最近使用的路径'}</div>` + rows.join('');
    };
    let reqSeq = 0;
    const refresh = async (v) => {
      const my = ++reqSeq;
      const r = await api.completePath(v);
      if (my !== reqSeq) return;
      suggestions = (r && r.suggestions) || [];
      recentsList = (ws().recents || []).filter((p) => p.toLowerCase().includes(v.toLowerCase()) || !v).slice(0, 8);
      sel = -1; statusEl.textContent = ''; draw();
    };
    const accept = async (v) => {
      const val = String(v || '').trim();
      if (!val) return;
      const r = await api.resolvePath(val);
      if (!r.ok) { statusEl.textContent = r.error || '找不到该路径'; statusEl.classList.add('err'); return; }
      dlg.close();
      if (r.isDir) await Z.openRoot(r.path);
      else { await Z.revealInCanvas(r.path); Z.toast('已打开文件所在目录：' + Z.dirName(r.path), '', 1800); }
    };
    const dlg = Z.modal({ title: '打开指定路径', body: wrap, width: 580, icon: 'path', foot: [{ label: '取消' }, { label: '打开', cls: 'primary', onClick: () => { accept(input.value); return false; } }] });
    input.addEventListener('input', () => refresh(input.value));
    input.addEventListener('keydown', async (ev) => {
      if (ev.key === 'Tab') {
        ev.preventDefault();
        if (!suggestions.length && input.value.trim()) { await refresh(input.value); }
        if (suggestions.length) { const pick = sel >= 0 && suggestions[sel] ? suggestions[sel] : suggestions[0]; input.value = pick; await refresh(pick.replace(/[^\\/]+$/, '')); }
        return;
      }
      if (ev.key === 'ArrowDown') { ev.preventDefault(); if (suggestions.length) { sel = (sel + 1) % suggestions.length; draw(); } return; }
      if (ev.key === 'ArrowUp') { ev.preventDefault(); if (suggestions.length) { sel = (sel - 1 + suggestions.length) % suggestions.length; draw(); } return; }
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); if (sel >= 0 && suggestions[sel]) input.value = suggestions[sel]; accept(input.value); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); dlg.close(); }
    });
    listEl.addEventListener('click', (e) => { const it = e.target.closest('.op-item'); if (!it) return; if (it.dataset.kind === 'sug') { input.value = it.dataset.v; refresh(it.dataset.v.replace(/[^\\/]+$/, '')); input.focus(); } else { input.value = it.dataset.v; input.focus(); } });
    listEl.addEventListener('dblclick', (e) => { const it = e.target.closest('.op-item'); if (it) accept(it.dataset.v); });
    refresh('');
    setTimeout(() => input.focus(), 30);
  };

  /* ============================================================ 7. 隐藏文件全局开关（Ctrl+.） ============================================================ */
  Z.toggleHiddenFiles = () => {
    const c = Z.state.collection; c.showHiddenFiles = !c.showHiddenFiles;
    for (const n of ws().nodes) if (!n.isCollection && !n.isSearchCard && Z.Card.els.get(n.id)) Z.Card.renderRows(n);
    Z.Canvas.relayout(); Z.save(); Z.refreshToolbar && Z.refreshToolbar();
    Z.toast('隐藏文件：' + (c.showHiddenFiles ? '显示' : '隐藏'), '', 1300);
  };

  /* ============================================================ 8. 菜单覆写（入口菜单 / 画布菜单 / 卡片菜单） ============================================================ */
  Z.showEntryMenu = (x, y, node) => {
    const ents = Z.selectedEntries(node); if (!ents.length) return;
    if (node.isCollection) return Z.showCollectionEntryMenu(x, y, node);
    const single = ents[0], multi = ents.length > 1;
    if (node.isSearchCard) {
      Z.menu.show(x, y, [
        { label: single.isDir ? '在画布中展开' : '打开并定位到卡片', icon: 'folderOpen', action: () => { Z.search.close(); Z.search.openHit(single); } },
        { label: '在画布中显示所在目录', icon: 'external', hint: 'Alt+Enter', action: () => Z.revealInCanvas(single.path) },
        { label: '快速查看', icon: 'eye', action: () => Z.quicklook.show(ents, 0) },
        { label: '在资源管理器中显示', icon: 'external', action: () => api.reveal(single.path) },
        { sep: true }, { label: '加入选集 ▸', icon: 'collection', sub: () => Z.collectionAddMenu(ents.map((e) => ({ path: e.path, name: e.name, isDir: e.isDir, size: e.size, mtime: e.mtime }))) },
        { label: '复制完整路径', icon: 'copy', action: () => Z.copyText(ents.map((e) => e.path).join('\n')) },
        { label: '属性', icon: 'info', action: () => Z.openProperties(single.path) },
      ]);
      return;
    }
    const archiveCard = !!node.archivePath;
    const paths = ents.map((e) => e.path);
    const d = Z.getData(node.id);
    const openedChild = single.isDir && ws().nodes.find((n) => n.parentID === node.id && Z.samePath(n.path, single.path));
    const items = [];
    // —— 打开 ——
    if (multi) {
      items.push({ label: `打开所选 ${ents.length} 项`, icon: 'folderOpen', action: () => ents.forEach((e) => api.open(e.path)) });
    } else if (single.isDir) {
      items.push({ label: openedChild ? '定位到已展开的卡片' : '在画布中展开', icon: 'folderOpen', action: () => { if (openedChild) { Z.Canvas.focusNode(openedChild.id); } else Z.activateEntry(node, single); } });
    } else if (Z.isArchiveName(single.name) && !archiveCard) {
      items.push({ label: '在卡片中展开', icon: 'zip', action: () => Z.openArchive(node, single.path) });
      items.push({ label: '打开', icon: 'folderOpen', action: () => api.open(single.path) });
    } else {
      items.push({ label: '打开', icon: 'folderOpen', action: () => api.open(single.path) });
      items.push({ label: '打开方式…', icon: 'app', action: () => api.openWith(single.path) });
    }
    items.push({ label: '快速查看', icon: 'eye', hint: 'Space', action: () => Z.quicklook.show(ents, 0) });
    items.push({ sep: true });
    if (!archiveCard) {
      items.push({ label: '复制', icon: 'copy', hint: 'Ctrl+C', action: () => Z.setClip(paths, false) });
      items.push({ label: '剪切', icon: 'cut', hint: 'Ctrl+X', action: () => Z.setClip(paths, true) });
      items.push({ label: '粘贴', icon: 'paste', hint: 'Ctrl+V', disabled: !Z.clip.paths.length, action: () => Z.pasteInto(node.path) });
      items.push({
        label: '新建 ▸', icon: 'plus', sub: () => Z.newMenuItems(node.path),
      });
      items.push({ sep: true });
      items.push({ label: '重命名', icon: 'rename', hint: 'F2', disabled: multi, action: () => Z.renameEntry(single) });
      items.push({ label: '批量重命名…', icon: 'rename', action: () => Z.openBatchRename(ents) });
    }
    // 压缩包：在卡片中展开 / 解压（与原版并存）
    if (!multi && !single.isDir && Z.isArchiveName(single.name) && !archiveCard) {
      const zipName = single.name.replace(/\.(zip|tar|gz|tgz|bz2|tbz2|xz|txz)$/i, '');
      items.push({ label: '解压到此处', icon: 'unzip', action: () => Z.ops.unzip(single.path, 'here') });
      items.push({ label: `解压到“${zipName}”文件夹`, icon: 'unzip', action: () => Z.ops.unzip(single.path, 'folder') });
      items.push({ label: '查看压缩包内容', icon: 'eye', action: () => Z.openZipPreview(single) });
    }
    items.push({ label: '压缩为 ZIP', icon: 'zip', disabled: archiveCard, action: () => Z.ops.zip(paths) });
    items.push({ sep: true });
    // —— 选集 / 待放置 / 标记 ——
    items.push({ label: '加入选集 ▸', icon: 'collection', sub: () => Z.collectionAddMenu(ents.map((e) => ({ path: e.path, name: e.name, isDir: e.isDir, size: e.size, mtime: e.mtime }))) });
    if (!archiveCard) items.push({ label: '加入待放置', icon: 'tray', action: () => Z.stagingAdd(paths, ents.map((e) => ({ path: e.path, name: e.name, isDir: e.isDir, size: e.size, mtime: e.mtime }))) });
    if (!multi && !archiveCard) {
      const cur = Z.fileMarkOf(single.path);
      items.push({ label: '标记 ▸', icon: 'markDone', sub: () => [
        { label: '待处理（●）', checked: cur === 'todo', action: () => Z.setFileMark(single.path, cur === 'todo' ? '' : 'todo') },
        { label: '已完成（✓）', checked: cur === 'done', action: () => Z.setFileMark(single.path, cur === 'done' ? '' : 'done') },
        { sep: true },
        { label: '清除标记', disabled: !cur, action: () => Z.setFileMark(single.path, '') },
      ] });
    }
    items.push({ sep: true });
    items.push({ label: '移到回收站', icon: 'trash', hint: 'Delete', danger: true, disabled: archiveCard, action: () => Z.trashEntries(ents) });
    items.push({ sep: true });
    items.push({ label: '复制完整路径', icon: 'copy', action: () => Z.copyText(archiveCard ? paths.map((p) => p).join('\n') : paths.join('\n')) });
    if (!multi) {
      items.push({ label: '在资源管理器中显示', icon: 'external', action: () => api.reveal(archiveCard ? (single.path) : single.path) });
      if (!archiveCard) items.push({ label: '在此处打开终端', icon: 'terminal', action: () => api.terminal(single.isDir ? single.path : Z.dirName(single.path)) });
      items.push({ label: '属性', icon: 'info', hint: 'Alt+Enter', action: () => Z.openProperties(archiveCard ? node.archivePath : single.path) });
    }
    Z.menu.show(x, y, items);
  };

  const origCardMenu = Z.showCardMenu;
  Z.showCardMenu = (x, y, id) => {
    const n = Z.node(id); if (!n) return;
    if (n.isCollection) {
      Z.menu.show(x, y, [
        { label: '重命名选集…', icon: 'rename', action: () => Z.renameCollection(n) },
        { label: '加入条目', icon: 'plus', sub: () => Z.collectionAddMenu([]) },
        { label: Z.Canvas.sourceShowId === id ? '隐藏来源关系' : '显示来源关系', icon: 'path', action: () => { Z.Canvas.sourceShowId = Z.Canvas.sourceShowId === n.id ? null : n.id; Z.Canvas.drawWires(); } },
        { label: '复制选集清单', icon: 'copy', action: () => Z.copyText((n.items || []).map((it) => (typeof it === 'string' ? it : it.path)).join('\n')) },
        { sep: true },
        { label: n.pinned ? '取消固定' : '固定位置', icon: 'pin', action: () => { if (!n.pinned) { const p = Z.Canvas.positions.get(n.id) || { x: n.x, y: n.y }; n.x = p.x; n.y = p.y; } n.pinned = !n.pinned; Z.Canvas.relayout(); Z.save(); } },
        { label: Z.state.maximized === id ? '恢复卡片' : '最大化', icon: 'fit', action: () => Z.Canvas.toggleMaximize(id) },
        { label: n.minimized ? '恢复卡片' : '最小化', icon: 'minus', action: () => { n.minimized ? Z.Canvas.restoreMinimized(id) : Z.Canvas.minimize(id); } },
        { sep: true },
        { label: '关闭卡片', icon: 'x', danger: true, action: () => Z.closeCard(id) },
      ]);
      return;
    }
    if (n.archivePath) {
      Z.menu.show(x, y, [
        { label: '刷新', icon: 'refresh', hint: 'F5', action: () => Z.loadNode(n) },
        { label: n.pinned ? '取消固定' : '固定位置', icon: 'pin', action: () => { if (!n.pinned) { const p = Z.Canvas.positions.get(n.id) || { x: n.x, y: n.y }; n.x = p.x; n.y = p.y; } n.pinned = !n.pinned; Z.Canvas.relayout(); Z.save(); } },
        { sep: true },
        { label: Z.state.maximized === id ? '恢复卡片' : '最大化', icon: 'fit', action: () => Z.Canvas.toggleMaximize(id) },
        { label: n.minimized ? '恢复卡片' : '最小化', icon: 'minus', action: () => { n.minimized ? Z.Canvas.restoreMinimized(id) : Z.Canvas.minimize(id); } },
        { sep: true },
        { label: '显示原压缩包', icon: 'external', action: () => api.reveal(n.archivePath) },
        { label: '打开原压缩包', icon: 'zip', action: () => api.open(n.archivePath) },
        { label: '复制压缩包路径', icon: 'copy', action: () => Z.copyText(n.archivePath) },
        { label: '解压到原压缩包所在文件夹…', icon: 'unzip', action: () => Z.ops.unzip(n.archivePath, 'folder') },
        { sep: true },
        { label: '关闭卡片', icon: 'x', danger: true, action: () => Z.closeCard(id) },
      ]);
      return;
    }
    origCardMenu(x, y, id);
  };

  const origCanvasMenu = Z.showCanvasMenu;
  Z.showCanvasMenu = (x, y) => {
    const w = ws();
    Z.menu.show(x, y, [
      { label: '打开文件夹…', icon: 'folderOpen', hint: 'Ctrl+O', action: () => Z.openFolderDialog() },
      { label: '打开指定路径…', icon: 'path', action: () => Z.openPathDialog() },
      { label: '添加收藏…', icon: 'star', action: () => Z.addFavorite() },
      { sep: true },
      { label: '新建 ▸', icon: 'plus', sub: () => Z.blankNewMenu() },
      { label: '新建选集…', icon: 'collection', action: () => Z.createCollection() },
      { sep: true },
      { label: '排布方式', icon: 'layout', sub: Z.layoutMenu() },
      { label: '一键整理画布', icon: 'tidy', action: () => Z.Canvas.tidyCards() },
      { label: '适配全部卡片', icon: 'fit', hint: 'Ctrl+0', action: () => Z.Canvas.fitCanvas() },
      { label: '隐藏文件', icon: 'eyeOff', hint: 'Ctrl+.', checked: !!Z.showHidden(), action: () => Z.toggleHiddenFiles() },
      { sep: true },
      { label: '保存当前快照…', icon: 'camera', action: () => Z.saveSnapshot() },
      ...(Z.state.collection.snapshots.length ? [{ label: '恢复快照', icon: 'restore', sub: () => Z.state.collection.snapshots.map((s) => ({ label: s.name, hint: Z.fmtTime(s.createdAt), action: () => Z.restoreSnapshot(s.id) })) }] : []),
      { sep: true },
      { label: '全选卡片', icon: 'select', hint: 'Ctrl+A', action: () => { Z.Canvas.setSelectedCards(new Set(w.nodes.filter((n) => !n.minimized).map((n) => n.id))); } },
      { label: '框选模式', icon: 'select', checked: Z.state.selectionMode, action: () => Z.toggleSelectionMode() },
      { sep: true },
      { label: '设置…', icon: 'settings', hint: 'Ctrl+,', action: () => Z.openSettings() },
    ]);
  };
  /** 画布空白处「新建 ▸」：目标为当前聚焦卡片所在目录（没有卡片时不可用） */
  Z.blankNewMenu = () => {
    const n = Z.focusNode();
    if (!n || n.isCollection || n.isSearchCard || n.archivePath) return [{ label: '请先打开一张文件夹卡片', disabled: true }];
    return Z.newMenuItems(n.path);
  };

  /* ============================================================ 9. 命令面板扩展 ============================================================ */
  const origCommands = Z.getCommands;
  Z.getCommands = () => {
    const base = origCommands();
    const extra = [
      { title: '打开指定路径…', cat: '文件', keywords: 'open path goto', run: () => Z.openPathDialog() },
      { title: '新建选集…', cat: '文件', keywords: 'collection new', run: () => Z.createCollection() },
      { title: '把所选条目加入选集…', cat: '编辑', keywords: 'collection add', run: () => Z.addSelectionToCollection() },
      { title: '显示 / 隐藏隐藏文件', cat: '显示', key: 'Ctrl+.', keywords: 'hidden dotfiles', run: () => Z.toggleHiddenFiles() },
      { title: '切换当前卡片缩略图视图', cat: '显示', keywords: 'thumbnail grid', run: () => { const n = Z.focusNode(); if (n) { n.thumbnailMode = !n.thumbnailMode; Z.Card.render(n); Z.Canvas.relayout(); Z.save(); } } },
      { title: '添加 / 编辑当前卡片便签…', cat: '编辑', keywords: 'note memo sticky', run: () => { const n = Z.focusNode(); if (n && !n.isSearchCard) Z.openNote(n); } },
    ];
    return [...base, ...extra];
  };

  /* ============================================================ 11. 设置 →「新建文件」选项卡（v2.4） ============================================================ */
  Z.renderNewFileSettings = (pane, rerender) => {
    const col = Z.state.collection;
    const tpls = Z.templates();
    const sampleDir = (Z.state.info && (Z.state.info.home || Z.state.info.appData)) || 'C:\\';
    const sampleTpl = tpls.find((t) => t.enabled !== false) || tpls[0];
    const preview = (rule, tpl) => {
      const ext = String(tpl.ext || '').replace(/^\./, '');
      const stem = Z.resolveRule((tpl.nameRule && tpl.nameRule.trim()) || rule || '$name', { templateName: tpl.name, ext, directory: sampleDir }, 1, '');
      return ext ? `${stem}.${ext}` : stem;
    };
    pane.innerHTML = `
      <div class="set-group"><h4>新建文件命名规则</h4>
        <div class="set-row"><div class="set-label">默认命名规则<small>应用到未单独指定规则的模板。例：$date(yyyyMMdd)-$name、$name-$seq</small></div><div class="set-ctl"><input class="text-input nf-rule" id="nf-rule" value="${Z.esc(col.newFileNameRule || '$name')}" spellcheck="false"></div></div>
        <div class="set-row"><div class="set-label">实时预览<small>示例模板：${Z.esc(sampleTpl.name)}；示例目录：${Z.esc(sampleDir)}</small></div><div class="set-ctl"><span class="nf-preview" id="nf-preview"></span></div></div>
        <div class="nf-vars">${Z.NAME_VARS.map(([k, d]) => `<div class="nf-var"><code>${Z.esc(k)}</code><span>${Z.esc(d)}</span></div>`).join('')}</div>
        <div class="hint" style="margin-top:6px">重名时自动避让：含 $seq / $n 的规则从 1 起递增；否则在文件名后附加“ 2”“ 3”……模板的文本内容中的 $name 在新文件创建时替换为不带扩展名的文件名。</div>
      </div>
      <div class="set-group"><h4>「新建 ▸」文件模板（${tpls.filter((t) => t.enabled !== false).length} / ${tpls.length} 已启用）</h4>
        <div class="nf-list">${tpls.map((t, i) => `<div class="nf-item" data-i="${i}">
          <button class="switch ${t.enabled !== false ? 'on' : ''}" data-tg="${i}" title="启用 / 停用"></button>
          <input class="text-input nf-name" data-f="name" data-i="${i}" value="${Z.esc(t.name)}" title="菜单显示名称" spellcheck="false">
          <input class="text-input nf-ext" data-f="ext" data-i="${i}" value="${Z.esc(t.ext || '')}" title="扩展名（不含点）" spellcheck="false">
          <input class="text-input nf-trule" data-f="nameRule" data-i="${i}" value="${Z.esc(t.nameRule || '')}" placeholder="单独命名规则（留空用默认）" title="该模板单独的命名规则" spellcheck="false">
          <span class="nf-kind">${t.contentKind === 'builtin' ? '内置空白模板' : t.contentKind === 'text' ? '带初始内容' : '空文件'}</span>
          <button class="btn small danger" data-del="${i}" title="删除此模板">删除</button>
        </div>`).join('')}</div>
        <div style="margin-top:10px;display:flex;gap:8px"><button class="btn small primary" id="nf-add">${Z.icon('plus', 13)} 添加自定义模板…</button><button class="btn small" id="nf-reset">恢复默认模板</button></div>
      </div>`;
    const prev = pane.querySelector('#nf-preview');
    if (prev) prev.textContent = preview(col.newFileNameRule, sampleTpl);
    const ruleInput = pane.querySelector('#nf-rule');
    ruleInput.addEventListener('input', () => { col.newFileNameRule = ruleInput.value; prev.textContent = preview(col.newFileNameRule, sampleTpl); Z.save(); });
    pane.querySelectorAll('[data-tg]').forEach((b) => b.onclick = () => { const t = tpls[Number(b.dataset.tg)]; t.enabled = t.enabled === false; Z.save(); rerender(); });
    pane.querySelectorAll('.nf-item input[data-f]').forEach((inp) => inp.addEventListener('change', () => { const t = tpls[Number(inp.dataset.i)]; t[inp.dataset.f] = inp.value.trim(); Z.save(); prev.textContent = preview(col.newFileNameRule, tpls.find((x) => x.enabled !== false) || tpls[0]); }));
    pane.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { const t = tpls[Number(b.dataset.del)]; if (await Z.confirm({ title: '删除模板', message: `删除「${t.name}」模板？（只影响「新建 ▸」菜单，不删除已创建的文件）`, okText: '删除', danger: true })) { tpls.splice(Number(b.dataset.del), 1); Z.save(); rerender(); } });
    pane.querySelector('#nf-reset').onclick = async () => { if (await Z.confirm({ title: '恢复默认模板', message: '将恢复原版内置的 10 个新建文件模板与默认命名规则。', okText: '恢复' })) { col.newFileTemplates = JSON.parse(JSON.stringify(Z.DEFAULT_TEMPLATES)); col.newFileNameRule = '$name'; Z.save(); rerender(); } };
    pane.querySelector('#nf-add').onclick = () => {
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div class="set-row"><div class="set-label">模板名称</div><div class="set-ctl"><input class="text-input" id="nt-name" value="纯文本" spellcheck="false"></div></div>
        <div class="set-row"><div class="set-label">扩展名（不含点）</div><div class="set-ctl"><input class="text-input" id="nt-ext" value="log" spellcheck="false"></div></div>
        <div class="set-row"><div class="set-label">命名规则（可留空用默认）</div><div class="set-ctl"><input class="text-input" id="nt-rule" value="" placeholder="$name" spellcheck="false"></div></div>
        <div class="set-row"><div class="set-label">初始内容（纯文本，可留空）</div><div class="set-ctl"><textarea class="text-input" id="nt-content" rows="3" spellcheck="false"></textarea></div></div>`;
      const m = Z.modal({ title: '添加自定义模板', body: wrap, width: 520, icon: 'filePlus', foot: [{ label: '取消' }, { label: '添加', cls: 'primary', onClick: () => {
        const name = wrap.querySelector('#nt-name').value.trim() || '自定义文件';
        const ext = wrap.querySelector('#nt-ext').value.trim().replace(/^\./, '');
        const rule = wrap.querySelector('#nt-rule').value.trim();
        const content = wrap.querySelector('#nt-content').value;
        tpls.push({ id: 't-' + Z.uid(), name, ext, nameRule: rule, contentKind: content ? 'text' : 'empty', content, enabled: true });
        Z.save(); rerender(); return true;
      } }] });
      setTimeout(() => wrap.querySelector('#nt-name').focus(), 30);
      return m;
    };
  };

  /* ============================================================ 10. 启动时挂载：胶囊、事件、侧栏/工具栏/快捷键补充 ============================================================ */
  function bindCapsuleEvents() {
    const trash = document.getElementById('trash-capsule');
    if (trash) { trash.innerHTML = `<span class="tc-ic">${Z.icon('trash', 16)}</span><span class="tc-title">废纸篓</span>`; }
    bindStagingCapsule();
  }
  function onKeyDownV26(e) {
    if (Z._modalStack && Z._modalStack.length) return;
    const ctrl = e.ctrlKey || e.metaKey, key = e.key, lower = key.toLowerCase();
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (ctrl && key === '.') { e.preventDefault(); Z.toggleHiddenFiles(); return; }
    const fn = Z.focusNode();
    // 选集卡内：Delete 从选集移除（只删引用）
    if (fn && fn.isCollection) {
      if (key === 'Delete') { const sel = [...Z.getData(fn.id).selected]; if (sel.length) { e.preventDefault(); Z.collectionRemoveItems(fn, sel); } }
      if (key === 'F2') { e.preventDefault(); Z.renameCollection(fn); }
      if (key === 'Enter') { const sel = Z.selectedEntries(fn); if (sel.length === 1) { e.preventDefault(); Z.openCollectionItem(fn, sel[0]); } }
      return;
    }
    if (key === 'F2' && fn && fn.archivePath) { e.preventDefault(); Z.toast('压缩包卡片来自只读缓存，不能重命名'); return; }
    if (key === 'Delete' && fn && fn.archivePath) { e.preventDefault(); Z.toast('压缩包卡片来自只读缓存，不能删除内容'); return; }
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindCapsuleEvents();
    window.addEventListener('keydown', onKeyDownV26);
    // 选中条目变化 → 高亮选集来源
    const origRefreshRowStates = Z.Card.refreshRowStates;
    Z.Card.refreshRowStates = (nodeId) => { origRefreshRowStates(nodeId); try { if (Z.state.collection) Z.updateCollectionSourceHighlight(); } catch {} };
    // 工具栏状态反映隐藏文件开关
    const origRefreshToolbar = Z.refreshToolbar;
    Z.refreshToolbar = () => { origRefreshToolbar(); const h = document.getElementById('tb-hidden'); if (h) { if (!Z.state.collection) return; const on = Z.showHidden(); h.classList.toggle('on', on); h.title = on ? '隐藏文件：显示中（Ctrl+.）' : '隐藏文件：已隐藏（Ctrl+.）'; h.innerHTML = Z.icon(on ? 'eye' : 'eyeOff', 17); } };
    // boot 是异步的：等数据加载完成（Z.state.collection 就绪）后再渲染待放置胶囊与工具栏状态
    const ready = () => {
      if (!Z.state.collection) { setTimeout(ready, 60); return; }
      try { Z.renderStaging(); Z.refreshToolbar(); } catch (e) { console.error('v26 init', e); }
    };
    setTimeout(ready, 40);
  });
})();