// 卡片（NodeView）：目录列表、筛选、排序、列宽、便签条与卡片按钮
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;

  const els = new Map();          // nodeId -> card element
  Z.Card = { els };

  Z.getData = (nodeId) => {
    let d = Z.state.cardData.get(nodeId);
    if (!d) {
      const ws = Z.ws();
      d = { entries: [], selected: new Set(), sortField: ws.sortField || 'date', sortAscending: !!ws.sortAscending, filterKind: 'all', filterExt: '', nameFilter: '', includeHidden: false, loading: false, error: null, anchor: null, scrollTop: 0 };
      Z.state.cardData.set(nodeId, d);
    }
    return d;
  };
  Z.branchColor = (node) => Z.paletteColor(node.colorIndex || 0);

  function applyBranchVars(el, color, alpha) {
    el.style.setProperty('--branch', color);
    el.style.setProperty('--branch-bg', Z.hexToRgba(color, alpha));
    el.style.setProperty('--branch-bg-strong', Z.hexToRgba(color, Math.min(0.62, alpha * 2.1)));
    el.style.setProperty('--branch-border', Z.hexToRgba(color, 0.55));
    el.style.setProperty('--branch-ring', Z.hexToRgba(color, 0.22));
  }

  Z.Card.create = (node) => {
    let el = els.get(node.id);
    if (el) return el;
    el = document.createElement('div');
    el.className = 'card opening' + (node.isCollection ? ' collection-card' : '') + (node.archivePath ? ' archive-card' : '');
    el.dataset.id = node.id;
    el.innerHTML = `
      <div class="card-head">
        <span class="head-dot"></span>
        <span class="head-title"></span>
        <span class="head-count"></span>
        <span class="head-btns">
          <button class="head-btn hb-thumb" title="缩略图视图">${Z.icon('thumb', 14)}</button>
          <button class="head-btn hb-note" title="便签">${Z.icon('note', 15)}</button>
          <button class="head-btn hb-min" title="最小化">${Z.icon('minus', 15)}</button>
          <button class="head-btn hb-max" title="最大化">${Z.icon('fit', 14)}</button>
          <button class="head-btn hb-close" title="关闭卡片">${Z.icon('x', 14)}</button>
        </span>
      </div>
      <div class="card-cols">
        <span class="col name sortable" data-sort="name">名称<span class="sort-arrow"></span></span>
        <span class="col size sortable" data-sort="size">大小<span class="sort-arrow"></span><span class="col-resizer" data-col="size"></span></span>
        <span class="col date sortable" data-sort="date">修改日期<span class="sort-arrow"></span></span>
      </div>
      <div class="card-filter">
        <select class="kind-select" title="按类型筛选">${Z.FILTER_KINDS.map((k) => `<option value="${k.key}">${k.label}</option>`).join('')}</select>
        <input class="name-filter" type="text" placeholder="按名称筛选…" spellcheck="false">
        <span class="filter-count"></span>
        <button class="filter-x" title="清除筛选">${Z.icon('x', 12)}</button>
      </div>
      <div class="card-rows"><div class="rows"></div></div>
      <div class="card-note" style="display:none"><span class="note-dot"></span><span class="note-text"></span></div>
      <div class="resize-handle" title="拖动调整卡片大小"></div>`;
    Z.Card.bind(el);
    els.set(node.id, el);
    return el;
  };

  Z.Card.bind = (el) => {
    const id = el.dataset.id;
    const node = () => Z.node(id);

    el.querySelector('.hb-note').addEventListener('click', (e) => { e.stopPropagation(); Z.openNote(node(), e.currentTarget); });
    el.querySelector('.hb-thumb').addEventListener('click', (e) => {
      e.stopPropagation(); const n = node(); if (!n) return;
      n.thumbnailMode = !n.thumbnailMode;
      Z.Card.render(n); Z.Canvas.relayout(); Z.save();
    });
    el.querySelector('.hb-min').addEventListener('click', (e) => { e.stopPropagation(); Z.Canvas.minimize(id); });
    el.querySelector('.hb-max').addEventListener('click', (e) => { e.stopPropagation(); Z.Canvas.toggleMaximize(id); });
    el.querySelector('.hb-close').addEventListener('click', (e) => { e.stopPropagation(); Z.closeCard(id); });

    const head = el.querySelector('.card-head');
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.head-btn')) return;
      Z.Canvas.startCardDrag(e, id);
    });
    head.addEventListener('dblclick', (e) => { if (!e.target.closest('.head-btn')) Z.Canvas.toggleMaximize(id); });
    head.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); Z.showCardMenu(e.clientX, e.clientY, id); });

    // 列头：排序与列宽
    el.querySelectorAll('.col.sortable').forEach((c) => c.addEventListener('click', (e) => {
      if (e.target.closest('.col-resizer') || !node()) return;
      const d = Z.getData(id), f = c.dataset.sort;
      if (d.sortField === f) d.sortAscending = !d.sortAscending; else { d.sortField = f; d.sortAscending = f === 'name'; }
      Z.Card.render(node());
      // 父卡片行序变了：子卡片按新行序自上而下重排，导线随即重新对准对应行
      if (Z.Canvas) { Z.Canvas.relayout(); Z.Canvas.animateWires(260); }
      Z.save();
    }));
    el.querySelectorAll('.col-resizer').forEach((rz) => {
      rz.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        const n = node(); if (!n) return;
        const startX = e.clientX, key = rz.dataset.col === 'size' ? 'sizeColW' : 'dateColW', startW = n[key] || (key === 'sizeColW' ? 78 : 132);
        const zoom = Z.ws().zoom || 1;
        const move = (ev) => { n[key] = Math.round(Z.clamp(startW - (ev.clientX - startX) / zoom, 46, 260)); Z.Card.applyWidths(n); };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); Z.save(); };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      });
    });

    // 筛选栏
    const sel = el.querySelector('.kind-select'), inp = el.querySelector('.name-filter'), fx = el.querySelector('.filter-x');
    const relayoutSoon = Z.debounce ? Z.debounce(() => { if (Z.Canvas && node()) { Z.Canvas.relayout(); Z.Canvas.animateWires(260); } }, 80) : (() => {});
    sel.addEventListener('change', () => { const d = Z.getData(id); d.filterKind = sel.value; Z.Card.renderRows(node()); if (Z.Canvas) Z.Canvas.relayout(); });
    inp.addEventListener('input', () => { const d = Z.getData(id); d.nameFilter = inp.value.trim(); Z.Card.renderRows(node()); relayoutSoon(); });
    fx.addEventListener('click', () => { const d = Z.getData(id); d.filterKind = 'all'; d.nameFilter = ''; d.filterExt = ''; sel.value = 'all'; inp.value = ''; Z.Card.renderRows(node()); if (Z.Canvas) Z.Canvas.relayout(); });
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    // 滚轮：鼠标在卡片任意位置（行列表、标题栏、列头、筛选栏、便签条）上下滚动，都滚动卡片里的内容；
// 内容滚到头也不再穿透到画布（避免误触画布平移）；按住 Ctrl/⌘ + 滚轮仍交给画布缩放。
    {
      const scroller = el.querySelector('.card-rows');
      let raf = 0;
      scroller.addEventListener('scroll', () => {
        Z.getData(id).scrollTop = scroller.scrollTop;
        if (raf) return; raf = requestAnimationFrame(() => { raf = 0; if (Z.Canvas) Z.Canvas.drawWires(); });
      }, { passive: true });
      el.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) return; // 缩放画布
        e.preventDefault(); e.stopPropagation();
        const step = e.deltaMode === 1 ? 28 : e.deltaMode === 2 ? scroller.clientHeight : 1; // 行模式 / 页模式换算成像素
        const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        scroller.scrollTop += dy * step;
      }, { passive: false });
    }

    // 行交互
    const rowsWrap = el.querySelector('.rows');
    rowsWrap.addEventListener('click', (e) => {
      // v2.6.3 行首复选框：点击勾选 / 取消勾选，可连续勾选多项；勾选项移开焦点后仍保留
      const ck = e.target.closest('.rcheck');
      if (ck && !node()?.isSearchCard) {
        e.stopPropagation();
        const row = ck.closest('.row'); if (!row) return;
        const d = Z.getData(id), p = row.dataset.path;
        if (e.shiftKey && d.anchor) {
          const list = Z.Card.displayEntries(node()).map((x) => x.path), a = list.indexOf(d.anchor), b = list.indexOf(p);
          if (a >= 0 && b >= 0) { const [lo, hi] = a < b ? [a, b] : [b, a]; for (let i = lo; i <= hi; i++) d.selected.add(list[i]); }
        } else if (d.selected.has(p)) d.selected.delete(p);
        else d.selected.add(p);
        d.anchor = p;
        Z.Card.refreshRowStates(id);
        Z.updateFocus && Z.updateFocus();
        if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
        return;
      }
      // 行首轻量标记：单击 ● 在「待处理 / 已完成」间切换（不写系统标签）
      const mk = e.target.closest('.fmark');
      if (mk && !node()?.isCollection) {
        e.stopPropagation();
        const p = mk.closest('.row').dataset.path;
        Z.toggleFileMark && Z.toggleFileMark(p);
        return;
      }
      const row = e.target.closest('.row'); if (!row || !node()) return;
      const d = Z.getData(id), p = row.dataset.path;
      if (e.ctrlKey || e.metaKey) { if (d.selected.has(p)) d.selected.delete(p); else d.selected.add(p); d.anchor = p; }
      else if (e.shiftKey && d.anchor) { const list = Z.Card.displayEntries(node()).map((x) => x.path); const a = list.indexOf(d.anchor), b = list.indexOf(p); if (a >= 0 && b >= 0) { const [lo, hi] = a < b ? [a, b] : [b, a]; for (let i = lo; i <= hi; i++) d.selected.add(list[i]); } }
      else { d.selected.clear(); d.selected.add(p); d.anchor = p; }
      Z.Card.refreshRowStates(id);
      Z.updateFocus && Z.updateFocus();
    });
    rowsWrap.addEventListener('dblclick', (e) => {
      const row = e.target.closest('.row'); if (!row || !node()) return;
      const p = row.dataset.path;
      const ent = Z.Card.entryFor(node(), p);
      if (ent) Z.activateEntry(node(), ent);
    });
    rowsWrap.addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.row'); if (!row || !node()) return;
      e.preventDefault(); e.stopPropagation();
      const p = row.dataset.path, d = Z.getData(id);
      if (!d.selected.has(p)) { d.selected.clear(); d.selected.add(p); d.anchor = p; Z.Card.refreshRowStates(id); }
      Z.showEntryMenu(e.clientX, e.clientY, node());
    });
    rowsWrap.addEventListener('pointerdown', (e) => {
      const row = e.target.closest('.row'); if (!row || e.button !== 0 || !node()) return;
      const p = row.dataset.path;
      if (!e.ctrlKey && !e.shiftKey && !Z.getData(id).selected.has(p)) { /* 单击选中的动作交给 click，此处仅准备拖拽 */ }
      Z.Canvas.prepareFileDrag(e, id, p);
    });
    // （滚轮滚动与 scrollTop 记录见上方：绑定在真正的滚动容器 .card-rows 上）

    // 卡片尺寸拖拽
    el.querySelector('.resize-handle').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); Z.Canvas.startCardResize(e, id); });
    el.querySelector('.card-note').addEventListener('click', (e) => { e.stopPropagation(); Z.openNote(node(), e.currentTarget); });
  };

  /** 卡片显示用的条目列表：普通卡片经过筛选排序；搜索卡片为检索命中；选集卡为跨目录引用条目 */
  Z.Card.displayEntries = (node) => {
    if (node.isCollection) return (node.items || []).map((it) => { const p = typeof it === 'string' ? it : it.path; const o = typeof it === 'string' ? { isDir: false } : it; return { path: p, name: Z.baseName(p) || p, isDir: !!o.isDir, size: o.isDir ? null : (o.size ?? null), mtime: o.mtime || 0, missing: !!o.missing, isCollectionItem: true }; });
    if (node.isSearchCard) return (Z.search.results[node.id] || []).map((h) => ({ path: h.path, name: h.name, isDir: h.isDir, size: h.size, mtime: h.mtime, matchedInContent: h.matchedInContent, snippet: h.snippet, isSearch: true }));
    return Z.visibleEntries(node.id);
  };
  Z.Card.entryFor = (node, p) => {
    if (node.isCollection) return Z.Card.displayEntries(node).find((x) => x.path === p) || null;
    const d = Z.getData(node.id);
    const e = d.entries.find((x) => x.path === p);
    if (e) return e;
    if (node.isSearchCard) { const h = (Z.search.results[node.id] || []).find((x) => x.path === p); return h ? Object.assign({ isSearch: true }, h) : null; }
    return null;
  };

  Z.Card.applyWidths = (node) => {
    const el = els.get(node.id); if (!el) return;
    const sw = (node.sizeColW || 78), dw = (node.dateColW || 132);
    el.querySelector('.col.size').style.width = sw + 'px';
    el.querySelector('.col.date').style.width = dw + 'px';
    el.querySelectorAll('.rsize').forEach((x) => { x.style.width = sw + 'px'; });
    el.querySelectorAll('.rdate').forEach((x) => { x.style.width = dw + 'px'; });
  };

  Z.Card.renderHead = (node) => {
    const el = els.get(node.id); if (!el) return;
    const color = Z.branchColor(node);
    const alpha = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--branch-row-alpha')) || 0.2;
    applyBranchVars(el, color, alpha);
    el.querySelector('.head-dot').style.background = color;
    const titleEl = el.querySelector('.head-title');
    if (node.isCollection) {
      titleEl.textContent = node.name || '选集';
      titleEl.title = '选集卡片：引用自多个目录的条目（仅引用，不移文件）';
    } else if (node.archivePath) {
      titleEl.innerHTML = `${Z.esc(Z.baseName(node.archivePath) || node.archivePath)}<span class="head-badge">压缩包</span>`;
      titleEl.title = '压缩包卡片：' + node.archivePath + '（内容来自隐藏缓存，只读）';
    } else {
      titleEl.textContent = node.isSearchCard ? '搜索：' + (node.searchQuery || '') : Z.baseName(node.path) || node.path;
      titleEl.title = node.isSearchCard ? '搜索结果卡片：' + (node.searchQuery || '') : node.path;
    }
    const d = Z.getData(node.id);
    const total = node.isCollection ? (node.items || []).length : node.isSearchCard ? (Z.search.results[node.id] || []).length : d.entries.filter((e) => !e.hidden || d.includeHidden || Z.showHidden()).length;
    const elCount = el.querySelector('.head-count');
    elCount.textContent = d.loading ? '…' : String(total);
    elCount.style.display = total || d.loading ? '' : 'none';
    const note = Z.getNote ? Z.getNote(Z.noteKey(node)) : { text: '', colorHex: '' };
    const hbNote = el.querySelector('.hb-note');
    // v2.6.3：选集卡也支持便签（键为 collection:<id>），与 macOS 原版一致
    hbNote.style.display = (node.isSearchCard || node.archivePath) ? 'none' : '';
    hbNote.classList.toggle('active', !!(note.text || note.colorHex));
    hbNote.title = note.text || note.colorHex ? '便签：' + (note.text || '').slice(0, 60) : '便签';
    const hbThumb = el.querySelector('.hb-thumb');
    hbThumb.classList.toggle('active', !!node.thumbnailMode);
    hbThumb.title = node.thumbnailMode ? '切换为列表视图' : '切换为缩略图视图';
    hbThumb.innerHTML = Z.icon(node.thumbnailMode ? 'list' : 'thumb', 14);
    el.classList.toggle('thumb-mode', !!node.thumbnailMode);
    el.classList.toggle('collection-card', !!node.isCollection);
    el.classList.toggle('archive-card', !!node.archivePath);
  };

  Z.Card.render = (node) => {
    const el = els.get(node.id) || Z.Card.create(node);
    Z.Card.renderHead(node);
    const d = Z.getData(node.id);
    el.querySelector('.kind-select').value = d.filterKind || 'all';
    el.querySelector('.name-filter').value = d.nameFilter || '';
    const isSearch = !!node.isSearchCard, isCol = !!node.isCollection;
    el.querySelector('.card-filter').style.display = isSearch || isCol ? 'none' : '';
    el.querySelector('.card-cols').style.display = isSearch || isCol ? 'none' : '';
    el.querySelector('.col.date .sort-arrow').textContent = '';
    el.querySelectorAll('.col .sort-arrow').forEach((a) => { a.textContent = ''; });
    const arrowCol = el.querySelector(`.col[data-sort="${d.sortField}"] .sort-arrow`);
    if (arrowCol && !isSearch) arrowCol.textContent = d.sortAscending ? '↑' : '↓';
    Z.Card.applyWidths(node);
    Z.Card.renderRows(node);
    Z.Card.renderNote(node);
  };

  Z.Card.renderNote = (node) => {
    const el = els.get(node.id); if (!el) return;
    const note = Z.getNote ? Z.getNote(Z.noteKey(node)) : { text: '', colorHex: '' };
    const bar = el.querySelector('.card-note');
    if (node.isSearchCard || (!note.text && !note.colorHex)) { bar.style.display = 'none'; return; }
    bar.style.display = 'flex';
    bar.querySelector('.note-dot').style.background = note.colorHex || Z.branchColor(node);
    bar.querySelector('.note-text').textContent = note.text || '（仅标记色）';
  };
  /** v2.6.3 行首复选框：设置 → 通用「显示复选框以便多选」开启时出现 */
  Z.Card.checkHtml = (p, checked) => `<span class="rcheck${checked ? ' on' : ''}" role="checkbox" aria-checked="${checked ? 'true' : 'false'}" title="勾选 / 取消勾选（可多选）">${checked ? Z.icon('check', 10, 2.4) : ''}</span>`;

  /* ---------- 缩略图缓存（复刻 ThumbnailCache.swift：按 路径|尺寸|mtime 去重缓存） ---------- */
  Z.ThumbCache = { map: new Map(), failed: new Set(), pending: new Map() };
  Z.Card.requestThumb = (path, mtime, cb) => {
    const tc = Z.ThumbCache, key = `${path}|48|${Math.floor((mtime || 0) / 1000)}`;
    if (tc.map.has(key)) { cb(tc.map.get(key)); return; }
    if (tc.failed.has(key)) return;
    if (tc.pending.has(key)) { tc.pending.get(key).push(cb); return; }
    tc.pending.set(key, [cb]);
    api.thumb(path, 96).then((r) => {
      const cbs = tc.pending.get(key) || []; tc.pending.delete(key);
      if (r && r.ok && r.dataUrl) { if (tc.map.size > 600) tc.map.delete(tc.map.keys().next().value); tc.map.set(key, r.dataUrl); cbs.forEach((f) => { try { f(r.dataUrl); } catch {} }); }
      else tc.failed.add(key);
    }).catch(() => { tc.pending.delete(key); tc.failed.add(key); });
  };
  Z.Card.THUMB_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'ico', 'tif', 'tiff', 'svg', 'psd', 'mp4', 'mov', 'm4v', 'mkv', 'avi', 'wmv', 'webm', 'flv']);
  Z.Card.thumbHtml = (e) => {
    const canThumb = !e.isDir && !e.missing && Z.Card.THUMB_EXTS.has(Z.extOf(e.name));
    const inner = canThumb ? '' : Z.fileIcon(e.name, e.isDir, false);
    const tc = Z.ThumbCache, key = `${e.path}|48|${Math.floor((e.mtime || 0) / 1000)}`;
    const cached = tc.map.get(key);
    return `<span class="th-box ${canThumb ? 'th-can' : 'th-icon'}" data-thumb-path="${Z.esc(e.path)}" data-thumb-mtime="${e.mtime || 0}">${canThumb ? (cached ? `<img src="${cached}" alt="">` : '') : inner}</span>`;
  };
  Z.Card.loadThumbs = (node) => {
    const el = els.get(node.id); if (!el || !node.thumbnailMode) return;
    el.querySelectorAll('.th-box.th-can').forEach((box) => {
      if (box.querySelector('img')) return;
      const p = box.dataset.thumbPath;
      Z.Card.requestThumb(p, Number(box.dataset.thumbMtime) || 0, (url) => { if (box.isConnected) box.innerHTML = `<img src="${url}" alt="">`; });
    });
  };

  Z.Card.renderRows = (node) => {
    const el = els.get(node.id); if (!el) return;
    const d = Z.getData(node.id);
    const rowsEl = el.querySelector('.rows');
    const list = Z.Card.displayEntries(node);
    const sw = (node.sizeColW || 78), dw = (node.dateColW || 132);
    Z.applyTheme(Z.ws());
    rowsEl.classList.toggle('striped', Z.ws().appearance === 'crisp' || Z.ws().appearance === 'classic');
    rowsEl.classList.toggle('thumb-rows', !!node.thumbnailMode);
    rowsEl.classList.toggle('collection-rows', !!node.isCollection);
    // 已展开子卡的目录路径 → 子卡分支色
    const opened = new Map();
    if (!node.isSearchCard && !node.isCollection) for (const ch of Z.ws().nodes) if (ch.parentID === node.id) opened.set(ch.path.toLowerCase(), ch);
    const countEl = el.querySelector('.filter-count');
    if (countEl) {
      const total = node.isCollection || node.isSearchCard ? list.length : d.entries.filter((e) => !e.hidden || d.includeHidden || Z.showHidden()).length;
      countEl.textContent = list.length === total ? `${total}` : `${list.length}/${total}`;
    }
    el.querySelector('.filter-x').classList.toggle('show', !!(d.nameFilter || (d.filterKind && d.filterKind !== 'all') || d.filterExt));
    if (node.isCollection) {
      if (!list.length) { rowsEl.innerHTML = '<div class="rows-msg">选集还是空的<br><span style="font-size:.86em;opacity:.8">在任一卡片中右键「加入选集」，或把文件拖到这张卡片上</span></div>'; return; }
    } else {
      if (d.loading && !list.length) { rowsEl.innerHTML = '<div class="rows-msg">正在读取…</div>'; return; }
      if (d.error) { rowsEl.innerHTML = `<div class="rows-msg">无法读取此位置<br><span style="font-size:.86em;opacity:.8">${Z.esc(d.error)}</span></div>`; return; }
      if (!list.length) { rowsEl.innerHTML = `<div class="rows-msg">${node.isSearchCard ? (Z.search.running[node.id] ? '正在检索…' : '没有匹配的结果') : (d.filterKind !== 'all' || d.nameFilter ? '没有符合筛选条件的项目' : '空文件夹')}</div>`; return; }
    }
    const frag = document.createDocumentFragment();
    const marks = Z.ws().fileMarks || {};
    const chkOn = !!(Z.checkboxEnabled && Z.checkboxEnabled());
    for (const e of list) {
      const row = document.createElement('div');
      const ch = opened.get(e.path.toLowerCase());
      row.className = 'row' + (e.isSearch ? ' search-row' + (chkOn ? ' has-check' : '') : '') + (e.hidden ? ' hidden-file' : '') + (e.isCollectionItem ? ' col-item' : '') + (e.missing ? ' missing' : '');
      row.dataset.path = e.path;
      if (ch) { row.classList.add('opened'); applyBranchVars(row, Z.branchColor(ch), alphaOf()); }
      if (d.selected.has(e.path)) row.classList.add('sel');
      if (chkOn && d.anchor === e.path) row.classList.add('check-focus');
      const ck = chkOn ? Z.Card.checkHtml(e.path, d.selected.has(e.path)) : '';
      if (e.isCollectionItem) {
        row.title = e.path + (e.missing ? '（原位置已失效）' : '');
        row.innerHTML = `${ck}${Z.Card.thumbHtml(e)}<div class="col-main"><div class="ci-name">${Z.esc(e.name)}${e.missing ? ' <span class="ci-missing">失效路径</span>' : ''}</div><div class="ci-path">${Z.esc(Z.dirName(e.path))}</div></div><span class="rsize" style="width:${sw}px">${e.isDir ? '—' : (e.missing ? '' : Z.fmtSize(e.size))}</span>`;
      } else if (e.isSearch) {
        row.innerHTML = `${ck}<div class="sr-top">${Z.fileIcon(e.name, e.isDir, false)}<span class="rname">${Z.esc(e.name)}${e.matchedInContent ? ' <span class="sr-badge">内容命中</span>' : ''}</span><span class="rsize" style="width:${sw}px">${e.isDir ? '—' : Z.fmtSize(e.size)}</span></div><div class="sr-path">${Z.esc(e.path)}</div>`;
      } else if (node.thumbnailMode) {
        row.title = e.name;
        row.innerHTML = `${ck}${Z.Card.thumbHtml(e)}<div class="col-main"><div class="rname">${Z.esc(e.name)}</div><div class="th-sub"><span>${e.isDir ? '文件夹' : Z.fmtSize(e.size)}</span><span>${Z.fmtTime(e.mtime)}</span></div></div>`;
      } else {
        row.title = e.name;
        const m = marks[e.path];
        row.innerHTML = `${ck}<span class="fmark ${m || ''}" title="${m === 'todo' ? '待处理（单击切换）' : m === 'done' ? '已完成（单击切换）' : '单击标记为待处理'}">${m === 'todo' ? Z.icon('markTodo', 12) : m === 'done' ? Z.icon('markDone', 12) : ''}</span>${Z.fileIcon(e.name, e.isDir, !!ch)}<span class="rname">${Z.esc(e.name)}</span><span class="rsize" style="width:${sw}px">${e.isDir ? '—' : Z.fmtSize(e.size)}</span><span class="rdate" style="width:${dw}px">${Z.fmtTime(e.mtime)}</span>`;
      }
      frag.appendChild(row);
    }
    rowsEl.innerHTML = '';
    rowsEl.appendChild(frag);
    const sc = el.querySelector('.card-rows');
    if (d._restoreScroll) { sc.scrollTop = d.scrollTop || 0; d._restoreScroll = false; }
    if (node.thumbnailMode) Z.Card.loadThumbs(node);
  };
  function alphaOf() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--branch-row-alpha')) || 0.2; }

  Z.Card.refreshRowStates = (nodeId) => {
    const el = els.get(nodeId); if (!el) return;
    const d = Z.getData(nodeId);
    el.querySelectorAll('.row').forEach((row) => {
      const p = row.dataset.path;
      const on = d.selected.has(p);
      row.classList.toggle('sel', on);
      row.classList.toggle('check-focus', !!d.anchor && d.anchor === p);
      const ck = row.querySelector('.rcheck');
      if (ck) { ck.classList.toggle('on', on); ck.setAttribute('aria-checked', on ? 'true' : 'false'); ck.innerHTML = on ? Z.icon('check', 10, 2.4) : ''; }
    });
  };

  /** 重新计算“已展开目录”的行高亮（子卡增删、颜色或位置变化后调用） */
  Z.Card.refreshOpenedStates = () => {
    const alpha = alphaOf();
    for (const node of Z.ws().nodes) {
      const el = els.get(node.id); if (!el || node.isSearchCard || node.isCollection) continue;
      const opened = new Map();
      for (const ch of Z.ws().nodes) if (ch.parentID === node.id) opened.set(ch.path.toLowerCase(), ch);
      el.querySelectorAll('.rows > .row').forEach((row) => {
        const ch = opened.get(row.dataset.path.toLowerCase());
        if (ch) {
          row.classList.add('opened'); row.style.display = '';
          applyBranchVars(row, Z.branchColor(ch), alpha);
          const iconBox = row.querySelector('svg.fic'); if (iconBox) iconBox.outerHTML = Z.fileIcon(row.querySelector('.rname').textContent, true, true);
        } else if (row.classList.contains('opened')) {
          row.classList.remove('opened'); row.style.removeProperty('--branch'); row.style.removeProperty('--branch-bg'); row.style.removeProperty('--branch-bg-strong'); row.style.removeProperty('--branch-border'); row.style.removeProperty('--branch-ring');
          const nm = row.querySelector('.rname'); if (nm) { const sv = row.querySelector('svg.fic'); if (sv) sv.outerHTML = Z.fileIcon(nm.textContent, true, false); }
        }
      });
      Z.Card.renderHead(node);
    }
    // v2.6+ 选集卡：选中条目时高亮来源卡与来源行（平时不画线）
    if (Z.updateCollectionSourceHighlight) Z.updateCollectionSourceHighlight();
  };

  Z.Card.destroy = (id) => {
    const el = els.get(id);
    if (el) { el.remove(); els.delete(id); }
  };

  /** 读取节点的目录内容并渲染 */
  Z.loadNode = async (node, opts = {}) => {
    const d = Z.getData(node.id);
    if (node.isSearchCard) { await Z.search.runForCard(node, opts.force); return; }
    if (node.isCollection) {
      // 选集卡：只校验引用条目是否仍然存在（失效的条目标出，不自动移除）
      const items = node.items || [];
      await Promise.all(items.map(async (it) => { const p = typeof it === 'string' ? it : it.path; const ok = await api.exists(p); if (typeof it === 'object') it.missing = !ok; }));
      d.loading = false; d.error = null;
      Z.Card.render(node);
      if (Z.Canvas) Z.Canvas.relayout();
      return;
    }
    d.loading = true; d.error = null;
    if (!opts.quiet) Z.Card.renderHead(node);
    const r = await api.readDir(node.path);
    d.loading = false;
    if (!Z.ws().nodes.includes(node)) return;
    if (!r.ok) { d.error = r.error || '读取失败'; d.entries = []; }
    else { d.error = null; d.entries = r.entries; d.selected = new Set([...d.selected].filter((p) => r.entries.some((e) => e.path === p))); }
    d._restoreScroll = true;
    Z.Card.render(node);
    if (Z.Canvas) Z.Canvas.relayout();
  };

  const ARCHIVE_RE = /\.(zip|tar|gz|tgz|bz2|tbz2|xz|txz)$/i;
  Z.isArchiveName = (name) => ARCHIVE_RE.test(name || '');
  Z.prepareForChild = (ws) => {
    // 打开子文件夹时回到树状并排布局，避免卡片全部叠在手动位置的同一个点上
    if (ws.layoutMode === 'manual') {
      for (const n of ws.nodes) { const p = Z.Canvas.positions.get(n.id) || { x: n.x, y: n.y }; n.x = p.x; n.y = p.y; }
      ws.layoutMode = 'treeRight';
      Z.refreshToolbar && Z.refreshToolbar();
    }
  };
  Z.pickChildColor = (ws, parentColor) => {
    let colorIndex = parentColor;
    if (!ws.tintSubfolders) {
      const used = new Set(ws.nodes.map((n) => n.colorIndex));
      for (let k = 1; k <= 16; k++) { const c = (parentColor + k) % 16; if (!used.has(c)) { colorIndex = c; break; } }
    }
    return colorIndex;
  };

  /** 打开目录 / 打开文件 */
  Z.activateEntry = async (node, ent) => {
    if (!ent) return;
    if (node.isCollection) { Z.openCollectionItem && Z.openCollectionItem(node, ent); return; }
    if (ent.isDir) {
      const existing = Z.ws().nodes.find((n) => n.parentID === node.id && Z.samePath(n.path, ent.path) && !n.isSearchCard);
      if (existing) { if (existing.minimized) Z.Canvas.restoreMinimized(existing.id); Z.Canvas.focusNode(existing.id); return; }
      await Z.openChild(node, ent.path);
    } else if (Z.isArchiveName(ent.name)) {
      // v2.1+ 压缩包在卡片中展开（隐藏缓存，不修改原压缩包）
      if (!ent.isSearch) await Z.openArchive(node, ent.path);
      else Z.openArchive(node, ent.path);
    } else {
      const r = await api.open(ent.path);
      if (r && r.ok === false) Z.toast('无法打开：' + r.error, 'err');
    }
  };

  /** v2.1+ 把压缩包在隐藏缓存中展开为子卡片（单根目录自动去壳） */
  Z.openArchive = async (parent, archivePath) => {
    const ws = Z.ws();
    const existing = ws.nodes.find((n) => n.archivePath && Z.samePath(n.archivePath, archivePath) && !n.isSearchCard);
    if (existing) { if (existing.minimized) Z.Canvas.restoreMinimized(existing.id); Z.Canvas.focusNode(existing.id); return existing; }
    const r = await api.archiveExpand(archivePath);
    if (!r.ok) { Z.toast('无法在卡片中展开压缩包：' + r.error, 'err', 3200); return null; }
    let pNode = parent && Z.node(parent.id) ? parent : null;
    if (pNode) Z.prepareForChild(ws);
    const parentColor = pNode ? (pNode.colorIndex || 0) : (ws.branchStart || 0);
    const node = Z.newNode(r.root, pNode ? pNode.id : null, Z.pickChildColor(ws, parentColor), { autoHeight: true, archivePath });
    ws.nodes.push(node);
    Z.Canvas.relayout();
    await Z.loadNode(node);
    Z.Card.refreshOpenedStates();
    Z.Canvas.relayout();
    Z.save(); Z.refreshSidebar && Z.refreshSidebar();
    // v2.6.3：先原地展开，完全展开后再平移画布带入视野（纯平移校正，不缩放、不改变布局坐标）
    Z.Canvas.animateOpen(node.id, pNode, 300, () => { if (Z.node(node.id)) Z.Canvas.revealNodeIfOutside(node.id, { full: true }); });
    return node;
  };

  Z.openChild = async (parent, dirPath, opts = {}) => {
    const ws = Z.ws();
    if (Z.isArchiveName(dirPath)) {
      const stt = await api.stat(dirPath);
      if (!stt.ok || !stt.isDir) return Z.openArchive(parent, dirPath);
    }
    const parentColor = parent.colorIndex || 0;
    // 新分支色：从父色之后依次取未占用的颜色，尽量让同时打开的卡片颜色互不相同
    const colorIndex = Z.pickChildColor(ws, parentColor);
    Z.prepareForChild(ws);
    const node = Z.newNode(dirPath, parent.id, colorIndex, { autoHeight: true });
    ws.nodes.push(node);
    Z.Canvas.relayout();
    await Z.loadNode(node);
    Z.Card.refreshOpenedStates();
    Z.Canvas.relayout();
    Z.save();
    Z.refreshSidebar && Z.refreshSidebar();
    // v2.6.3：先原地展开，完全展开后再平移画布带入视野（纯平移校正，不缩放、不改变布局坐标）
    Z.Canvas.animateOpen(node.id, parent, 300, () => { if (opts.reveal !== false && Z.node(node.id)) Z.Canvas.revealNodeIfOutside(node.id, { full: true }); });
    return node;
  };

  /** v2.1+ 行内重命名：回车 / F2 / 新建后直接在该行编辑，只选中主名（不含扩展名） */
  Z.Card.startInlineRename = (node, p) => new Promise((resolve) => {
    const el = els.get(node.id);
    const esc = String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const row = el && el.querySelector(`.rows > .row[data-path="${esc}"]`);
    const nameEl = row && row.querySelector('.rname');
    if (!row || !nameEl) return resolve(p);
    const oldName = Z.baseName(p), ext = Z.extOf(oldName);
    const input = document.createElement('input');
    input.className = 'inline-rename'; input.value = oldName; input.spellcheck = false;
    nameEl.replaceWith(input);
    row.scrollIntoView({ block: 'nearest' });
    input.focus();
    const stemLen = ext ? oldName.length - ext.length - 1 : oldName.length;
    try { input.setSelectionRange(0, stemLen); } catch {}
    let done = false;
    const finish = async (commit) => {
      if (done) return; done = true;
      const val = input.value.trim();
      input.onblur = null;
      if (commit && val && val !== oldName) {
        const r = await Z.ops.rename(p, val);
        resolve(r && r.path ? r.path : p);
      } else { Z.Card.renderRows(node); resolve(p); }
    };
    input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    input.addEventListener('click', (ev) => ev.stopPropagation());
    input.addEventListener('dblclick', (ev) => ev.stopPropagation());
  });

  Z.closeCard = (id) => {
    const node = Z.node(id); if (!node) return;
    if (Z.state.maximized === id) Z.Canvas.restoreMaximized(false);
    // v2.6.3：关闭前先留一枚幽灵克隆，原地收起（真实卡片即时移除，收起的全部动画结束后再把画布平移回正）
    const el = els.get(id);
    const ghost = el && el.isConnected && el.style.display !== 'none' && Z.Canvas && Z.Canvas.makeGhost ? Z.Canvas.makeGhost(el) : null;
    const parentNode = node.parentID ? Z.node(node.parentID) : null;
    // 同时关闭其所有后代卡片
    const toRemove = new Set([id]);
    let grew = true;
    while (grew) { grew = false; for (const n of Z.ws().nodes) if (n.parentID && toRemove.has(n.parentID) && !toRemove.has(n.id)) { toRemove.add(n.id); grew = true; } }
    Z.ws().nodes = Z.ws().nodes.filter((n) => !toRemove.has(n.id));
    for (const rid of toRemove) { Z.Card.destroy(rid); Z.state.cardData.delete(rid); Z.state.selectedCards.delete(rid); Z.Canvas.removeMini(rid); if (rid !== id) Z.state.maximized === rid && (Z.state.maximized = null); }
    Z.Canvas.relayout();
    Z.Card.refreshOpenedStates();
    Z.save(); Z.refreshSidebar && Z.refreshSidebar(); Z.updateEmpty && Z.updateEmpty();
    const afterClose = () => {
      // 全部动画结束后：若父卡或剩余卡片被移出视野，再平移画布回正（纯平移，不改缩放）
      if (Z.state.maximized) return;
      if (parentNode && Z.node(parentNode.id) && !parentNode.minimized) Z.Canvas.revealNodeIfOutside(parentNode.id, { full: false });
      else if (Z.Canvas && Z.Canvas.revealNodeIfOutside && Z.ws().nodes.length) { const first = Z.ws().nodes.find((n) => !n.minimized); if (first) Z.Canvas.revealNodeIfOutside(first.id, { full: false }); }
      if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
    };
    if (ghost) {
      const r = { left: parseFloat(ghost.style.left) || 0, top: parseFloat(ghost.style.top) || 0, width: ghost.offsetWidth || 1, height: ghost.offsetHeight || 1 };
      // 原地收起：以卡片左缘中点为锚点缩拢淡出
      Z.Canvas.animateGhost(ghost, { left: r.left + r.width * 0.12, top: r.top + r.height * 0.42, width: r.width * 0.76, height: r.height * 0.16 }, { duration: 220, endOpacity: 0, onDone: afterClose });
    } else { setTimeout(afterClose, 0); }
  };
})();