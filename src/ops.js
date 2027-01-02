// 文件操作、撤销/重做、剪贴板、路径改写与持久化
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;

  Z.state = {
    info: null, collection: null, activeIndex: 0,
    cardData: new Map(),      // nodeId -> {entries, selected:Set, sortField, sortAscending, filterKind, filterExt, nameFilter, loading, error, openedPaths:Set}
    selectedCards: new Set(), maximized: null, selectionMode: false,
    undoStack: [], redoStack: [],
  };
  Z.ui = { toastWrap: null, overlay: null };

  Z.newWorkspace = (name) => ({
    id: Z.uid(), name: name || '工作区 1', nodes: [], cardNotes: {}, panX: 0, panY: 0, zoom: 1,
    layoutMode: 'treeRight', appearance: 'classic', theme: 'system', cardPalette: 'paper', pattern: 'dots',
    canvasBackground: 'theme', customCanvasColor: '', tintSubfolders: false, allowFinderColors: false,
    favorites: [], recents: [], sortField: 'date', sortAscending: false, updatedAt: Date.now(),
    // v2.1+ 原版 Model.swift 新增的工作区字段
    fileMarks: {},        // path -> 'todo' | 'done'（轻量文件标记，不写系统标签）
    stagingItems: [],     // 「待放置」中转卡片中的条目（路径数组）
    stagingCollapsed: false,
    collections: [],      // 跨目录虚拟选集：(单选/多选引用，不移动文件) —— Windows 版把收藏夹卡片直接放在 nodes 里并以 isCollection 标识，这里只保存最近使用顺序等元信息
    collectionRecent: [],
  });
  Z.newCollection = () => ({
    workspaces: [Z.newWorkspace('工作区 1')], activeIndex: 0, fontSize: 11, sidebarVisible: true,
    sidebarItems: { flags: { favorites: true, locations: true, folderViews: true, workspaces: true, recents: true, collections: true } },
    logFileOperations: false, autoCardHeight: true, snapshots: [],
    // v2.4+ 新建文件模板与全局命名规则
    newFileTemplates: null,     // null → 使用 Z.DEFAULT_TEMPLATES
    newFileNameRule: '$name',
    showHiddenFiles: false,     // 工具栏隐藏文件开关（Ctrl+.），全局持久化
    // v2.6.3 新增：底部状态栏（显示菜单 → 显示状态栏）与行首复选框多选（设置 → 通用）
    statusBarVisible: true,
    checkboxSelection: true,
    // v2.6.4 新增：最小化及还原应用到分枝上的子卡片（设置 → 画布与快照，默认关闭）
    minimizeIncludesSubcards: false,
  });
  // 隐藏文件全局开关
  Z.showHidden = () => !!(Z.state.collection && Z.state.collection.showHiddenFiles);

  Z.ws = () => Z.state.collection.workspaces[Z.state.activeIndex];
  Z.node = (id) => Z.ws().nodes.find((n) => n.id === id);
  Z.newNode = (path, parentID, colorIndex, extra) => Object.assign({
    id: Z.uid(), path, x: 60, y: 60, colorIndex: colorIndex ?? 0, parentID: parentID || null, pinned: false,
    width: 456, height: 360, filterKind: 'all', filterExt: '', sizeColW: 78, dateColW: 132,
    searchQuery: null, searchScope: null, searchRoots: [], includeContent: false,
    minimized: false, autoHeight: true, note: '', noteColor: '',
    archivePath: null, thumbnailMode: false, isCollection: false, items: null, name: '',
  }, extra || {});

  Z.save = Z.debounce(() => {
    try { Z.ws().updatedAt = Date.now(); api.saveStore(Z.state.collection); } catch (e) { console.warn('save failed', e); }
  }, 300);
  Z.saveNow = () => { try { Z.ws().updatedAt = Date.now(); return api.saveStore(Z.state.collection); } catch (e) { return null; } };

  /* ---------------------------------- 提示 ---------------------------------- */
  /** v2.6.4：支持带操作按钮的提示条（如关闭卡片后的「已关闭“X” 撤销」，约 5 秒后自动隐去） */
  Z.toast = (msg, kind, ms, opts) => {
    Z._lastToastMsg = { text: String(msg == null ? '' : msg), kind: kind || '' };
    const wrap = Z.ui.toastWrap || document.getElementById('toast-wrap');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '') + (opts && opts.actionLabel ? ' has-action' : '');
    el.innerHTML = (kind === 'ok' ? Z.icon('check', 15) : '') + `<span>${Z.esc(msg)}</span>` + (opts && opts.actionLabel ? `<button class="toast-btn" type="button">${Z.esc(opts.actionLabel)}</button>` : '');
    wrap.appendChild(el);
    let timer = 0;
    const dismiss = () => { clearTimeout(timer); el.style.transition = 'opacity .25s, transform .25s'; el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; setTimeout(() => el.remove(), 280); };
    if (opts && opts.actionLabel) {
      el.querySelector('.toast-btn').addEventListener('click', (ev) => {
        ev.stopPropagation(); dismiss();
        if (opts.onAction) { try { opts.onAction(); } catch (e) { console.warn(e); } }
      });
      if (Z._actionToasts) Z._actionToasts.forEach((t) => t()); Z._actionToasts = [el];
      el._dismiss = dismiss;
    }
    timer = setTimeout(dismiss, ms || 2400);
  };
  /** 关闭带操作按钮的提示条（撤销栈变化后避免「撤销」按钮指向了别的操作） */
  Z.dismissActionToast = () => { for (const el of [...document.querySelectorAll('.toast.has-action')]) { try { el._dismiss ? el._dismiss() : el.remove(); } catch {} } if (Z._actionToasts) Z._actionToasts = []; };

  /* ---------------------------------- 排序与过滤 ---------------------------------- */
  Z.sortEntries = (entries, field, asc) => {
    const dir = asc ? 1 : -1;
    return entries.slice().sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let c = 0;
      if (field === 'size') c = (a.size || 0) - (b.size || 0);
      else if (field === 'date') c = (a.mtime || 0) - (b.mtime || 0);
      if (!c) c = a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
      return c * dir;
    });
  };
  Z.visibleEntries = (nodeId) => {
    const d = Z.state.cardData.get(nodeId);
    if (!d) return [];
    let list = d.entries;
    if (!d.includeHidden && !Z.showHidden()) list = list.filter((e) => !e.hidden);
    if (d.filterKind && d.filterKind !== 'all') { const k = d.filterKind; list = list.filter((e) => Z.filterMatches(e, k)); }
    if (d.filterExt) { const exts = d.filterExt.toLowerCase().split(/[;,\s]+/).filter(Boolean).map((x) => x.replace(/^\*?\.?/, '').replace(/^\*/, '')); if (exts.length) list = list.filter((e) => !e.isDir && (exts.includes('*') || exts.includes(Z.extOf(e.name)))); }
    if (d.nameFilter) { const terms = d.nameFilter.toLowerCase().split(/\s+/).filter(Boolean); list = list.filter((e) => terms.every((t) => e.name.toLowerCase().includes(t))); }
    return Z.sortEntries(list, d.sortField, d.sortAscending);
  };

  /* ---------------------------------- 撤销 / 重做 ---------------------------------- */
  Z.pushUndo = (entry) => {
    Z.state.undoStack.push(entry);
    if (Z.state.undoStack.length > 100) Z.state.undoStack.shift();
    Z.state.redoStack = [];
    Z.refreshToolbar && Z.refreshToolbar();
  };
  Z.undoLabel = () => (Z.state.undoStack.length ? Z.state.undoStack[Z.state.undoStack.length - 1].label : '');
  Z.redoLabel = () => (Z.state.redoStack.length ? Z.state.redoStack[Z.state.redoStack.length - 1].label : '');
  Z.doUndo = async () => {
    Z.dismissActionToast && Z.dismissActionToast();
    const e = Z.state.undoStack.pop();
    if (!e) { Z.toast('没有可撤销的操作'); return; }
    try {
      const res = await e.undo(); Z.state.redoStack.push(e);
      if (!e.customToast) {
        if (res && res.errors && res.errors.length) Z.toast(res.errors.join('；'), 'err', 3600);
        else Z.toast('已撤销：' + e.label, 'ok');
      }
    }
    catch (err) { Z.state.undoStack.push(e); Z.toast('撤销失败：' + (err.message || err), 'err'); }
    Z.refreshToolbar && Z.refreshToolbar();
  };
  Z.doRedo = async () => {
    Z.dismissActionToast && Z.dismissActionToast();
    const e = Z.state.redoStack.pop();
    if (!e) { Z.toast('没有可重做的操作'); return; }
    try { const res = await e.redo(); Z.state.undoStack.push(e); if (!e.customToast) Z.toast('已重做：' + e.label, 'ok'); }
    catch (err) { Z.state.redoStack.push(e); Z.toast('重做失败：' + (err.message || err), 'err'); }
    Z.refreshToolbar && Z.refreshToolbar();
  };
  Z.push = (entry) => { Z.state.undoStack.push(entry); Z.state.redoStack = []; if (Z.state.undoStack.length > 100) Z.state.undoStack.shift(); Z.refreshToolbar && Z.refreshToolbar(); };
  /** v2.6.4：可撤销操作列表（最新在前），供工具栏撤销按钮长按 / 右键的「最近操作」菜单使用 */
  Z.undoHistory = () => Z.state.undoStack.map((e, i) => ({ index: i, label: e.label })).reverse();
  /** v2.6.4：一次退到指定位置（含该条及其后的全部操作），返回按执行顺序排列的条目（最新在前） */
  Z.undoDownTo = async (targetIndex) => {
    const stack = Z.state.undoStack;
    if (typeof targetIndex !== 'number' || targetIndex < 0 || targetIndex >= stack.length) return [];
    const entries = [], errors = [];
    while (stack.length > targetIndex) {
      const e = stack.pop(); Z.state.redoStack.push(e); entries.push(e);
    }
    for (const e of entries) {
      try { const r = await e.undo(); if (r && r.errors && r.errors.length) errors.push(...r.errors); }
      catch (err) { errors.push(String((err && err.message) || err)); }
    }
    if (errors.length) Z.toast([...new Set(errors)].join('；'), 'err', 3600);
    Z.refreshToolbar && Z.refreshToolbar();
    return entries;
  };
  /** v2.6.4：可重做操作列表（下一步重做在前），供工具栏重做按钮长按 / 右键的「最近操作」菜单使用 */
  Z.redoHistory = () => Z.state.redoStack.map((e, i) => ({ index: i, label: e.label })).reverse();
  /** v2.6.4：一次重做回指定位置（含该条及其后的全部操作） */
  Z.redoDownTo = async (targetIndex) => {
    const stack = Z.state.redoStack;
    if (typeof targetIndex !== 'number' || targetIndex < 0 || targetIndex >= stack.length) return [];
    const entries = [], errors = [];
    while (stack.length > targetIndex) {
      const e = stack.pop(); Z.state.undoStack.push(e); entries.push(e);
    }
    for (const e of entries) {
      try { const r = await e.redo(); if (r && r.errors && r.errors.length) errors.push(...r.errors); }
      catch (err) { errors.push(String((err && err.message) || err)); }
    }
    if (errors.length) Z.toast([...new Set(errors)].join('；'), 'err', 3600);
    Z.refreshToolbar && Z.refreshToolbar();
    return entries;
  };
  /** v2.6.4：清理绑定到指定工作区的撤销/重做条目（关闭的是哪张卡片只属于那个工作区） */
  Z.removeUndoForWorkspace = (wsId) => {
    if (!wsId) return;
    const before = Z.state.undoStack.length + Z.state.redoStack.length;
    Z.state.undoStack = Z.state.undoStack.filter((e) => e.workspaceID !== wsId);
    Z.state.redoStack = Z.state.redoStack.filter((e) => e.workspaceID !== wsId);
    if (Z.state.undoStack.length + Z.state.redoStack.length !== before) Z.refreshToolbar && Z.refreshToolbar();
  };

  /* ---------------------------------- 操作记录 ---------------------------------- */
  Z.log = (type, detail, extra) => {
    const ws = Z.ws();
    if (!ws || !Z.state.collection.logFileOperations) return;
    api.logAppend(Object.assign({ type, detail, ok: true }, extra || {}));
  };

  /* ---------------------------------- 路径改写 ---------------------------------- */
  // 目录被重命名或移动后，把工作区中所有指向旧路径的卡片、便签、最近位置改写到新路径
  Z.rewritePaths = (oldPath, newPath) => {
    const ws = Z.ws();
    const map = (p) => {
      if (!p) return p;
      if (Z.samePath(p, oldPath)) return newPath;
      if (Z.isSubPath(p, oldPath)) return newPath + p.slice(oldPath.replace(/[\\/]+$/, '').length);
      return p;
    };
    let changed = false;
    for (const n of ws.nodes) {
      if (n.isSearchCard) continue;
      const np = map(n.path);
      if (np !== n.path) { n.path = np; changed = true; }
      if (n.searchRoots && n.searchRoots.length) n.searchRoots = n.searchRoots.map(map);
    }
    const notes = {};
    for (const [k, v] of Object.entries(ws.cardNotes || {})) notes[map(k)] = v;
    ws.cardNotes = notes;
    ws.recents = (ws.recents || []).map(map);
    ws.favorites = (ws.favorites || []).map(map);
    // v2.3+ 轻量文件标记随重命名 / 移动迁移
    if (ws.fileMarks) { const fm = {}; for (const [k, v] of Object.entries(ws.fileMarks)) fm[map(k)] = v; ws.fileMarks = fm; }
    // v2.2+ 「待放置」中转列表随路径迁移
    if (ws.stagingItems && ws.stagingItems.length) ws.stagingItems = ws.stagingItems.map(map);
    // v2.6+ 虚拟选集的引用条目随路径迁移，并记住本次映射供调用方同步卡片
    ws._lastPathMap = Object.assign(ws._lastPathMap || {}, { [oldPath]: newPath });
    Z.forEachCollectionNode && Z.forEachCollectionNode((n) => { if (n.items) { n.items = n.items.map((it) => { const k = typeof it === 'string' ? it : it.path; const nk = map(k); return typeof it === 'string' ? nk : Object.assign({}, it, { path: nk }); }); } });
    return changed;
  };
  // 删除目录后关闭指向其中的卡片
  Z.closeCardsIn = (dirPath) => {
    const ws = Z.ws();
    const removed = ws.nodes.filter((n) => !n.isSearchCard && !n.isCollection && (Z.samePath(n.path, dirPath) || Z.isSubPath(n.path, dirPath))).map((n) => n.id);
    if (!removed.length) return false;
    ws.nodes = ws.nodes.filter((n) => !removed.includes(n.id) || n.isSearchCard);
    // 修正父指针
    const ids = new Set(ws.nodes.map((n) => n.id));
    for (const n of ws.nodes) if (n.parentID && !ids.has(n.parentID)) n.parentID = null;
    removed.forEach((id) => { Z.state.cardData.delete(id); Z.state.selectedCards.delete(id); if (Z.state.maximized === id) Z.state.maximized = null; });
    return true;
  };

  /* ---------------------------------- 文件操作（含撤销） ---------------------------------- */
  Z.ops = {
    async move(paths, destDir, opts = {}) {
      if (!paths.length) return [];
      const res = await api.move(paths, destDir);
      const moved = res.filter((r) => r.dst && !r.skipped);
      for (const r of res) {
        if (r.error) { Z.log('移动', `${r.src} → ${destDir}（失败：${r.error}）`, { ok: false, src: r.src, dst: destDir }); }
      }
      if (moved.length) Z.log('移动', moved.map((r) => `${r.src} → ${r.dst}`).join('\n'), { src: moved.map((r) => r.src).join('\n'), dst: moved.map((r) => r.dst).join('\n') });
      else if (!res.some((r) => r.error) && res.length) Z.toast('已在目标位置');
      const errors = res.filter((r) => r.error);
      if (errors.length) Z.toast(errors[0].error, 'err');
      if (moved.length) {
        // 已打开的卡片随目录移动
        for (const r of moved) Z.rewritePaths(r.src, r.dst);
        Z.push({
          label: '移动 ' + moved.length + ' 项',
          undo: async () => { const back = await api.move(moved.map((r) => r.dst), [...new Set(moved.map((r) => Z.dirName(r.src)))]); back.forEach((b, i) => { if (b.dst) Z.rewritePaths(moved[i].dst, b.dst); }); await Z.reloadAll(); },
          redo: async () => { const again = await api.move(moved.map((r) => r.src), destDir); again.forEach((b, i) => { if (b.dst) Z.rewritePaths(moved[i].src, b.dst); }); await Z.reloadAll(); },
        });
      }
      await Z.reloadAll();
      return res;
    },
    async copy(paths, destDir) {
      if (!paths.length) return [];
      const res = await api.copy(paths, destDir);
      const done = res.filter((r) => r.dst);
      if (done.length) Z.log('复制', done.map((r) => `${r.src} → ${r.dst}`).join('\n'), { src: done.map((r) => r.src).join('\n'), dst: done.map((r) => r.dst).join('\n') });
      const errors = res.filter((r) => r.error);
      if (errors.length) Z.toast(errors[0].error, 'err');
      if (done.length) {
        Z.push({
          label: '复制 ' + done.length + ' 项',
          undo: async () => { for (const r of done.slice().reverse()) await api.trashPut([r.dst]); await Z.reloadAll(); },
          redo: async () => { const again = await api.copy(done.map((r) => r.src), destDir); done.forEach((d, i) => { if (again[i] && again[i].dst) d.dst = again[i].dst; }); await Z.reloadAll(); },
        });
        Z.toast(`已复制 ${done.length} 项`, 'ok');
      }
      await Z.reloadAll();
      return res;
    },
    async newFolder(dir) {
      const r = await api.mkdir(dir);
      if (!r.ok) { Z.toast('新建文件夹失败：' + r.error, 'err'); return null; }
      Z.log('新建文件夹', r.path, { dst: r.path });
      Z.push({ label: '新建文件夹', undo: async () => { await api.trashPut([r.path]); await Z.reloadAll(); }, redo: async () => { await api.mkdir(dir); await Z.reloadAll(); } });
      await Z.reloadAll();
      Z.toast('已新建文件夹「' + r.name + '」', 'ok');
      return r.path;
    },
    async rename(p, newName) {
      const oldBase = Z.baseName(p), newPath = Z.joinPath(Z.dirName(p), newName);
      const r = await api.rename(p, newName);
      if (!r.ok) { Z.toast(r.error === 'invalid' ? '名称包含非法字符或为保留名' : r.error === 'exists' ? '同名项目已存在' : '重命名失败：' + r.error, 'err'); return false; }
      const dst = r.path || newPath;
      Z.rewritePaths(p, dst);
      Z.log('重命名', `${p} → ${dst}`, { src: p, dst });
      Z.push({ label: '重命名 ' + oldBase, undo: async () => { const b = await api.rename(dst, oldBase); if (b.ok) Z.rewritePaths(dst, b.path || p); await Z.reloadAll(); }, redo: async () => { const b = await api.rename(p, newName); if (b.ok) Z.rewritePaths(p, b.path || dst); await Z.reloadAll(); } });
      await Z.reloadAll();
      return { path: dst, from: p };
    },
    async batchRename(pairs) {
      const changes = [];
      for (const { path: p, newName, oldName } of pairs) {
        if (oldName === newName) continue;
        const r = await api.rename(p, newName);
        if (r.ok) changes.push({ from: p, to: r.path, oldName, newName });
        else Z.toast(`「${oldName}」重命名失败：${r.error}`, 'err');
      }
      if (!changes.length) { await Z.reloadAll(); return 0; }
      for (const c of changes) Z.rewritePaths(c.from, c.to);
      Z.log('重命名', changes.map((c) => `${c.from} → ${c.to}`).join('\n'), {});
      Z.push({
        label: `批量重命名 ${changes.length} 项`,
        undo: async () => { for (const c of changes.slice().reverse()) { const r = await api.rename(c.to, c.oldName); if (r.ok) Z.rewritePaths(c.to, r.path || c.from); } await Z.reloadAll(); },
        redo: async () => { for (const c of changes) { const r = await api.rename(c.from, c.newName); if (r.ok) Z.rewritePaths(c.from, r.path || c.to); } await Z.reloadAll(); },
      });
      await Z.reloadAll();
      Z.toast(`已重命名 ${changes.length} 项`, 'ok');
      return changes.length;
    },
    async trash(paths) {
      if (!paths.length) return;
      const recs = await api.trashPut(paths);
      const ok = recs.filter((r) => r.id);
      const fail = recs.filter((r) => r.error);
      if (fail.length) Z.toast('移入回收站失败：' + fail[0].error, 'err');
      if (ok.length) {
        Z.log('移到回收站', ok.map((r) => r.originalPath).join('\n'), {});
        for (const r of ok) Z.closeCardsIn(r.originalPath);
        Z.push({
          label: '移到回收站 ' + ok.length + ' 项',
          undo: async () => { const rs = await api.trashRestore(ok.map((r) => r.id)); rs.forEach((x, i) => { if (x.ok && x.restoredTo !== ok[i].originalPath) Z.rewritePaths(ok[i].originalPath, x.restoredTo); }); await Z.reloadAll(); Z.refreshSidebar && Z.refreshSidebar(); },
          redo: async () => { await api.trashPut(ok.map((r) => (r.restoredTo || r.originalPath))); await Z.reloadAll(); Z.refreshSidebar && Z.refreshSidebar(); },
        });
        Z.toast(`已移到回收站 ${ok.length} 项（可 Ctrl+Z 撤销）`, 'ok');
      }
      await Z.reloadAll();
      Z.refreshSidebar && Z.refreshSidebar();
    },
    async restoreTrash(ids) {
      const rs = await api.trashRestore(ids);
      const ok = rs.filter((x) => x.ok).length;
      if (ok) Z.toast(`已还原 ${ok} 项`, 'ok');
      await Z.reloadAll(); Z.refreshSidebar && Z.refreshSidebar();
    },
    async purgeTrash(ids) {
      await api.trashPurge(ids);
      await Z.reloadAll(); Z.refreshSidebar && Z.refreshSidebar();
    },
    async emptyTrash() {
      await api.trashEmpty();
      await Z.reloadAll(); Z.refreshSidebar && Z.refreshSidebar();
    },
    async zip(paths) {
      if (!paths.length) return;
      const r = await api.zip(paths);
      if (!r.ok) { Z.toast('压缩失败：' + r.error, 'err'); Z.log('压缩', `${paths.join('、')}（失败：${r.error}）`, { ok: false }); return; }
      Z.log('压缩', `${paths.join('、')} → ${r.path}`, { dst: r.path });
      Z.push({ label: '压缩为 ' + r.name, undo: async () => { await api.trashPut([r.path]); await Z.reloadAll(); }, redo: async () => { await api.zip(paths); await Z.reloadAll(); } });
      await Z.reloadAll();
      Z.toast('已压缩为「' + r.name + '」', 'ok');
      return r.path;
    },
    async unzip(zipPath, mode) {
      const r = await api.unzip(zipPath, mode || 'folder');
      if (!r.ok) { Z.toast('解压失败：' + r.error, 'err'); Z.log('解压缩', `${zipPath}（失败：${r.error}）`, { ok: false }); return; }
      Z.log('解压缩', `${zipPath} → ${r.dest}`, { src: zipPath, dst: r.dest });
      if (r.created) Z.push({ label: '解压 ' + Z.baseName(zipPath), undo: async () => { await api.trashPut([r.created]); await Z.reloadAll(); }, redo: async () => { await api.unzip(zipPath, mode || 'folder'); await Z.reloadAll(); } });
      await Z.reloadAll();
      Z.toast('已解压到「' + (r.created ? Z.baseName(r.created) : Z.baseName(r.dest)) + '」', 'ok');
      return r;
    },
  };

  /* ---------------------------------- 剪贴板 ---------------------------------- */
  Z.clip = { paths: [], cut: false };
  Z.setClip = (paths, cut) => { Z.clip = { paths: paths.slice(), cut: !!cut }; Z.toast(cut ? `已剪切 ${paths.length} 项` : `已复制 ${paths.length} 项`); };
  Z.pasteInto = async (dir) => {
    if (!Z.clip.paths.length) { Z.toast('剪贴板为空'); return; }
    const { paths, cut } = Z.clip;
    if (cut) { await Z.ops.move(paths, dir); Z.clip = { paths: [], cut: false }; }
    else await Z.ops.copy(paths, dir);
  };
})();