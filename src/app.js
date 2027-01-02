// 应用入口：启动、侧栏、工具栏、菜单、快捷键、工作区/快照、右键菜单与设置窗口
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;
  const st = Z.state;
  const ws = () => Z.ws();

  /* ============================================================ 工具 ============================================================ */
  Z.updateEmpty = () => {
    const empty = !ws().nodes.length;
    const es = document.getElementById('empty-state');
    es && es.classList.toggle('hidden', !empty);
    document.body.classList.toggle('no-minimap', empty);
  };
  Z.refreshToolbar = () => {
    const u = document.getElementById('tb-undo'), r = document.getElementById('tb-redo');
    // v2.6.4：悬停显示最近一步的撤销/重做记录（长按或右键可查看最近操作列表）
    if (u) { u.disabled = !st.undoStack.length; const lb = Z.undoLabel(); u.title = st.undoStack.length ? (lb ? `撤销：${lb}（Ctrl+Z）\n长按或右键查看最近操作` : '撤销（Ctrl+Z）\n长按或右键查看最近操作') : '撤销（Ctrl+Z）'; }
    if (r) { r.disabled = !st.redoStack.length; const lb = Z.redoLabel(); r.title = st.redoStack.length ? (lb ? `重做：${lb}（Ctrl+Shift+Z）\n长按或右键查看最近操作` : '重做（Ctrl+Shift+Z）\n长按或右键查看最近操作') : '重做（Ctrl+Shift+Z）'; }
    const zl = document.getElementById('zoom-label'); if (zl) zl.textContent = Math.round((ws().zoom || 1) * 100) + '%';
    const sb = document.getElementById('tb-sidebar'); sb && sb.classList.toggle('on', !!st.collection.sidebarVisible);
    const sm = document.getElementById('tb-select'); sm && sm.classList.toggle('on', !!st.selectionMode);
    const tt = document.getElementById('tb-tidy'); tt && tt.classList.toggle('on', false);
    const lay = document.getElementById('tb-layout'); if (lay) lay.title = '排布方式：' + ({ treeRight: '向右展开', treeDown: '向下展开', radial: '星形放射', manual: '手动摆放' }[ws().layoutMode] || '');
    document.getElementById('ws-name').textContent = ws().name;
    api.setTitle(ws().name + ' — 枝格');
  };
  Z.updateFocus = () => { if (st.selectedCards.size === 1) st.focusNodeId = [...st.selectedCards][0]; Z.refreshSidebar(); };
  Z.applyThemeAll = () => {
    const w = ws(); if (!w) return;
    Z.applyTheme(w);
    for (const n of w.nodes) { Z.Card.renderHead(n); Z.Card.renderRows(n); }
    Z.Card.refreshOpenedStates();
    Z.Canvas.drawWires(); Z.Canvas.drawMinimap(); Z.refreshSidebar();
  };

  Z.openRoot = async (dirPath, opts = {}) => {
    if (!dirPath) return null;
    const w = ws();
    const existing = w.nodes.find((n) => !n.isSearchCard && !n.isCollection && !n.archivePath && Z.samePath(n.path, dirPath));
    if (existing) { if (existing.minimized) Z.Canvas.restoreMinimized(existing.id); Z.Canvas.focusNode(existing.id); return existing; }
    // 若父目录已在画布上，则作为子卡展开
    const parent = w.nodes.find((n) => !n.isSearchCard && !n.isCollection && !n.archivePath && Z.samePath(n.path, Z.dirName(dirPath)) && !Z.samePath(n.path, dirPath));
    if (parent) {
      const node = await Z.openChild(parent, dirPath);
      if (opts.focus !== false) Z.Canvas.focusNode(node.id);
      return node;
    }
    let x = 60, y = 60;
    if (w.layoutMode === 'manual') {
      // v2.5+ 手动排布：按最右卡 +40pt 向下找第一个不重叠位置，连续开新卡依次排开
      const spot = Z.Canvas.findFreeSpot(456, 360); x = spot.x; y = spot.y;
    }
    const node = Z.newNode(dirPath, null, (w.branchStart || 0) + (w.nodes.filter((n) => !n.parentID).length % 16));
    node.colorIndex = (node.colorIndex) % 16; node.x = x; node.y = y;
    w.nodes.push(node);
    w.recents = [dirPath, ...(w.recents || []).filter((p) => !Z.samePath(p, dirPath))].slice(0, 10);
    Z.Canvas.relayout();
    await Z.loadNode(node);
    if (opts.focus !== false) Z.Canvas.focusNode(node.id);
    Z.Canvas.animateOpen(node.id, null);
    Z.save(); Z.refreshSidebar(); Z.updateEmpty();
    return node;
  };

  Z.reloadAll = async () => {
    const w = ws();
    await Promise.all(w.nodes.map((n) => Z.loadNode(n, { quiet: true })));
    Z.Card.refreshOpenedStates();
    Z.Canvas.relayout();
    Z.refreshSidebar(); Z.updateEmpty();
  };

  /* ============================================================ 侧栏 ============================================================ */
  const FLAG_DEFAULTS = { workspaces: true, folderViews: true, collections: true, cardNotes: true, favorites: true, locations: true, recents: true, favHome: true, favDesktop: true, favDocuments: true, favDownloads: true, favPictures: true, favMusic: true, favMovies: true, customFavorites: true, locDrives: true, locTrash: true };
  Z.flag = (key) => { const f = st.collection.sidebarItems?.flags || {}; return f[key] === undefined ? (FLAG_DEFAULTS[key] ?? true) : !!f[key]; };
  Z.setFlag = (key, val) => { st.collection.sidebarItems = st.collection.sidebarItems || { flags: {} }; st.collection.sidebarItems.flags[key] = !!val; Z.save(); Z.refreshSidebar(); };

  Z.refreshSidebar = () => {
    const sb = document.getElementById('sidebar'); if (!sb) return;
    document.body.classList.toggle('sidebar-hidden', !st.collection.sidebarVisible);
    const info = st.info; if (!info) return;
    const w = ws();
    const iconColor = (name, color, size = 16) => `<span style="color:${color}">${Z.icon(name, size)}</span>`;
    let h = '';
    const head = (title, addId) => `<div class="sb-head"><span>${title}</span>${addId ? `<button class="sb-add" id="${addId}" title="新建">${Z.icon('plus', 14)}</button>` : ''}</div>`;
    const item = (o) => `<div class="sb-item ${o.active ? 'active' : ''}" data-action="${o.action}" ${o.path ? `data-path="${Z.esc(o.path)}"` : ''} ${o.value !== undefined ? `data-value="${Z.esc(o.value)}"` : ''} title="${Z.esc(o.title || o.label)}">${o.icon || ''}<span class="sb-label">${Z.esc(o.label)}</span>${o.meta ? `<span class="sb-meta">${Z.esc(o.meta)}</span>` : ''}${o.x ? `<button class="sb-x" data-remove="${Z.esc(o.x)}" title="移除收藏（不删除磁盘文件）">${Z.icon('x', 12)}</button>` : ''}</div>`;

    if (Z.flag('workspaces')) {
      h += head('工作区', 'sb-new-ws');
      st.collection.workspaces.forEach((w2, i) => {
        h += item({ action: 'ws', value: String(i), active: i === st.activeIndex, label: w2.name, meta: String(w2.nodes.length), icon: `<span class="sb-ic"><span class="ws-dot" style="background:${i === st.activeIndex ? 'var(--accent)' : 'var(--fg2)'};opacity:${i === st.activeIndex ? 1 : .45}"></span></span>`, title: '单击切换，双击重命名，右键管理' });
      });
    }
    if (Z.flag('folderViews')) {
      const cards = w.nodes.filter((n) => !n.isSearchCard && !n.isCollection);
      if (cards.length) {
        h += head('文件夹视图');
        for (const n of cards) {
          h += item({ action: 'card', value: n.id, label: Z.baseName(n.path) || n.path, title: n.path, icon: `<span class="sb-ic" style="color:${Z.branchColor(n)}">${Z.icon(n.minimized ? 'circle' : 'folderOpen', 16)}</span>`, active: st.selectedCards.has(n.id) });
        }
      }
    }
    // v2.6+ 选集分区：没有选集时自动收起
    if (Z.flag('collections')) {
      const cols = w.nodes.filter((n) => n.isCollection);
      if (cols.length) {
        h += head('选集');
        for (const n of cols) {
          h += item({ action: 'collection', value: n.id, label: n.name || '选集', title: '选集卡片：跨目录引用条目（仅引用，不移文件）', meta: String((n.items || []).length), icon: `<span class="sb-ic" style="color:${Z.branchColor(n)}">${Z.icon('collection', 16)}</span>`, active: st.selectedCards.has(n.id) });
        }
      }
    }
    if (Z.flag('favorites')) {
      h += head('收藏', 'sb-add-fav');
      const favs = [['favHome', 'home', '主目录', info.home, '#4f95e0'], ['favDesktop', 'desktop', '桌面', info.special.desktop, '#4f95e0'], ['favDocuments', 'documents', '文档', info.special.documents, '#3fa39a'], ['favDownloads', 'download', '下载', info.special.downloads, '#48a868'], ['favPictures', 'pictures', '图片', info.special.pictures, '#e39a3b'], ['favMusic', 'music', '音乐', info.special.music, '#d95f8a'], ['favMovies', 'video', '视频', info.special.videos, '#8a63d2']];
      for (const [fk, ic, label, p, color] of favs) if (Z.flag(fk) && p) h += item({ action: 'open', path: p, label, icon: `<span class="sb-ic">${iconColor(ic, color, 16)}</span>` });
      if (Z.flag('customFavorites')) for (const p of w.favorites || []) h += item({ action: 'open', path: p, label: Z.baseName(p) || p, title: p, icon: `<span class="sb-ic">${iconColor('star', '#e3a43b', 15)}</span>`, x: p });
      if (!((w.favorites || []).length) && Z.flag('customFavorites')) h += `<div class="sb-empty">点标题右侧 + 添加自定义收藏</div>`;
    }
    if (Z.flag('locations')) {
      h += head('位置');
      if (Z.flag('locDrives')) {
        for (const d of info.drives) {
          const free = d.total ? Z.fmtSize(d.free) + ' 可用' : '';
          h += item({ action: 'open', path: d.root, label: (d.label ? d.label + ' ' : '') + (d.letter === 'C' ? '本地磁盘 (C:)' : `磁盘 (${d.letter}:)`), meta: free, icon: `<span class="sb-ic">${iconColor('disk', '#7d8794', 16)}</span>`, title: d.root });
        }
      }
      if (Z.flag('locTrash')) h += item({ action: 'trash', label: '回收站', meta: info.trashCount ? String(info.trashCount) : '', icon: `<span class="sb-ic">${iconColor('trash', '#7d8794', 16)}</span>`, title: '枝格回收站：可还原或彻底删除' });
    }
    if (Z.flag('recents') && (w.recents || []).length) {
      h += head('最近打开');
      for (const p of w.recents.slice(0, 6)) h += item({ action: 'open', path: p, label: Z.baseName(p) || p, title: p, icon: `<span class="sb-ic">${iconColor('refresh', '#7d8794', 15)}</span>` });
    }
    // v2.6.3：「标签」分区中的「卡片便签」入口（带数量角标），点击打开 / 收起便签抽屉
    if (Z.flag('cardNotes')) {
      const noteCount = Object.keys(w.cardNotes || {}).length;
      const drawerOpen = !!(Z.NotesDrawer && Z.NotesDrawer.open);
      h += head('标签');
      h += item({ action: 'notes', active: drawerOpen, label: '卡片便签', title: '卡片便签抽屉：汇总当前工作区全部便签，可搜索、编辑与定位卡片', meta: noteCount ? String(noteCount) : '', icon: `<span class="sb-ic">${iconColor('note', drawerOpen ? '#4587d1' : '#7d8794', 15)}</span>` });
    }
    sb.innerHTML = h;

    sb.querySelectorAll('.sb-item').forEach((el) => {
      const path = el.dataset.path;
      if (path) {
        el.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.classList.add('dragover'); } });
        el.addEventListener('dragleave', () => el.classList.remove('dragover'));
        el.addEventListener('drop', async (e) => {
          e.preventDefault(); e.stopPropagation(); el.classList.remove('dragover');
          const files = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
          if (files.length) { if (e.ctrlKey) await Z.ops.copy(files, path); else await Z.ops.move(files, path); }
        });
      }
    });
  };

  function bindSidebar() {
    const sb = document.getElementById('sidebar');
    sb.addEventListener('click', async (e) => {
      const rm = e.target.closest('[data-remove]');
      if (rm) { const p = rm.dataset.remove; ws().favorites = (ws().favorites || []).filter((x) => x !== p); Z.save(); Z.refreshSidebar(); Z.toast('已从收藏中移除（磁盘文件不受影响）'); return; }
      const addFav = e.target.closest('#sb-add-fav'); if (addFav) { Z.addFavorite(); return; }
      const addWs = e.target.closest('#sb-new-ws'); if (addWs) { Z.createWorkspace(); return; }
      const el = e.target.closest('.sb-item'); if (!el) return;
      const act = el.dataset.action;
      if (act === 'ws') Z.switchWorkspace(Number(el.dataset.value));
      else if (act === 'open') { Z.openRoot(el.dataset.path); }
      else if (act === 'card') { const n = Z.node(el.dataset.value); if (n) { if (n.minimized) Z.Canvas.restoreMinimized(n.id); Z.Canvas.focusNode(n.id); } }
      else if (act === 'collection') { const n = Z.node(el.dataset.value); if (n) { if (n.minimized) Z.Canvas.restoreMinimized(n.id); Z.Canvas.focusNode(n.id); Z.Canvas.revealNodeIfOutside(n.id); } }
      else if (act === 'notes') { Z.toggleNotesDrawer && Z.toggleNotesDrawer(); }
      else if (act === 'trash') Z.openTrashWindow();
    });
    sb.addEventListener('dblclick', (e) => { const el = e.target.closest('.sb-item[data-action="ws"]'); if (el) Z.renameWorkspace(Number(el.dataset.value)); });
    sb.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.sb-item'); if (!el) return;
      e.preventDefault();
      const act = el.dataset.action;
      if (act === 'collection') { const n = Z.node(el.dataset.value); if (!n) return; Z.menu.show(e.clientX, e.clientY, [{ label: '定位到卡片', icon: 'collection', action: () => Z.Canvas.focusNode(n.id) }, { label: '重命名选集…', icon: 'rename', action: () => Z.renameCollection(n) }, { label: '复制选集清单', icon: 'copy', action: () => Z.copyText((n.items || []).map((it) => (typeof it === 'string' ? it : it.path)).join('\n')) }, { sep: true }, { label: '关闭并移除该选集卡', icon: 'x', danger: true, action: () => Z.closeCard(n.id) }]); }
      else if (act === 'ws') { const i = Number(el.dataset.value); Z.menu.show(e.clientX, e.clientY, [{ label: '切换到此工作区', icon: 'check', action: () => Z.switchWorkspace(i) }, { label: '重命名工作区…', icon: 'rename', action: () => Z.renameWorkspace(i) }, { label: '新建工作区…', icon: 'plus', action: () => Z.createWorkspace() }, { sep: true }, { label: '删除工作区', icon: 'trash', danger: true, action: () => Z.deleteWorkspace(i) }]); }
      else if (el.dataset.path) {
        const p = el.dataset.path;
        const custom = !!(el.querySelector('.sb-x'));
        Z.menu.show(e.clientX, e.clientY, [
          { label: '在画布中打开', icon: 'folderOpen', action: () => Z.openRoot(p) },
          { label: '在资源管理器中显示', icon: 'external', action: () => api.reveal(p) },
          { label: '复制完整路径', icon: 'copy', action: () => Z.copyText(p) },
          custom ? { sep: true } : null, custom ? { label: '移除收藏', icon: 'x', danger: true, action: () => { ws().favorites = ws().favorites.filter((x) => x !== p); Z.save(); Z.refreshSidebar(); } } : null,
        ]);
      }
    });
  }
  Z.addFavorite = async () => {
    const p = await api.pickOneFolder('选择要收藏的文件夹');
    if (!p) return;
    const w = ws(); w.favorites = w.favorites || [];
    if (w.favorites.some((x) => Z.samePath(x, p))) { Z.toast('该位置已在收藏中'); return; }
    w.favorites.push(p); Z.save(); Z.refreshSidebar(); Z.toast('已添加到收藏', 'ok');
  };
  Z.openTrashWindow = async () => {
    const list = await api.trashList();
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="log-tools"><span class="hint" style="flex:1">枝格回收站保存在应用数据目录中：移到这里的项目可随时还原到原位置，也可以彻底删除。</span><button class="btn small danger" id="tr-empty" ${list.length ? '' : 'disabled'}>清空回收站</button></div><div class="log-list" style="height:380px"></div>`;
    const listEl = wrap.querySelector('.log-list');
    const draw = (items) => {
      listEl.innerHTML = items.length ? items.slice().reverse().map((r) => `<div class="log-row" data-id="${r.id}">${Z.fileIcon(r.name, r.isDir, false)}<div style="flex:1;min-width:0"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Z.esc(r.name)}</div><div class="hint" style="font-size:.82em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">原位置：${Z.esc(r.originalPath)}　·　删除于 ${Z.fmtDate(r.deletedAt)}</div></div><button class="btn small" data-restore="${r.id}">还原</button><button class="btn small danger" data-purge="${r.id}">彻底删除</button></div>`).join('') : '<div class="rows-msg">回收站是空的</div>';
      wrap.querySelector('#tr-empty').disabled = !items.length;
    };
    draw(list);
    const m = Z.modal({ title: '回收站', body: wrap, width: 720, icon: 'trash', foot: [{ label: '关闭' }] });
    listEl.addEventListener('click', async (e) => {
      const rs = e.target.closest('[data-restore]'), pg = e.target.closest('[data-purge]');
      if (rs) { await Z.ops.restoreTrash([rs.dataset.restore]); draw(await api.trashList()); Z.refreshSidebar(); }
      else if (pg) { if (await Z.confirm({ title: '彻底删除', message: '彻底删除后无法恢复，确定继续吗？', okText: '彻底删除', danger: true })) { await Z.ops.purgeTrash([pg.dataset.purge]); draw(await api.trashList()); Z.refreshSidebar(); } }
    });
    wrap.querySelector('#tr-empty').addEventListener('click', async () => { if (await Z.confirm({ title: '清空回收站', message: '将彻底删除回收站中的全部项目，无法恢复。', okText: '清空', danger: true })) { await Z.ops.emptyTrash(); draw([]); Z.refreshSidebar(); } });
  };

  /* ============================================================ 工作区 ============================================================ */
  Z.switchWorkspace = async (i) => {
    if (i === st.activeIndex || !st.collection.workspaces[i]) return;
    await Z.saveNow();
    const prevWS = ws() ? ws().id : null;
    st.collection.activeIndex = i; st.activeIndex = i;
    // v2.6.4：撤销/重做记录不跨工作区，切换后清理绑定到其他工作区的条目（含关闭卡片等带快照的记录）
    if (prevWS && prevWS !== ws().id && Z.removeUndoForWorkspace) { Z.removeUndoForWorkspace(prevWS); Z.removeUndoForWorkspace(null); }
    // 清空当前画布 DOM
    for (const id of [...Z.Card.els.keys()]) Z.Card.destroy(id);
    for (const id of [...Z.Canvas.minis.keys()]) Z.Canvas.removeMini(id);
    st.cardData.clear(); st.selectedCards.clear(); st.maximized = null; st.focusNodeId = null;
    Z.Canvas.maxLayer.classList.remove('on');
    Z.applyTheme(ws());
    Z.Canvas.relayout();
    await Promise.all(ws().nodes.map((n) => Z.loadNode(n, { quiet: true })));
    Z.Canvas.relayout(); Z.Card.refreshOpenedStates();
    Z.refreshSidebar(); Z.refreshToolbar(); Z.updateEmpty(); Z.save();
    if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
  };
  Z.createWorkspace = async () => {
    const name = await Z.prompt({ title: '新建工作区', label: '工作区名称', value: `工作区 ${st.collection.workspaces.length + 1}`, okText: '创建' });
    if (name === null) return;
    st.collection.workspaces.push(Z.newWorkspace(name.trim() || `工作区 ${st.collection.workspaces.length + 1}`));
    await Z.switchWorkspace(st.collection.workspaces.length - 1);
  };
  Z.renameWorkspace = async (i) => {
    const idx = i === undefined ? st.activeIndex : i;
    const target = st.collection.workspaces[idx]; if (!target) return;
    const name = await Z.prompt({ title: '重命名工作区', label: '工作区名称', value: target.name, okText: '保存' });
    if (name === null || !name.trim()) return;
    target.name = name.trim(); if (idx === st.activeIndex) Z.refreshToolbar();
    Z.save(); Z.refreshSidebar();
  };
  Z.deleteWorkspace = async (i) => {
    const target = st.collection.workspaces[i]; if (!target) return;
    if (st.collection.workspaces.length === 1) { const ok = await Z.confirm({ title: '清空工作区', message: '这是最后一个工作区，将清空画布上的全部卡片（不会删除磁盘文件）。', okText: '清空', danger: true }); if (!ok) return; ws().nodes = []; await Z.switchWorkspace(0).catch(() => {}); for (const id of [...Z.Card.els.keys()]) Z.Card.destroy(id); Z.removeUndoForWorkspace && Z.removeUndoForWorkspace(ws().id); Z.Canvas.relayout(); Z.updateEmpty(); Z.save(); Z.refreshSidebar(); Z.refreshToolbar(); if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh(); return; }
    const ok = await Z.confirm({ title: '删除工作区', message: `将删除工作区「${Z.esc(target.name)}」及其画布配置（不会删除磁盘文件）。`, okText: '删除', danger: true });
    if (!ok) return;
    st.collection.workspaces.splice(i, 1);
    const next = Math.min(i, st.collection.workspaces.length - 1);
    st.collection.activeIndex = next === st.activeIndex ? -1 : st.activeIndex; // 强制切换
    await Z.switchWorkspace(next);
  };

  /* ============================================================ 快照 ============================================================ */
  Z.saveSnapshot = async () => {
    const def = `快照 ${st.collection.snapshots.length + 1}`;
    const name = await Z.prompt({ title: '保存画布快照', label: '快照名称（只记录卡片、坐标、缩放与排布，不改动磁盘文件）', value: def, okText: '保存快照' });
    if (name === null) return;
    const w = ws();
    st.collection.snapshots.push({ id: Z.uid(), name: name.trim() || def, createdAt: Date.now(), nodes: JSON.parse(JSON.stringify(w.nodes)), panX: w.panX || 0, panY: w.panY || 0, zoom: w.zoom || 1, layoutMode: w.layoutMode });
    Z.save(); Z.toast('已保存快照「' + (name.trim() || def) + '」', 'ok');
  };
  Z.restoreSnapshot = async (id) => {
    const snap = st.collection.snapshots.find((s) => s.id === id); if (!snap) return;
    const w = ws();
    if (st.maximized) Z.Canvas.restoreMaximized(false);
    for (const cid of [...Z.Card.els.keys()]) Z.Card.destroy(cid);
    for (const cid of [...Z.Canvas.minis.keys()]) Z.Canvas.removeMini(cid);
    st.cardData.clear(); st.selectedCards.clear();
    if (Z.removeUndoForWorkspace) Z.removeUndoForWorkspace(w.id);
    const valid = new Set((await api.info()).drives.map((d) => d.root.toLowerCase()));
    w.nodes = JSON.parse(JSON.stringify(snap.nodes)); w.panX = snap.panX; w.panY = snap.panY; w.zoom = snap.zoom; w.layoutMode = snap.layoutMode;
    Z.Canvas.relayout();
    await Promise.all(w.nodes.map((n) => Z.loadNode(n, { quiet: true })));
    Z.Canvas.relayout(); Z.Card.refreshOpenedStates(); Z.save(); Z.refreshSidebar(); Z.updateEmpty(); Z.refreshToolbar();
    if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
    Z.toast('已恢复快照「' + snap.name + '」', 'ok');
  };
  Z.deleteSnapshot = async (id) => {
    const snap = st.collection.snapshots.find((s) => s.id === id); if (!snap) return;
    if (!(await Z.confirm({ title: '删除快照', message: `确定删除快照「${Z.esc(snap.name)}」吗？`, okText: '删除', danger: true }))) return;
    st.collection.snapshots = st.collection.snapshots.filter((s) => s.id !== id); Z.save(); Z.toast('已删除快照');
  };
  Z.snapshotMenu = () => {
    const items = [{ label: '保存当前快照…', icon: 'camera', action: () => Z.saveSnapshot() }];
    if (st.collection.snapshots.length) { items.push({ sep: true }); for (const s of st.collection.snapshots) items.push({ label: `恢复“${s.name}”`, icon: 'restore', hint: Z.fmtTime(s.createdAt), action: () => Z.restoreSnapshot(s.id) }); items.push({ sep: true }); items.push({ label: '删除快照…', icon: 'trash', danger: true, sub: () => st.collection.snapshots.map((s) => ({ label: s.name, action: () => Z.deleteSnapshot(s.id) })) }); }
    return items;
  };

  /* ============================================================ 排布与视图 ============================================================ */
  Z.setLayout = (mode) => {
    const w = ws();
    if (w.layoutMode === 'manual' && mode !== 'manual') { /* 自动排布会覆盖手动坐标 */ }
    w.layoutMode = mode; Z.Canvas.relayout(); Z.Canvas.animateWires(360); Z.save(); Z.refreshToolbar();
    Z.toast('排布方式：' + ({ treeRight: '向右展开', treeDown: '向下展开', radial: '星形放射', manual: '手动摆放' }[mode]), '', 1300);
  };
  const LAYOUTS = [['treeRight', '向右展开', 'Ctrl+1'], ['treeDown', '向下展开', 'Ctrl+2'], ['radial', '星形放射', 'Ctrl+3'], ['manual', '手动摆放', 'Ctrl+4']];
  Z.layoutMenu = () => LAYOUTS.map(([k, label, key]) => ({ label, hint: key, checked: ws().layoutMode === k, action: () => Z.setLayout(k) }));
  Z.toggleSidebar = () => { st.collection.sidebarVisible = !st.collection.sidebarVisible; Z.save(); Z.refreshSidebar(); Z.refreshToolbar(); };

  /* ============================================================ 右键菜单 ============================================================ */
  Z.selectedEntries = (node) => {
    const d = Z.getData(node.id);
    return [...d.selected].map((p) => Z.Card.entryFor(node, p)).filter(Boolean);
  };
  Z.renameEntry = async (ent) => {
    if (!ent) return;
    const name = await Z.prompt({ title: ent.isDir ? '重命名文件夹' : '重命名', label: '新名称', value: ent.name, okText: '重命名' });
    if (name === null || name === ent.name) return;
    await Z.ops.rename(ent.path, name.trim());
  };
  Z.trashEntries = async (ents) => {
    if (!ents.length) return;
    const names = ents.slice(0, 5).map((e) => e.name).join('、') + (ents.length > 5 ? ` 等 ${ents.length} 项` : '');
    const ok = await Z.confirm({ title: '移到回收站', message: `将把以下 ${ents.length} 个项目移到枝格回收站：`, detail: names + '\n可在侧栏「回收站」还原，或按 Ctrl+Z 撤销。', okText: '移到回收站', danger: true });
    if (ok) await Z.ops.trash(ents.map((e) => e.path));
  };

  Z.showEntryMenu = (x, y, node) => {
    const ents = Z.selectedEntries(node); if (!ents.length) return;
    const single = ents[0], multi = ents.length > 1;
    if (node.isSearchCard) {
      Z.menu.show(x, y, [
        { label: single.isDir ? '在画布中展开' : '打开并定位到卡片', icon: 'folderOpen', action: () => { Z.search.close(); Z.search.openHit(single); } },
        { label: '快速查看', icon: 'eye', action: () => Z.quicklook.show(ents, 0) },
        { label: '在资源管理器中显示', icon: 'external', action: () => api.reveal(single.path) },
        { sep: true }, { label: '复制完整路径', icon: 'copy', action: () => Z.copyText(ents.map((e) => e.path).join('\n')) },
        { label: '属性', icon: 'info', action: () => Z.openProperties(single.path) },
      ]);
      return;
    }
    const paths = ents.map((e) => e.path);
    const d = Z.getData(node.id);
    const openedChild = single.isDir && ws().nodes.find((n) => n.parentID === node.id && Z.samePath(n.path, single.path));
    const items = [];
    if (multi) {
      items.push({ label: `打开所选 ${ents.length} 项`, icon: 'folderOpen', action: () => ents.forEach((e) => api.open(e.path)) });
    } else if (single.isDir) {
      items.push({ label: openedChild ? '定位到已展开的卡片' : '在画布中展开', icon: 'folderOpen', action: () => { if (openedChild) { Z.Canvas.focusNode(openedChild.id); } else Z.activateEntry(node, single); } });
    } else {
      items.push({ label: '打开', icon: 'folderOpen', action: () => api.open(single.path) });
      items.push({ label: '打开方式…', icon: 'app', action: () => api.openWith(single.path) });
    }
    items.push({ label: '快速查看', icon: 'eye', hint: 'Space', action: () => Z.quicklook.show(ents, 0) });
    items.push({ sep: true });
    items.push({ label: '复制', icon: 'copy', hint: 'Ctrl+C', action: () => Z.setClip(paths, false) });
    items.push({ label: '剪切', icon: 'cut', hint: 'Ctrl+X', action: () => Z.setClip(paths, true) });
    items.push({ label: '粘贴', icon: 'paste', hint: 'Ctrl+V', disabled: !Z.clip.paths.length, action: () => Z.pasteInto(node.path) });
    items.push({ label: '新建文件夹', icon: 'folderPlus', hint: 'Ctrl+Shift+N', action: () => Z.ops.newFolder(node.path) });
    items.push({ sep: true });
    items.push({ label: '重命名', icon: 'rename', hint: 'F2', disabled: multi, action: () => Z.renameEntry(single) });
    items.push({ label: '批量重命名…', icon: 'rename', action: () => Z.openBatchRename(ents) });
    items.push({ label: '压缩为 ZIP', icon: 'zip', action: () => Z.ops.zip(paths) });
    if (!multi && Z.extOf(single.name) === 'zip' && !single.isDir) {
      items.push({ label: '解压到此处', icon: 'unzip', action: () => Z.ops.unzip(single.path, 'here') });
      items.push({ label: `解压到“${single.name.replace(/\.zip$/i, '')}”文件夹`, icon: 'unzip', action: () => Z.ops.unzip(single.path, 'folder') });
      items.push({ label: '查看压缩包内容', icon: 'eye', action: () => Z.openZipPreview(single) });
    }
    items.push({ sep: true });
    items.push({ label: '移到回收站', icon: 'trash', hint: 'Delete', danger: true, action: () => Z.trashEntries(ents) });
    items.push({ sep: true });
    items.push({ label: '复制完整路径', icon: 'copy', action: () => Z.copyText(paths.join('\n')) });
    if (!multi) {
      items.push({ label: '在资源管理器中显示', icon: 'external', action: () => api.reveal(single.path) });
      items.push({ label: '在此处打开终端', icon: 'terminal', action: () => api.terminal(single.isDir ? single.path : Z.dirName(single.path)) });
      items.push({ label: '属性', icon: 'info', hint: 'Alt+Enter', action: () => Z.openProperties(single.path) });
    }
    Z.menu.show(x, y, items);
  };

  Z.openZipPreview = async (ent) => {
    const r = await api.zipPreview(ent.path);
    const wrap = document.createElement('div');
    if (!r.ok) wrap.innerHTML = `<div class="hint">无法读取压缩包：${Z.esc(r.error)}</div>`;
    else wrap.innerHTML = `<div class="hint" style="margin-bottom:8px">共 ${r.entries.length} 个条目</div><div class="log-list" style="height:360px">${r.entries.slice(0, 800).map((e) => `<div class="log-row"><span style="flex:1;word-break:break-all">${Z.icon(e.isDir ? 'folderOpen' : 'circle', 14)} ${Z.esc(e.name)}</span><span class="lg-time">${e.isDir ? '目录' : Z.fmtSize(e.size)}</span></div>`).join('')}</div>`;
    Z.modal({ title: '压缩包内容 · ' + ent.name, body: wrap, width: 620, icon: 'zip', foot: [{ label: '解压到此处', onClick: () => Z.ops.unzip(ent.path, 'here') }, { label: '解压到同名文件夹', cls: 'primary', onClick: () => Z.ops.unzip(ent.path, 'folder') }, { label: '关闭' }] });
  };

  Z.showCardMenu = (x, y, id) => {
    const n = Z.node(id); if (!n) return;
    const items = [];
    if (!n.isSearchCard) {
      items.push({ label: '便签…', icon: 'note', action: () => Z.openNote(n) });
      items.push({ label: '标记色', icon: 'bookmark', sub: () => [{ custom: () => { const d = document.createElement('div'); d.className = 'menu-swatches'; const nk = Z.noteKey(n); const cur = Z.getNote(nk).colorHex || ''; const mk = (c, title) => { const b = document.createElement('button'); b.className = 'sw' + (cur === c ? ' on' : ''); b.title = title; b.style.background = c || 'linear-gradient(135deg,#4587d1 50%,#cf7d45 50%)'; b.addEventListener('click', () => { const note = Z.getNote(nk); Z.writeNote(nk, note.text || '', c || ''); Z.menu.close(); }); return b; }; d.appendChild(mk('', '跟随分支色')); Z.NOTE_COLORS.forEach((c) => d.appendChild(mk(c, '标记色'))); return d; } }] });
      items.push({ label: '分支色', icon: 'circle', sub: () => Z.PALETTE.map(([name, hex], i) => ({ label: `${name}`, checked: n.colorIndex === i, action: () => { n.colorIndex = i; Z.Card.renderHead(n); Z.Card.renderRows(n); Z.Card.refreshOpenedStates(); Z.Canvas.relayout(); Z.Canvas.syncMinis(); Z.save(); } })) });
    }
    items.push({ label: n.isSearchCard ? '重新检索' : '刷新', icon: 'refresh', hint: 'F5', action: () => Z.loadNode(n) });
    const pinned = n.pinned;
    items.push({ label: pinned ? '取消固定' : '固定位置', icon: 'pin', action: () => { if (!pinned) { const p = Z.Canvas.positions.get(n.id) || { x: n.x, y: n.y }; n.x = p.x; n.y = p.y; } n.pinned = !pinned; Z.Canvas.relayout(); Z.save(); } });
    items.push({ sep: true });
    items.push({ label: st.maximized === id ? '恢复卡片' : '最大化', icon: 'fit', action: () => Z.Canvas.toggleMaximize(id) });
    items.push({ label: n.minimized ? '恢复卡片' : '最小化', icon: 'minus', action: () => { n.minimized ? Z.Canvas.restoreMinimized(id) : Z.Canvas.minimize(id); } });
    if (!n.isSearchCard) {
      items.push({ sep: true });
      items.push({ label: '复制文件夹路径', icon: 'copy', action: () => Z.copyText(n.path) });
      items.push({ label: '在资源管理器中显示', icon: 'external', action: () => api.reveal(n.path) });
      items.push({ label: '在终端中打开', icon: 'terminal', action: () => api.terminal(n.path) });
    }
    items.push({ sep: true });
    items.push({ label: '关闭卡片', icon: 'x', danger: true, action: () => Z.closeCard(id) });
    Z.menu.show(x, y, items);
  };

  Z.showCanvasMenu = (x, y) => {
    const w = ws();
    Z.menu.show(x, y, [
      { label: '打开文件夹…', icon: 'folderOpen', hint: 'Ctrl+O', action: () => Z.openFolderDialog() },
      { label: '添加收藏…', icon: 'star', action: () => Z.addFavorite() },
      { sep: true },
      { label: '排布方式', icon: 'layout', sub: Z.layoutMenu() },
      { label: '一键整理画布', icon: 'tidy', action: () => Z.Canvas.tidyCards() },
      { label: '适配全部卡片', icon: 'fit', hint: 'Ctrl+0', action: () => Z.Canvas.fitCanvas() },
      { sep: true },
      { label: '保存当前快照…', icon: 'camera', action: () => Z.saveSnapshot() },
      ...(st.collection.snapshots.length ? [{ label: '恢复快照', icon: 'restore', sub: () => st.collection.snapshots.map((s) => ({ label: s.name, hint: Z.fmtTime(s.createdAt), action: () => Z.restoreSnapshot(s.id) })) }] : []),
      { sep: true },
      { label: '全选卡片', icon: 'select', hint: 'Ctrl+A', action: () => { Z.Canvas.setSelectedCards(new Set(w.nodes.filter((n) => !n.minimized).map((n) => n.id))); } },
      { label: '框选模式', icon: 'select', checked: st.selectionMode, action: () => Z.toggleSelectionMode() },
      { sep: true },
      { label: '设置…', icon: 'settings', hint: 'Ctrl+,', action: () => Z.openSettings() },
    ]);
  };
  Z.toggleSelectionMode = () => { st.selectionMode = !st.selectionMode; Z.refreshToolbar(); if (st.selectionMode) Z.toast('框选模式已开启：在空白处拖动即可框选卡片'); };
  Z.onCanvasContextMenu = onCanvasContextMenu;
  function onCanvasContextMenu(e) { if (e.target.closest('.card, .mini, .menu')) return; e.preventDefault(); Z.showCanvasMenu(e.clientX, e.clientY); }

  /* ============================================================ 打开文件夹 / 标题栏 ============================================================ */
  Z.openFolderDialog = async () => {
    const list = await api.pickFolder();
    if (!list || !list.length) return;
    for (const p of list) await Z.openRoot(p, { focus: list.length === 1 });
    if (list.length > 1) Z.Canvas.fitCanvas();
    Z.save();
  };

  /* ============================================================ 工具栏 ============================================================ */
  function buildToolbar() {
    const L = document.getElementById('tb-left'), R = document.getElementById('tb-right');
    L.innerHTML = `
      <button class="tb-btn" id="tb-open" title="打开（文件夹… / 指定路径…）">${Z.icon('folderOpen', 18)}</button>
      <button class="tb-btn" id="tb-newcol" title="新建选集（跨目录引用条目）">${Z.icon('collection', 18)}</button>
      <button class="tb-btn" id="tb-search" title="搜索文件（Ctrl+Shift+F）">${Z.icon('search', 18)}</button>
      <button class="tb-btn" id="tb-sidebar" title="显示 / 隐藏侧栏（Ctrl+\\）">${Z.icon('sidebar', 18)}</button>
      <span class="tb-sep"></span>
      <button class="tb-btn" id="tb-layout" title="排布方式">${Z.icon('layout', 18)}</button>
      <button class="tb-btn" id="tb-tidy" title="一键整理画布">${Z.icon('tidy', 18)}</button>
      <span class="tb-sep"></span>
      <button class="tb-btn" id="tb-undo" title="撤销（Ctrl+Z）">${Z.icon('undo', 18)}</button>
      <button class="tb-btn" id="tb-redo" title="重做（Ctrl+Shift+Z）">${Z.icon('redo', 18)}</button>
      <span class="tb-sep"></span>
      <button class="tb-btn" id="tb-snap" title="画布快照">${Z.icon('camera', 18)}</button>
      <button class="tb-btn" id="tb-settings" title="设置（Ctrl+,）">${Z.icon('settings', 18)}</button>`;
    R.innerHTML = `
      <button class="tb-btn" id="tb-hidden" title="隐藏文件：已隐藏（Ctrl+.）">${Z.icon('eyeOff', 17)}</button>
      <span class="tb-sep"></span>
      <button class="tb-btn" id="tb-select" title="框选模式：在空白处拖动框选多张卡片">${Z.icon('select', 17)}</button>
      <span class="tb-sep"></span>
      <button class="tb-btn" id="tb-zoom-out" title="缩小（Ctrl+-）">${Z.icon('minus', 17)}</button>
      <span class="tb-zoom" id="zoom-label">100%</span>
      <button class="tb-btn" id="tb-zoom-in" title="放大（Ctrl+=）">${Z.icon('plus', 17)}</button>
      <button class="tb-btn" id="tb-fit" title="适配全部卡片（Ctrl+0）">${Z.icon('fit', 17)}</button>`;
    // v2.5+ 打开入口合并为一个「打开」按钮菜单：打开文件夹… / 打开指定路径…
    document.getElementById('tb-open').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      Z.menu.show(r.left, r.bottom + 4, [
        { label: '打开文件夹…', icon: 'folderOpen', hint: 'Ctrl+O', action: () => Z.openFolderDialog() },
        { label: '打开指定路径…', icon: 'path', action: () => Z.openPathDialog() },
      ]);
    });
    document.getElementById('tb-newcol').addEventListener('click', () => Z.createCollection());
    document.getElementById('tb-hidden').addEventListener('click', () => Z.toggleHiddenFiles());
    document.getElementById('tb-search').addEventListener('click', (e) => Z.search.toggle(e.currentTarget));
    document.getElementById('tb-sidebar').addEventListener('click', () => Z.toggleSidebar());
    document.getElementById('tb-layout').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); Z.menu.show(r.left, r.bottom + 4, Z.layoutMenu()); });
    document.getElementById('tb-tidy').addEventListener('click', () => Z.Canvas.tidyCards());
    // v2.6.4：长按（450ms）已弹出「最近操作」菜单时，松开不再触发一次撤销/重做
    document.getElementById('tb-undo').addEventListener('click', (e) => { if (e.currentTarget._suppressClick) return; Z.doUndo(); });
    document.getElementById('tb-redo').addEventListener('click', (e) => { if (e.currentTarget._suppressClick) return; Z.doRedo(); });
    document.getElementById('tb-snap').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); Z.menu.show(r.left, r.bottom + 4, Z.snapshotMenu()); });
    document.getElementById('tb-settings').addEventListener('click', () => Z.openSettings());
    document.getElementById('tb-select').addEventListener('click', () => Z.toggleSelectionMode());
    document.getElementById('tb-zoom-out').addEventListener('click', () => Z.Canvas.zoomBy(1 / 1.15));
    document.getElementById('tb-zoom-in').addEventListener('click', () => Z.Canvas.zoomBy(1.15));
    document.getElementById('tb-fit').addEventListener('click', () => Z.Canvas.fitCanvas());
  }

  /* ============================================================ 快捷键命令 ============================================================ */
  Z.focusNode = () => {
    if (st.selectedCards.size === 1) return Z.node([...st.selectedCards][0]);
    if (st.focusNodeId && Z.node(st.focusNodeId)) return Z.node(st.focusNodeId);
    return ws().nodes.find((n) => !n.minimized) || ws().nodes[0] || null;
  };
  Z.getCommands = () => {
    const w = ws();
    const cmds = [
      { title: '打开文件夹…', cat: '文件', key: 'Ctrl+O', keywords: 'open folder', run: () => Z.openFolderDialog() },
      { title: '添加收藏…', cat: '文件', keywords: 'favorite', run: () => Z.addFavorite() },
      { title: '重命名工作区…', cat: '文件', key: 'Ctrl+Shift+R', keywords: 'workspace rename', run: () => Z.renameWorkspace() },
      { title: '新建工作区…', cat: '文件', keywords: 'workspace new', run: () => Z.createWorkspace() },
      { title: '清空画布（不删除文件）', cat: '文件', keywords: 'clear canvas', run: async () => { if (await Z.confirm({ title: '清空画布', message: '将关闭画布上的全部卡片（不会删除磁盘文件），清空后可撤销。', okText: '清空', danger: true })) { await Z.closeAllCards(); } } },
      { title: '操作记录…', cat: '文件', key: 'Ctrl+Shift+L', keywords: 'log history', run: () => Z.openLogWindow() },
      { title: '撤销：' + (Z.undoLabel() || '（无可撤销）'), cat: '编辑', key: 'Ctrl+Z', keywords: 'undo', run: () => Z.doUndo() },
      { title: '重做：' + (Z.redoLabel() || '（无可重做）'), cat: '编辑', key: 'Ctrl+Shift+Z', keywords: 'redo', run: () => Z.doRedo() },
      { title: '全选卡片', cat: '编辑', key: 'Ctrl+A', keywords: 'select all', run: () => Z.Canvas.setSelectedCards(new Set(w.nodes.filter((n) => !n.minimized).map((n) => n.id))) },
      { title: '框选模式', cat: '编辑', keywords: 'rubber select', run: () => Z.toggleSelectionMode() },
      { title: '批量重命名所选…', cat: '编辑', keywords: 'batch rename', run: () => { const n = Z.focusNode(); if (n) Z.openBatchRename(Z.selectedEntries(n)); } },
      { title: '一键整理画布', cat: '编辑', keywords: 'tidy arrange', run: () => Z.Canvas.tidyCards() },
      { title: '关闭所选卡片', cat: '编辑', keywords: 'close cards', run: () => Z.closeCards([...st.selectedCards]) },
      { title: '最小化所选卡片', cat: '编辑', keywords: 'minimize', run: () => [...st.selectedCards].forEach((id) => Z.Canvas.minimize(id)) },
      ...LAYOUTS.map(([k, label, key]) => ({ title: '排布：' + label, cat: '显示', key, keywords: 'layout ' + k, run: () => Z.setLayout(k) })),
      { title: '放大', cat: '显示', key: 'Ctrl+=', keywords: 'zoom in', run: () => Z.Canvas.zoomBy(1.15) },
      { title: '缩小', cat: '显示', key: 'Ctrl+-', keywords: 'zoom out', run: () => Z.Canvas.zoomBy(1 / 1.15) },
      { title: '适配全部卡片', cat: '显示', key: 'Ctrl+0', keywords: 'fit zoom', run: () => Z.Canvas.fitCanvas() },
      { title: '显示 / 隐藏侧栏', cat: '显示', key: 'Ctrl+\\', keywords: 'sidebar', run: () => Z.toggleSidebar() },
      { title: '切换自动调整卡片高度', cat: '显示', keywords: 'auto height', run: () => { st.collection.autoCardHeight = !st.collection.autoCardHeight; Z.Canvas.relayout(); Z.save(); Z.toast('自动调整卡片高度：' + (st.collection.autoCardHeight ? '开启' : '关闭')); } },
      { title: '保存当前快照…', cat: '快照', keywords: 'snapshot save', run: () => Z.saveSnapshot() },
      ...st.collection.snapshots.map((s) => ({ title: `恢复快照“${s.name}”`, cat: '快照', keywords: 'snapshot restore ' + s.name, run: () => Z.restoreSnapshot(s.id) })),
      { title: '设置…', cat: '应用', key: 'Ctrl+,', keywords: 'settings preferences', run: () => Z.openSettings() },
      { title: '搜索文件…', cat: '文件', key: 'Ctrl+Shift+F', keywords: 'search find', run: () => Z.search.openPanel(document.getElementById('tb-search')) },
      { title: '刷新全部卡片', cat: '显示', key: 'F5', keywords: 'refresh reload', run: () => Z.reloadAll() },
      { title: '快捷键一览', cat: '帮助', key: 'F1', keywords: 'shortcuts keys', run: () => Z.openShortcuts() },
      { title: '关于枝格', cat: '帮助', keywords: 'about', run: () => Z.openAbout() },
    ];
    return cmds;
  };

  function isTyping(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }
  function onKeyDown(e) {
    const ctrl = e.ctrlKey || e.metaKey, key = e.key, lower = key.toLowerCase();
    // 快速查看的按键
    if (Z.quicklook.open) {
      if (key === 'Escape' || (key === ' ' && !isTyping(e))) { e.preventDefault(); Z.quicklook.close(); return; }
      if (key === 'ArrowRight') { e.preventDefault(); Z.quicklook.step(1); return; }
      if (key === 'ArrowLeft') { e.preventDefault(); Z.quicklook.step(-1); return; }
      return;
    }
    if (key === 'Escape') {
      if (Z.menu.stack.length) { Z.menu.close(); return; }
      if (Z._modalStack && Z._modalStack.length) return; // 模态框自己处理
      if (st.maximized) { Z.Canvas.restoreMaximized(true); return; }
      if (Z.search.open) { Z.search.close(); return; }
      if (st.selectedCards.size) { Z.Canvas.setSelectedCards(new Set()); return; }
      return;
    }
    if (st.maximized && key !== 'F1' && !(ctrl && lower === ',')) { if (key === ' ' && !isTyping(e)) e.preventDefault(); }
    if (isTyping(e)) {
      if (key === 'Escape') e.target.blur();
      return;
    }
    if (Z._modalStack && Z._modalStack.length && !(key === 'F1')) return;
    if (ctrl && e.shiftKey && lower === 'p') { e.preventDefault(); Z.openPalette(); return; }
    if (ctrl && e.shiftKey && lower === 'f') { e.preventDefault(); Z.search.openPanel(document.getElementById('tb-search')); return; }
    if (ctrl && e.shiftKey && lower === 'r') { e.preventDefault(); Z.renameWorkspace(); return; }
    if (ctrl && e.shiftKey && lower === 'l') { e.preventDefault(); Z.openLogWindow(); return; }
    if (ctrl && e.shiftKey && lower === 'n') { e.preventDefault(); const n = Z.focusNode(); if (n && !n.isSearchCard) Z.ops.newFolder(n.path); return; }
    if (ctrl && e.shiftKey && lower === 'z') { e.preventDefault(); Z.doRedo(); return; }
    if (ctrl && lower === 'y') { e.preventDefault(); Z.doRedo(); return; }
    if (ctrl && lower === 'z') { e.preventDefault(); Z.doUndo(); return; }
    if (ctrl && lower === 'o') { e.preventDefault(); Z.openFolderDialog(); return; }
    if (ctrl && key === ',') { e.preventDefault(); Z.openSettings(); return; }
    if (ctrl && key === '\\') { e.preventDefault(); Z.toggleSidebar(); return; }
    if (ctrl && ['1', '2', '3', '4'].includes(key)) { e.preventDefault(); Z.setLayout(LAYOUTS[Number(key) - 1][0]); return; }
    if (ctrl && (key === '=' || key === '+')) { e.preventDefault(); Z.Canvas.zoomBy(1.15); return; }
    if (ctrl && key === '-') { e.preventDefault(); Z.Canvas.zoomBy(1 / 1.15); return; }
    if (ctrl && key === '0') { e.preventDefault(); Z.Canvas.fitCanvas(); return; }
    if (ctrl && lower === 'a') { e.preventDefault(); Z.Canvas.setSelectedCards(new Set(ws().nodes.filter((n) => !n.minimized).map((n) => n.id))); return; }
    const fn = Z.focusNode();
    if (ctrl && lower === 'c') { if (fn) { const ents = Z.selectedEntries(fn); if (ents.length) { e.preventDefault(); Z.setClip(ents.map((x) => x.path), false); } } return; }
    if (ctrl && lower === 'x') { if (fn) { const ents = Z.selectedEntries(fn); if (ents.length) { e.preventDefault(); Z.setClip(ents.map((x) => x.path), true); } } return; }
    if (ctrl && lower === 'v') { if (fn && !fn.isSearchCard) { e.preventDefault(); Z.pasteInto(fn.path); } return; }
    if (key === 'F2') { e.preventDefault(); if (fn) { const sel = Z.selectedEntries(fn); if (sel.length === 1) Z.renameEntry(sel[0]); else Z.toast('请选择一个项目再重命名'); } return; }
    if (key === 'Delete') { e.preventDefault(); if (fn) { const ents = Z.selectedEntries(fn).filter((x) => !x.isSearch); if (ents.length) Z.trashEntries(ents); } return; }
    if (key === 'F5') { e.preventDefault(); Z.reloadAll().then(() => Z.toast('已刷新', 'ok', 1200)); return; }
    if (key === 'F1') { e.preventDefault(); Z.openShortcuts(); return; }
    if (key === ' ' ) { if (fn) { const ents = Z.selectedEntries(fn); if (ents.length) { e.preventDefault(); Z.quicklook.show(ents, 0); } } return; }
    if (key === 'Enter' && e.altKey) { e.preventDefault(); if (fn) { const s = Z.selectedEntries(fn); if (s.length) Z.openProperties(s[0].path); } return; }
    if (key === 'Enter') { if (fn) { const ents = Z.selectedEntries(fn); if (ents.length === 1) { e.preventDefault(); Z.activateEntry(fn, ents[0]); } } return; }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (!fn || fn.isSearchCard) return;
      const list = Z.Card.displayEntries(fn); if (!list.length) return;
      e.preventDefault();
      const d = Z.getData(fn.id); let idx = list.findIndex((x) => x.path === d.anchor); if (idx < 0) idx = d.selected.size ? list.findIndex((x) => d.selected.has(x.path)) : -1;
      idx = Z.clamp(idx + (key === 'ArrowDown' ? 1 : -1), 0, list.length - 1);
      d.selected.clear(); d.selected.add(list[idx].path); d.anchor = list[idx].path;
      Z.Card.refreshRowStates(fn.id);
      const row = Z.Card.els.get(fn.id)?.querySelector(`.row[data-path="${list[idx].path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`); if (row) row.scrollIntoView({ block: 'nearest' });
      return;
    }
  }

  /* ============================================================ 设置窗口 ============================================================ */
  Z.openSettings = (initialTab) => {
    const wrap = document.createElement('div');
    wrap.className = 'settings-wrap';
    const tabs = [['general', '通用', 'settings'], ['appearance', '外观', 'sun'], ['sidebar', '侧栏', 'sidebar'], ['newfile', '新建文件', 'filePlus'], ['canvas', '画布与快照', 'camera']];
    wrap.innerHTML = `<div class="settings-tabs">${tabs.map(([k, l, ic]) => `<button class="st-tab ${k === (initialTab || 'general') ? 'on' : ''}" data-tab="${k}">${Z.icon(ic, 16)}<span>${l}</span></button>`).join('')}</div><div class="settings-pane"></div>`;
    const pane = wrap.querySelector('.settings-pane');
    let current = initialTab || 'general';
    const m = Z.modal({ title: '设置', body: wrap, cls: 'settings-modal', icon: 'settings', onClose: () => { Z.saveNow(); Z.applyTheme(ws()); Z.Canvas.relayout(); } });

    const switchRow = (label, desc, get, set) => `<div class="set-row"><div class="set-label">${label}${desc ? `<small>${desc}</small>` : ''}</div><div class="set-ctl"><button class="switch ${get() ? 'on' : ''}" data-sw="${set._id = Z.uid()}"></button></div></div>`;
    const applyStyle = () => { Z.applyTheme(ws()); Z.Canvas.relayout(); Z.Card.refreshOpenedStates(); Z.save(); };

    const render = () => {
      const w = ws(), col = st.collection;
      if (current === 'general') {
        pane.innerHTML = `
          <div class="set-group"><h4>文件与操作</h4>
            <div class="set-row"><div class="set-label">记录文件操作<small>开启后，移动、复制、新建文件夹、重命名、移到回收站、压缩与解压缩都会记录到操作记录（Ctrl+Shift+L）。</small></div><div class="set-ctl"><button class="switch ${col.logFileOperations ? 'on' : ''}" id="st-log"></button></div></div>
            <div class="set-row"><div class="set-label">自动调整卡片高度<small>卡片高度随内容自适应，同列多卡平均分配一屏高度；手动拖动卡片右下角后该卡片改为自定义高度。</small></div><div class="set-ctl"><button class="switch ${col.autoCardHeight ? 'on' : ''}" id="st-autoheight"></button></div></div>
            <div class="set-row"><div class="set-label">显示复选框以便多选<small>选中文件或文件夹时在行首显示复选框，复选后移开焦点仍保留选中状态。</small></div><div class="set-ctl"><button class="switch ${col.checkboxSelection !== false ? 'on' : ''}" id="st-checkbox"></button></div></div>
            <div class="hint" id="st-checkbox-hint" style="margin:-4px 0 8px">选中文件或文件夹时在行首显示复选框，复选后移开焦点仍保留选中状态；支持方向键移动聚焦行、Ctrl / Shift 点击勾选，并与底部状态栏的多选统计联动。</div>
            <div class="set-row"><div class="set-label">显示隐藏文件<small>名称以 . 或 $ 开头的项目在卡片中淡化显示；关闭后不显示。</small></div><div class="set-ctl"><button class="switch ${w.showHidden ? 'on' : ''}" id="st-hidden"></button></div></div>
          </div>
          <div class="set-group"><h4>新建卡片默认排序</h4>
            <div class="set-row"><div class="set-label">排序字段</div><div class="set-ctl"><div class="seg" id="st-sort">${[['name', '名称'], ['size', '大小'], ['date', '修改日期']].map(([k, l]) => `<button data-v="${k}" class="${w.sortField === k ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
            <div class="set-row"><div class="set-label">排序方向</div><div class="set-ctl"><div class="seg" id="st-sortdir"><button data-v="asc" class="${w.sortAscending ? 'on' : ''}">升序</button><button data-v="desc" class="${!w.sortAscending ? 'on' : ''}">降序</button></div></div></div>
            <div class="set-row"><div class="set-label">应用到当前全部卡片<small>把上面的排序方式同步到画布上已经打开的每张卡片。</small></div><div class="set-ctl"><button class="btn small" id="st-apply-sort">立即应用</button></div></div>
          </div>
          <div class="set-group"><h4>应用</h4>
            <div class="set-row"><div class="set-label">应用数据目录<small>${Z.esc(st.info.appData)}</small></div><div class="set-ctl"><button class="btn small" id="st-open-data">打开目录</button></div></div>
            <div class="set-row"><div class="set-label">版本</div><div class="set-ctl"><span class="hint">枝格 Windows 版 v${st.info.version} · Electron ${st.info.electron}</span></div></div>
          </div>`;
        pane.querySelector('#st-log').onclick = (e) => { col.logFileOperations = !col.logFileOperations; e.currentTarget.classList.toggle('on', col.logFileOperations); Z.save(); };
        pane.querySelector('#st-autoheight').onclick = (e) => { col.autoCardHeight = !col.autoCardHeight; e.currentTarget.classList.toggle('on', col.autoCardHeight); Z.Canvas.relayout(); Z.save(); Z.refreshToolbar(); };
        pane.querySelector('#st-checkbox').onclick = (e) => { col.checkboxSelection = col.checkboxSelection === false; e.currentTarget.classList.toggle('on', col.checkboxSelection); Z.rerenderAllRows && Z.rerenderAllRows(); Z.Canvas.relayout(); Z.save(); };
        pane.querySelector('#st-hidden').onclick = (e) => { w.showHidden = !w.showHidden; e.currentTarget.classList.toggle('on', w.showHidden); for (const n of w.nodes) { const d = Z.getData(n.id); d.includeHidden = !!w.showHidden; Z.Card.renderRows(n); } Z.Canvas.relayout(); Z.save(); };
        pane.querySelectorAll('#st-sort button').forEach((b) => b.onclick = () => { w.sortField = b.dataset.v; pane.querySelectorAll('#st-sort button').forEach((x) => x.classList.toggle('on', x === b)); Z.save(); });
        pane.querySelectorAll('#st-sortdir button').forEach((b) => b.onclick = () => { w.sortAscending = b.dataset.v === 'asc'; pane.querySelectorAll('#st-sortdir button').forEach((x) => x.classList.toggle('on', x === b)); Z.save(); });
        pane.querySelector('#st-apply-sort').onclick = () => { for (const n of w.nodes) { if (n.isSearchCard) continue; const d = Z.getData(n.id); d.sortField = w.sortField; d.sortAscending = w.sortAscending; Z.Card.render(n); } Z.Canvas.relayout(); Z.save(); Z.toast('已应用排序', 'ok'); };
        pane.querySelector('#st-open-data').onclick = () => api.open(st.info.appData);
      } else if (current === 'appearance') {
        const palPrev = (key) => { const t = TINT_HEX(key); return `background:${t}`; };
        pane.innerHTML = `
          <div class="set-group"><h4>主题与风格</h4>
            <div class="set-row"><div class="set-label">明暗主题</div><div class="set-ctl"><div class="seg" id="st-theme">${Z.THEMES.map((t) => `<button data-v="${t.key}" class="${w.theme === t.key ? 'on' : ''}">${t.label}</button>`).join('')}</div></div></div>
            <div class="set-row"><div class="set-label">卡片样式<small>经典 / 悬浮 / 嵌合 / 清爽</small></div><div class="set-ctl"><div class="seg" id="st-appr">${Z.APPEARANCES.map((t) => `<button data-v="${t.key}" class="${w.appearance === t.key ? 'on' : ''}">${t.label}</button>`).join('')}</div></div></div>
          </div>
          <div class="set-group"><h4>卡片配色</h4>
            <div class="pal-grid" id="st-pal">${Z.PALETTES.map((p) => `<button class="pal-card ${w.cardPalette === p.key ? 'on' : ''}" data-v="${p.key}"><span class="pal-preview" style="${palPrev(p.key)}"></span><span>${p.label}</span></button>`).join('')}</div>
            <div class="set-row" style="margin-top:8px"><div class="set-label">子分支继承父级配色<small>开启后，展开的子文件夹沿用父卡片的分支色；关闭时按 16 色板顺延取色。</small></div><div class="set-ctl"><button class="switch ${w.tintSubfolders ? 'on' : ''}" id="st-inherit"></button></div></div>
            <div class="set-row"><div class="set-label">分支起始色</div><div class="set-ctl"><div class="swatch-row" id="st-branch">${Z.PALETTE.map(([n, c], i) => `<button class="branch-sw ${(w.branchStart || 0) === i ? 'on' : ''}" data-v="${i}" title="${n}" style="background:${c}"></button>`).join('')}</div></div></div>
          </div>
          <div class="set-group"><h4>字号</h4>
            <div class="set-row"><div class="set-label">界面字号<small>默认 11 pt，可选 9–16 pt；影响卡片标题、行文字与侧栏文字。</small></div><div class="set-ctl"><input type="range" id="st-fs" min="9" max="16" step="0.5" value="${col.fontSize}"><input class="num" id="st-fs-num" type="number" min="8" max="20" step="0.5" value="${col.fontSize}"></div></div>
          </div>
          <div class="set-group"><h4>画布</h4>
            <div class="set-row"><div class="set-label">画布背景色</div><div class="set-ctl"><div class="chip-row" id="st-bg">${Z.CANVAS_BACKGROUNDS.map((b) => `<button class="chip ${w.canvasBackground === b.key ? 'on' : ''}" data-v="${b.key}">${b.color ? `<span style="width:10px;height:10px;border-radius:50%;background:${b.color};border:1px solid var(--line)"></span>` : ''}${b.label}</button>`).join('')}<input type="color" id="st-bg-custom" title="自定义背景色" value="${w.customCanvasColor || '#f4f1ea'}" style="width:32px;height:28px;border:1px solid var(--line);border-radius:7px;background:none;padding:1px"></div></div></div>
            <div class="set-row"><div class="set-label">背景底纹</div><div class="set-ctl"><div class="seg" id="st-pattern">${Z.PATTERNS.map((p) => `<button data-v="${p.key}" class="${w.pattern === p.key ? 'on' : ''}">${p.label}</button>`).join('')}</div></div></div>
            <div class="set-row"><div class="set-label">显示小地图</div><div class="set-ctl"><button class="switch ${w.showMinimap !== false ? 'on' : ''}" id="st-minimap"></button></div></div>
            <div class="set-row"><div class="set-label">恢复默认外观</div><div class="set-ctl"><button class="btn small" id="st-reset-appr">恢复默认</button></div></div>
          </div>`;
        const segBind = (id, fn) => pane.querySelectorAll(`#${id} button`).forEach((b) => b.onclick = () => { pane.querySelectorAll(`#${id} button`).forEach((x) => x.classList.toggle('on', x === b)); fn(b.dataset.v); });
        segBind('st-theme', (v) => { w.theme = v; applyStyle(); });
        segBind('st-appr', (v) => { w.appearance = v; applyStyle(); });
        pane.querySelectorAll('#st-pal .pal-card').forEach((b) => b.onclick = () => { w.cardPalette = b.dataset.v; pane.querySelectorAll('#st-pal .pal-card').forEach((x) => x.classList.toggle('on', x === b)); applyStyle(); });
        pane.querySelector('#st-inherit').onclick = (e) => { w.tintSubfolders = !w.tintSubfolders; e.currentTarget.classList.toggle('on', w.tintSubfolders); Z.save(); };
        pane.querySelectorAll('#st-branch button').forEach((b) => b.onclick = () => { w.branchStart = Number(b.dataset.v); pane.querySelectorAll('#st-branch button').forEach((x) => x.classList.toggle('on', x === b)); for (const n of w.nodes) if (!n.parentID && !n.isSearchCard) n.colorIndex = w.branchStart; applyStyle(); });
        const setFs = (v) => { col.fontSize = Z.clamp(Number(v) || 11, 8, 20); st.collection.fontSize = col.fontSize; pane.querySelector('#st-fs').value = col.fontSize; pane.querySelector('#st-fs-num').value = col.fontSize; Z.applyTheme(ws()); Z.Canvas.relayout(); Z.save(); };
        pane.querySelector('#st-fs').oninput = (e) => setFs(e.target.value);
        pane.querySelector('#st-fs-num').onchange = (e) => setFs(e.target.value);
        pane.querySelectorAll('#st-bg .chip').forEach((b) => b.onclick = () => { w.canvasBackground = b.dataset.v; if (b.dataset.v === 'custom' && !w.customCanvasColor) w.customCanvasColor = pane.querySelector('#st-bg-custom').value; pane.querySelectorAll('#st-bg .chip').forEach((x) => x.classList.toggle('on', x === b)); applyStyle(); });
        pane.querySelector('#st-bg-custom').oninput = (e) => { w.customCanvasColor = e.target.value; w.canvasBackground = 'custom'; pane.querySelectorAll('#st-bg .chip').forEach((x) => x.classList.toggle('on', x.dataset.v === 'custom')); applyStyle(); };
        segBind('st-pattern', (v) => { w.pattern = v; applyStyle(); });
        pane.querySelector('#st-minimap').onclick = (e) => { w.showMinimap = w.showMinimap === false; e.currentTarget.classList.toggle('on', w.showMinimap); document.body.classList.toggle('no-minimap', !w.showMinimap || !w.nodes.length); Z.save(); };
        pane.querySelector('#st-reset-appr').onclick = () => { Object.assign(w, { theme: 'system', appearance: 'classic', cardPalette: 'paper', tintSubfolders: false, branchStart: 0, pattern: 'dots', canvasBackground: 'theme', customCanvasColor: '', showMinimap: true }); st.collection.fontSize = 11; applyStyle(); render(); };
      } else if (current === 'sidebar') {
        const rows = [['workspaces', '工作区'], ['folderViews', '文件夹视图（当前画布上已打开的文件夹）'], ['collections', '选集（有选集时显示，无选集自动收起）'], ['cardNotes', '标签（卡片便签抽屉入口）'], ['favorites', '收藏'], ['favHome', '　└ 主目录'], ['favDesktop', '　└ 桌面'], ['favDocuments', '　└ 文档'], ['favDownloads', '　└ 下载'], ['favPictures', '　└ 图片'], ['favMusic', '　└ 音乐'], ['favMovies', '　└ 视频'], ['customFavorites', '　└ 自定义收藏'], ['locations', '位置'], ['locDrives', '　└ 磁盘'], ['locTrash', '　└ 回收站'], ['recents', '最近打开']];
        pane.innerHTML = `<div class="set-group"><h4>侧栏显示项目</h4>
            <div class="set-row"><div class="set-label">显示侧栏<small>快捷键 Ctrl+\\</small></div><div class="set-ctl"><button class="switch ${col.sidebarVisible ? 'on' : ''}" id="st-sb-visible"></button></div></div>
            <div class="sw-grid">${rows.map(([k, l]) => `<div class="set-row"><div class="set-label">${l}</div><div class="set-ctl"><button class="switch ${Z.flag(k) ? 'on' : ''}" data-flag="${k}"></button></div></div>`).join('')}</div>
          </div>
          <div class="set-group"><h4>自定义收藏</h4>
            <div class="set-row"><div class="set-label">已收藏的位置</div><div class="set-ctl"><button class="btn small" id="st-add-fav">添加收藏…</button></div></div>
            <div id="st-fav-list">${(w.favorites || []).length ? (w.favorites || []).map((p) => `<div class="set-row"><div class="set-label" style="word-break:break-all">${Z.esc(p)}</div><div class="set-ctl"><button class="btn small danger" data-unfav="${Z.esc(p)}">移除</button></div></div>`).join('') : '<div class="hint">还没有自定义收藏。</div>'}</div>
          </div>`;
        pane.querySelector('#st-sb-visible').onclick = (e) => { col.sidebarVisible = !col.sidebarVisible; e.currentTarget.classList.toggle('on', col.sidebarVisible); Z.refreshSidebar(); Z.refreshToolbar(); Z.save(); };
        pane.querySelectorAll('[data-flag]').forEach((b) => b.onclick = () => { const k = b.dataset.flag; Z.setFlag(k, !Z.flag(k)); b.classList.toggle('on', Z.flag(k)); });
        pane.querySelector('#st-add-fav').onclick = async () => { await Z.addFavorite(); render(); };
        pane.querySelectorAll('[data-unfav]').forEach((b) => b.onclick = () => { ws().favorites = ws().favorites.filter((x) => x !== b.dataset.unfav); Z.save(); Z.refreshSidebar(); render(); });
      } else if (current === 'newfile') {
        Z.renderNewFileSettings(pane, render);
      } else {
        const snaps = col.snapshots || [];
        pane.innerHTML = `
          <div class="set-group"><h4>排布</h4>
            <div class="set-row"><div class="set-label">当前排布方式<small>向右 / 向下 / 星形 / 手动；快捷键 Ctrl+1 ~ Ctrl+4</small></div><div class="set-ctl"><div class="seg" id="st-layout">${LAYOUTS.map(([k, l]) => `<button data-v="${k}" class="${w.layoutMode === k ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
            <div class="set-row"><div class="set-label">视图缩放与位置</div><div class="set-ctl"><button class="btn small" id="st-fit">适配全部</button><button class="btn small" id="st-reset-view">重置为 100%</button></div></div>
            <div class="set-row"><div class="set-label">最小化及还原应用到子卡片<small>开启后，点击卡片的最小化按钮时，该卡片及其分枝上的所有子卡片一并收为图标；点击最小化图标时一并还原为正常卡片。关闭时仅作用于当前卡片。</small></div><div class="set-ctl"><button class="switch ${col.minimizeIncludesSubcards ? 'on' : ''}" id="st-min-sub"></button></div></div>
            <div class="set-row"><div class="set-label">清空画布<small>关闭画布上的全部卡片，不删除磁盘文件；清空后可撤销。</small></div><div class="set-ctl"><button class="btn small danger" id="st-clear">清空画布</button></div></div>
          </div>
          <div class="set-group"><h4>卡片最大化</h4>
            <div class="set-row"><div class="set-label">最大化时托出为独立窗口<small>开启后，点击目录卡片的最大化按钮时，卡片会托出为类似 Finder 的独立窗口（含快捷按钮栏、底部状态栏与预览面板）。关闭时仍使用画布内最大化，仅在画布上放大当前卡片。搜索卡与压缩包卡始终在画布内最大化。</small></div><div class="set-ctl"><button class="switch ${col.standaloneMaximizeEnabled !== false ? 'on' : ''}" id="st-standalone-max"></button></div></div>
          </div>
          <div class="set-group"><h4>画布快照</h4>
            <div class="hint" style="margin-bottom:6px">快照记录某一时刻打开的卡片、坐标、尺寸、缩放、平移与排布方式；恢复快照只换画布，不动磁盘文件。</div>
            <div style="margin-bottom:8px"><button class="btn small primary" id="st-save-snap">${Z.icon('camera', 13)} 保存当前快照…</button></div>
            <div id="st-snap-list">${snaps.length ? snaps.map((s) => `<div class="snap-row"><span class="snap-name">${Z.esc(s.name)}</span><span class="snap-meta">${s.nodes.length} 张卡片 · ${Z.fmtDate(s.createdAt)}</span><button class="btn small" data-restore="${s.id}">恢复</button><button class="btn small danger" data-del="${s.id}">删除</button></div>`).join('') : '<div class="hint">还没有快照。整理好画布后，点上方按钮保存一张。</div>'}</div>
          </div>`;
        pane.querySelectorAll('#st-layout button').forEach((b) => b.onclick = () => { pane.querySelectorAll('#st-layout button').forEach((x) => x.classList.toggle('on', x === b)); Z.setLayout(b.dataset.v); });
        pane.querySelector('#st-fit').onclick = () => Z.Canvas.fitCanvas();
        pane.querySelector('#st-reset-view').onclick = () => { Object.assign(w, { zoom: 1, panX: 0, panY: 0 }); Z.Canvas.applyView(); Z.save(); };
        pane.querySelector('#st-min-sub').onclick = (e) => { col.minimizeIncludesSubcards = !col.minimizeIncludesSubcards; e.currentTarget.classList.toggle('on', col.minimizeIncludesSubcards); Z.save(); };
        pane.querySelector('#st-standalone-max').onclick = (e) => { const on = !(col.standaloneMaximizeEnabled !== false); e.currentTarget.classList.toggle('on', on); if (Z.v270) Z.v270.setStandaloneMaximizeEnabled(on); else { col.standaloneMaximizeEnabled = on; Z.save(); } };
        pane.querySelector('#st-clear').onclick = async () => { if (await Z.confirm({ title: '清空画布', message: '将关闭画布上的全部卡片（不会删除磁盘文件），清空后可撤销。', okText: '清空', danger: true })) { await Z.closeAllCards(); render(); } };
        pane.querySelector('#st-save-snap').onclick = async () => { await Z.saveSnapshot(); render(); };
        pane.querySelectorAll('[data-restore]').forEach((b) => b.onclick = async () => { await Z.restoreSnapshot(b.dataset.restore); render(); });
        pane.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { await Z.deleteSnapshot(b.dataset.del); render(); });
      }
    };
    const TINT_HEX = (key) => {
      const dark = document.body.dataset.theme === 'dark';
      const m = { paper: dark ? '#22242a' : '#ffffff', xuanPaper: dark ? '#2b2622' : '#fbf6ea', mist: dark ? '#31506f' : '#d5e3f1', celadon: dark ? '#2f5846' : '#d9e9e0', mauve: dark ? '#5b3e57' : '#efdbe9', sandstone: dark ? '#634b35' : '#f5e3c9', slate: dark ? '#3d434b' : '#e2e5e9', ink: dark ? '#1a2b2b' : '#262b30' };
      return m[key] + ';border-color:transparent';
    };
    wrap.querySelectorAll('.st-tab').forEach((b) => b.onclick = () => { current = b.dataset.tab; wrap.querySelectorAll('.st-tab').forEach((x) => x.classList.toggle('on', x === b)); pane.scrollTop = 0; render(); });
    render();
  };

  /* ============================================================ 启动 ============================================================ */
  async function boot() {
    const info = (st.info = (await api.info()) || {});
    let col = await api.loadStore();
    if (!col || !Array.isArray(col.workspaces) || !col.workspaces.length) col = Z.newCollection();
    // 兼容与默认值
    col.fontSize = col.fontSize || 11; col.sidebarVisible = col.sidebarVisible !== false; col.autoCardHeight = col.autoCardHeight !== false; col.snapshots = col.snapshots || []; col.showHiddenFiles = !!col.showHiddenFiles; col.newFileNameRule = col.newFileNameRule || '$name'; col.sidebarItems = col.sidebarItems || { flags: {} };
    // v2.6.3 迁移：状态栏与行首复选框默认开启；旧便签缺 updatedAt 视为很久以前（排序垫底）
    col.statusBarVisible = col.statusBarVisible !== false; col.checkboxSelection = col.checkboxSelection !== false;
    col.cardNotes = col.cardNotes || {};
    for (const k of Object.keys(col.cardNotes)) { const nt = col.cardNotes[k]; if (nt && typeof nt === 'object' && typeof nt.updatedAt !== 'number') nt.updatedAt = 0; }
    if (col.sidebarItems && col.sidebarItems.flags && col.sidebarItems.flags.cardNotes === undefined) col.sidebarItems.flags.cardNotes = true;
    // v2.6.4 迁移：最小化联动子卡片默认关闭（保持旧行为，可在设置中开启）
    col.minimizeIncludesSubcards = !!col.minimizeIncludesSubcards;
    // v2.7.0 迁移：卡片最大化默认托出为独立窗口（关闭则回到画布内最大化）
    col.standaloneMaximizeEnabled = col.standaloneMaximizeEnabled !== false;
    // v2.1–v2.6 迁移：旧版 xuanPaper 曾改为默认色（原版 Model.swift decode 迁移），默认回到 paper；补齐新字段
    col.workspaces.forEach((w) => {
      w.nodes = w.nodes || []; w.cardNotes = w.cardNotes || {}; w.favorites = w.favorites || []; w.recents = w.recents || []; w.zoom = w.zoom || 1; w.layoutMode = w.layoutMode || 'treeRight'; w.theme = w.theme || 'system'; w.appearance = w.appearance || 'classic';
      w.cardPalette = w.cardPalette || 'paper'; w.pattern = w.pattern || 'dots'; w.canvasBackground = w.canvasBackground || 'theme'; w.sortField = w.sortField || 'date';
      w.fileMarks = w.fileMarks || {}; w.stagingItems = w.stagingItems || []; w.stagingCollapsed = !!w.stagingCollapsed; w.collections = w.collections || [];
      for (const n of w.nodes) {
        if (n.archivePath === undefined) n.archivePath = null;
        if (n.thumbnailMode === undefined) n.thumbnailMode = false;
        if (n.isCollection === undefined) n.isCollection = false;
        if (n.isCollection) { n.items = n.items || []; n.name = n.name || '选集'; n.path = n.path || ''; }
      }
    });
    st.collection = col; st.activeIndex = Z.clamp(col.activeIndex || 0, 0, col.workspaces.length - 1); col.activeIndex = st.activeIndex;

    Z.ui.overlay = document.getElementById('overlay-root');
    Z.ui.toastWrap = document.getElementById('toast-wrap');
    document.getElementById('app-menu-btn').innerHTML = Z.icon('menu', 18);
    document.getElementById('win-min').innerHTML = Z.icon('winMin', 15);
    document.getElementById('win-max').innerHTML = Z.icon('winMax', 13);
    document.getElementById('win-close').innerHTML = Z.icon('x', 15);
    document.getElementById('empty-art').innerHTML = Z.logoSvg(112);

    buildToolbar(); bindSidebar(); Z.Canvas.init(); Z.quicklook.init(); Z.search.init(); Z.applyTheme(ws());
    Z.Card.els.clear();
    for (const n of ws().nodes) { if (!n.isSearchCard) { const d = Z.getData(n.id); d.sortField = d.sortField || ws().sortField; } Z.Card.create(n); }
    Z.Canvas.relayout();
    Z.updateEmpty();
    await Promise.all(ws().nodes.map((n) => Z.loadNode(n, { quiet: true })));
    Z.Canvas.relayout(); Z.Card.refreshOpenedStates();
    document.body.classList.toggle('no-minimap', ws().showMinimap === false);
    Z.refreshSidebar(); Z.refreshToolbar(); Z.updateEmpty();

    // 标题栏事件
    document.getElementById('ws-title').addEventListener('dblclick', () => Z.renameWorkspace());
    document.getElementById('win-min').addEventListener('click', () => api.winMinimize());
    document.getElementById('win-max').addEventListener('click', () => api.winToggleMax());
    document.getElementById('win-close').addEventListener('click', () => { Z.saveNow(); api.winClose(); });
    api.onWinState(({ maximized }) => { document.getElementById('win-max').innerHTML = Z.icon(maximized ? 'winRestore' : 'winMax', 13); document.getElementById('win-max').title = maximized ? '还原' : '最大化'; });
    document.getElementById('app-menu-btn').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      Z.menu.show(r.left, r.bottom + 4, [
        { label: '关于枝格', icon: 'note', action: () => Z.openAbout() },
        { label: '设置…', icon: 'settings', hint: 'Ctrl+,', action: () => Z.openSettings() },
        { sep: true },
        { label: '打开文件夹…', icon: 'folderOpen', hint: 'Ctrl+O', action: () => Z.openFolderDialog() },
        { label: '打开指定路径…', icon: 'path', action: () => Z.openPathDialog() },
        { sep: true },
        { label: '搜索文件…', icon: 'search', hint: 'Ctrl+Shift+F', action: () => Z.search.openPanel(document.getElementById('tb-search')) },
        { label: '命令面板…', icon: 'command', hint: 'Ctrl+Shift+P', action: () => Z.openPalette() },
        { label: '快捷键一览', icon: 'keyboard', hint: 'F1', action: () => Z.openShortcuts() },
        { sep: true },
        { label: '保存当前快照…', icon: 'camera', action: () => Z.saveSnapshot() },
        { label: '一键整理画布', icon: 'tidy', action: () => Z.Canvas.tidyCards() },
        { sep: true },
        { label: '显示状态栏', icon: 'statusbar', checked: st.collection.statusBarVisible !== false, action: () => Z.StatusBar.setVisible(st.collection.statusBarVisible === false) },
        { label: '卡片便签…', icon: 'note', checked: !!(Z.NotesDrawer && Z.NotesDrawer.open), action: () => Z.toggleNotesDrawer() },
        { sep: true },
        { label: '退出枝格', icon: 'x', action: () => { Z.saveNow(); api.winClose(); } },
      ]);
    });
    document.getElementById('empty-open').addEventListener('click', () => Z.openFolderDialog());
    document.getElementById('empty-home').addEventListener('click', () => Z.openRoot(info.home));
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeunload', () => { Z.saveNow(); });
    api.onOpenFolder((p) => { if (p) Z.openRoot(p); });

    // 命令行 / 截图测试模式
    const hash = decodeURIComponent(location.hash || '');
    if (hash.includes('shot=')) await runShotMode(hash);
    const bootEl = document.getElementById('boot'); if (bootEl) bootEl.remove();
  }

  /* ============================================================ 截图自测模式（--screenshot） ============================================================ */
  async function runShotMode(hash) {
    const m = /shot=([\w-]+)/.exec(hash); const which = m ? m[1] : 'canvas';
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const proj = 'C:\\Users\\ntzyl\\Doubao\\chats\\2026-12-25\\new-chat-3\\zhige-win';
    try {
      if (which === 'canvas') {
        // 用真实目录生成演示画布
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic';
        Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false });
        const dz = await Z.openChild(root, proj + '\\src');
        const dd = await Z.openChild(root, proj + '\\node_modules');
        Z.ws().cardNotes[root.path] = { text: '演示便签：这里记录工作区备注，不写入磁盘。', colorHex: '#e5a43b' };
        Z.Card.renderNote(root); Z.Card.renderHead(root);
        Z.Canvas.relayout(); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([root.id]));
      } else if (which === 'dark') {
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'dark'; w.appearance = 'classic'; Z.applyTheme(w); Z.applyThemeAll && Z.applyThemeAll();
        const root = await Z.openRoot(proj, { focus: false });
        await Z.openChild(root, proj + '\\src'); await Z.openChild(root, proj + '\\assets');
        Z.Canvas.relayout(); Z.Canvas.fitCanvas();
      } else if (which === 'crisp') {
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'crisp'; Z.applyTheme(w); Z.applyThemeAll && Z.applyThemeAll();
        const root = await Z.openRoot(proj, { focus: false }); await Z.openChild(root, proj + '\\src');
        Z.Canvas.relayout(); Z.Canvas.fitCanvas();
      } else if (which === 'settings' || which.startsWith('settings-')) { const tab = which.split('-')[1]; Z.openSettings(['appearance','sidebar','canvas','newfile'].includes(tab) ? tab : 'general'); }
      else if (which === 'palette') { Z.openPalette(); }
      else if (which === 'about') { Z.openAbout(); }
      else if (which === 'shortcuts') { Z.openShortcuts(); }
      else if (which === 'search') { Z.search.openPanel(document.getElementById('tb-search')); document.querySelector('.sp-input').value = 'main'; Z.search.start('main ext:js'); }
      else if (which === 'quicklook') { Z.quicklook.show([{ name: 'README.md', path: proj + '\\README.md', isDir: false, size: 1200, mtime: Date.now() }], 0); }
      else if (which === 'menu') { Z.showCanvasMenu(300, 160); }
      else if (which === 'thumbs') {
        // v2.3 缩略图视图演示：根卡片 + assets 子卡片切到缩略图视图
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false });
        root.thumbnailMode = true; Z.Card.render(root);
        const as = await Z.openChild(root, proj + '\\assets');
        if (as) { as.thumbnailMode = true; Z.Card.render(as); }
        await wait(500); Z.Card.loadThumbs(root); if (as) Z.Card.loadThumbs(as);
        Z.Canvas.relayout(); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([root.id]));
      } else if (which === 'collection') {
        // v2.6 选集卡片 + v2.2 待放置胶囊演示
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false });
        await Z.openChild(root, proj + '\\src');
        const items = ['package.json', 'README.md', 'LICENSE', 'main.js'].map((n) => { const e = (Z.getData(root.id).entries || []).find((x) => x.name === n); return { path: proj + '\\' + n, name: n, isDir: false, size: e ? e.size : 1000, mtime: e ? e.mtime : Date.now() }; });
        const col = await Z.createCollection('演示选集', items); await wait(120);
        if (col) { const d = Z.getData(col.id); d.selected.add(items[2].path); d.anchor = items[2].path; Z.Card.refreshRowStates(col.id); }
        await Z.stagingAdd(['README.md', 'package.json', 'LICENSE'].map((n) => proj + '\\' + n), ['README.md', 'package.json', 'LICENSE'].map((n) => ({ path: proj + '\\' + n, name: n, isDir: false, size: 1200 })));
        document.getElementById('trash-capsule').classList.add('on');   // 演示拖拽时左上角出现的废纸篓胶囊
        Z.Canvas.relayout(); await wait(200); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([col.id]));
      } else if (which === 'newmenu') {
        // 「新建 ▸」子菜单演示
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false }); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([root.id]));
        const e0 = (Z.getData(root.id).entries || []).find((x) => x.name === 'package.json');
        if (e0) { const d = Z.getData(root.id); d.selected.add(e0.path); d.anchor = e0.path; Z.Card.refreshRowStates(root.id); }
        await wait(250);
        Z.showEntryMenu(320, 250, root); await wait(150);
        const sub = [...document.querySelectorAll('.menu-item')].find((x) => /新建/.test(x.textContent));
        if (sub) { sub.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); }
      } else if (which === 'note') {
        // 卡片便签浮窗演示：点标题栏便签按钮即在卡片旁展开，输入即自动保存
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false }); Z.Canvas.relayout(); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([root.id]));
        const hb = Z.Card.els.get(root.id).querySelector('.hb-note');
        Z.openNote(root, hb);
        const ta = document.querySelector('.note-pop .note-input');
        if (ta) { ta.value = '演示便签：本周五前把 src 里的引导线文案再校对一遍；截图放 shots 目录。'; Z.ws().cardNotes[root.path] = { text: ta.value, colorHex: '#e5a43b' }; Z.Card.renderNote(root); Z.Card.renderHead(root); Z.Canvas.relayout(); const c = document.querySelector('.note-pop .note-c[data-c="#e5a43b"]'); c && c.click(); }
      } else if (which === 'searchcard') {
        // 检索结果固定为画布卡片演示
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false });
        Z.search.openPanel(document.getElementById('tb-search'));
        Z.search.panel.querySelector('.sp-input').value = 'canvas ext:js';
        Z.search.panel.querySelector('.sp-pin').click();
        await wait(1200);
        Z.Canvas.fitCanvas();
      } else if (which === 'statusbar' || which === 'checks') {
        // v2.6.3 底部状态栏 + 行首复选框多选演示：选中两项 → 状态栏显示「已选 2 项 · 含 1 个文件夹」，行首出现已勾选复选框
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false });
        await Z.openChild(root, proj + '\\src'); await wait(350);
        Z.Canvas.relayout(); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([root.id]));
        const d = Z.getData(root.id); const list = Z.Card.displayEntries(root);
        const f1 = list.find((e) => e.name === 'main.js') || list.find((e) => !e.isDir); const f2 = list.find((e) => e.name === 'src') || list.find((e) => e.isDir);
        if (f1) { d.selected.add(f1.path); d.anchor = f1.path; }
        if (f2) d.selected.add(f2.path);
        Z.Card.refreshRowStates(root.id); Z.StatusBar && Z.StatusBar.refresh();
      } else if (which === 'notesdrawer') {
        // v2.6.3 卡片便签浮动抽屉演示：含画布中便签、选集便签、未打开便签与路径失效便签
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false });
        const src = await Z.openChild(root, proj + '\\src'); await wait(350);
        const items = ['package.json', 'README.md', 'main.js'].map((n) => ({ path: proj + '\\' + n, name: n, isDir: false, size: 1200, mtime: Date.now() }));
        const col = await Z.createCollection('演示选集', items); await wait(500);
        Z.writeNote(root.path, '工作区根目录：本周五前把 src 里的引导线文案再校对一遍；截图放 shots 目录。', '#e5a43b');
        Z.writeNote(col.id ? 'collection:' + col.id : '', '选集便签：发布前先核对 README 与 CHANGELOG 的版本号是否一致。', '#4f95e0');
        Z.writeNote(proj + '\\assets', '素材便签：这张卡片还没打开，定位后可回到画布查看。', '#4fa87a');
        Z.writeNote(proj + '\\已删除的旧目录', '失效便签：原目录已被移除，可一键清除。', '#d95f5f');
        Z.Canvas.relayout(); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([root.id]));
        Z.NotesDrawer && Z.NotesDrawer.setOpen(true); await wait(200);
      } else if (which === 'standalone' || which === 'standalone-preview') {
        // v2.7.0 目录卡片独立窗口演示：点击最大化托出为类 Finder 的独立窗口（主窗口隐藏，截图由主进程捕获独立窗口）
        const w = ws(); w.layoutMode = 'treeRight'; w.theme = 'light'; w.appearance = 'classic'; Z.applyTheme(w);
        const root = await Z.openRoot(proj, { focus: false });
        await Z.openChild(root, proj + '\\src'); await wait(350);
        Z.Canvas.relayout(); Z.Canvas.fitCanvas(); Z.Canvas.setSelectedCards(new Set([root.id]));
        Z.v270._debugPreview = which === 'standalone-preview';
        Z.Canvas.maximize(root.id);
      }
    } catch (e) { console.error('shot mode error', e); }
  }

  window.addEventListener('DOMContentLoaded', () => { boot().catch((e) => { console.error(e); document.body.innerHTML = '<pre style="padding:30px;white-space:pre-wrap;color:#c00">启动失败：' + (e && e.stack || e) + '</pre>'; }); });
})();