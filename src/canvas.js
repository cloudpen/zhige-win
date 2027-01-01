// 画布：排布、导线、缩放平移、小地图、卡片拖动/缩放、框选多卡、最小化/最大化、整理与快照
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;

  const C = (Z.Canvas = {
    positions: new Map(), minis: new Map(), animating: false,
    canvas: null, world: null, wires: null, cardsLayer: null, minisLayer: null, maxLayer: null, stage: null,
  });

  const ws = () => Z.ws();
  const zoom = () => ws().zoom || 1;
  const viewSize = () => ({ w: C.canvas.clientWidth, h: C.canvas.clientHeight });

  C.init = () => {
    C.canvas = document.getElementById('canvas');
    C.stage = document.getElementById('stage');
    C.world = document.getElementById('world');
    C.wires = document.getElementById('wires');
    C.cardsLayer = document.getElementById('cards');
    C.minisLayer = document.getElementById('minis');
    C.maxLayer = document.getElementById('max-layer');
    new ResizeObserver(() => { C.applyWorld(); C.applySizesOnly(); C.drawWires(); C.drawMinimap(); if (Z.state.maximized) C.applyMaxFrame(); }).observe(C.canvas);
    C.canvas.addEventListener('wheel', onWheel, { passive: false });
    C.canvas.addEventListener('pointerdown', onCanvasPointerDown);
    C.canvas.addEventListener('contextmenu', (e) => { if (Z.onCanvasContextMenu) Z.onCanvasContextMenu(e); });
    C.stage.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    C.stage.addEventListener('drop', onOSDrop);
    const mm = document.getElementById('minimap');
    mm.addEventListener('pointerdown', onMinimapDown);
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (ws() && ws().theme === 'system') Z.applyThemeAll && Z.applyThemeAll(); });
  };

  /* ---------------------------------- 排布算法（复刻 CanvasView.recomputePositions） ---------------------------------- */
  function depthOf(node) { let d = 0, cur = node, guard = 0; while (cur && cur.parentID && guard++ < 32) { const p = ws().nodes.find((n) => n.id === cur.parentID); if (!p) break; d++; cur = p; } return d; }
  function childrenOf(parentID) {
    // v2.6+ 选集卡与目录卡平级，不参与父子排布
    const kids = ws().nodes.filter((n) => (n.parentID || null) === (parentID || null) && !n.isCollection);
    if (!parentID) return kids;
    const pn = ws().nodes.find((n) => n.id === parentID);
    if (!pn) return kids;
    const pd = Z.state.cardData.get(pn.id);
    const entries = pd ? Z.visibleEntries(pn.id) : [];
    if (!entries.length) return kids;
    // 子卡按「在父卡片中显示的行顺序」自上而下排列；压缩包子卡以 archivePath 对应父卡中的压缩包行
    const keyOf = (n) => String(n.archivePath || n.path || '').toLowerCase();
    const order = new Map(entries.map((e, i) => [e.path.toLowerCase(), i]));
    return kids.slice().sort((a, b) => {
      const ia = order.get(keyOf(a)), ib = order.get(keyOf(b));
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return keyOf(a).localeCompare(keyOf(b), 'zh-CN');
    });
  }
  function orderedNodesByTree() {
    const ordered = [];
    const visit = (pid) => { for (const n of childrenOf(pid)) { ordered.push(n); visit(n.id); } };
    visit(null);
    const seen = new Set(ordered.map((n) => n.id));
    for (const n of ws().nodes) if (!seen.has(n.id) && !n.isCollection) ordered.push(n);
    return ordered;
  }
  function depthMetrics() {
    const widths = {}, heights = {};
    for (const n of ws().nodes) { if (n.isCollection) continue; const d = depthOf(n); widths[d] = Math.max(widths[d] || 0, n.width); heights[d] = Math.max(heights[d] || 0, n.height); }
    return { widths, heights };
  }
  C.recomputePositions = () => {
    const result = new Map();
    const w = ws(), mode = w.layoutMode || 'treeRight';
    // 选集卡始终按自身保存的坐标摆放（平级、不参与父子排布）
    for (const n of w.nodes) if (n.isCollection) result.set(n.id, { x: n.x, y: n.y });
    if (mode === 'manual') {
      for (const n of w.nodes) result.set(n.id, { x: n.x, y: n.y });
    } else if (mode === 'treeRight' || mode === 'treeDown') {
      const m = depthMetrics(), right = mode === 'treeRight', gapX = right ? 72 : 28, gapY = right ? 28 : 72, origin = 40;
      for (const p of w.nodes.filter((n) => n.pinned)) result.set(p.id, { x: p.x, y: p.y });
      const ordered = orderedNodesByTree();
      const maxDepth = ordered.reduce((mx, n) => Math.max(mx, depthOf(n)), 0);
      for (let d = 0; d <= maxDepth; d++) {
        let cursor = origin;
        for (const node of ordered) {
          if (node.pinned || node.isCollection || depthOf(node) !== d) continue;
          const parentPos = node.parentID ? result.get(node.parentID) : null;
          if (right) {
            let x = origin; for (let k = 0; k < d; k++) x += (m.widths[k] ?? 456) + gapX;
            const y = Math.max(cursor, parentPos ? parentPos.y : origin);
            result.set(node.id, { x, y });
            cursor = y + node.height + gapY;
          } else {
            let y = origin; for (let k = 0; k < d; k++) y += (m.heights[k] ?? 432) + gapY;
            const x = Math.max(cursor, parentPos ? parentPos.x : origin);
            result.set(node.id, { x, y });
            cursor = x + node.width + gapX;
          }
        }
      }
      // 被钉住但坐标缺失
      for (const n of w.nodes) if (!result.has(n.id)) result.set(n.id, { x: n.x, y: n.y });
    } else if (mode === 'radial') {
      for (const p of w.nodes.filter((n) => n.pinned)) result.set(p.id, { x: p.x, y: p.y });
      const first = w.nodes.find((n) => !n.pinned && !n.isCollection);
      if (first) {
        result.set(first.id, { x: 320, y: 220 });
        const others = w.nodes.filter((n) => n.id !== first.id && !n.pinned && !n.isCollection);
        others.forEach((node, idx) => {
          const angle = idx * (2 * Math.PI / Math.max(1, others.length)) - Math.PI / 2, radius = 520;
          result.set(node.id, { x: 320 + Math.cos(angle) * radius - node.width / 2, y: 220 + Math.sin(angle) * radius - node.height / 2 });
        });
      }
    }
    C.positions = result;
    return result;
  };

  /* ---------------------------------- 自动高度 ---------------------------------- */
  const FIT = { header: 36, columnHeader: 30, filter: 29, row: 28, bottomInset: 6, minHeight: 116, maxHeight: 6000, columnGap: 28, screenMargin: 32, columnTolerance: 80 };
  C.contentHeight = (node) => {
    if (node.isCollection) {
      const note = Z.getNote(Z.noteKey ? Z.noteKey(node) : node.path);
      return FIT.header + (node.items || []).length * 46 + (note.text || note.colorHex ? 40 : 0) + FIT.bottomInset + 6;
    }
    if (node.isSearchCard) return FIT.header + (Z.search.results[node.id] || []).length * 36 + FIT.bottomInset + 4;
    const d = Z.state.cardData.get(node.id);
    const rows = d ? Z.visibleEntries(node.id).length : 0;
    const note = Z.getNote(Z.noteKey ? Z.noteKey(node) : node.path);
    const noteH = note.text || note.colorHex ? 40 : 0;
    // v2.3+ 缩略图视图：行高 70；普通视图：行高 28
    if (node.thumbnailMode) return FIT.header + rows * 70 + noteH + FIT.bottomInset + 6 + (node.isSearchCard ? 0 : 4);
    return FIT.header + FIT.columnHeader + FIT.filter + rows * FIT.row + noteH + FIT.bottomInset + 6;
  };
  C.autoFitCardHeights = () => {
    const w = ws();
    if (!Z.state.collection.autoCardHeight) return false;
    const active = w.nodes.filter((n) => !n.minimized && !n.pinned && n.autoHeight && n.id !== Z.state.maximized);
    if (!active.length) return false;
    C.recomputePositions();
    const visible = Math.max(240, viewSize().h - FIT.screenMargin * 2);
    const budget = Math.max(FIT.minHeight, visible / Math.max(0.22, zoom()));
    const colX = (n) => C.positions.get(n.id)?.x ?? n.x;
    const sorted = active.slice().sort((a, b) => colX(a) - colX(b));
    const columns = [];
    for (const n of sorted) { const last = columns[columns.length - 1]; if (last && Math.abs(colX(n) - colX(last[0])) <= FIT.columnTolerance) last.push(n); else columns.push([n]); }
    let changed = false;
    for (const col of columns) {
      const n = col.length, gap = FIT.columnGap * (n - 1);
      const share = Math.max(FIT.minHeight, (budget - gap) / n);
      const contents = col.map((x) => Z.clamp(C.contentHeight(x), FIT.minHeight, FIT.maxHeight));
      const targets = new Array(n).fill(0);
      if (contents.every((c) => c > share + 1)) { for (let i = 0; i < n; i++) targets[i] = share; }
      else {
        let used = gap; const big = [];
        for (let i = 0; i < n; i++) if (contents[i] <= share) { targets[i] = contents[i]; used += contents[i]; }
        for (let i = 0; i < n; i++) if (contents[i] > share) big.push(i);
        if (big.length) { const remain = Math.max(FIT.minHeight * big.length, budget - used), each = remain / big.length; for (const i of big) targets[i] = each; }
      }
      for (let i = 0; i < n; i++) {
        const h = Math.round(Math.min(FIT.maxHeight, Math.max(FIT.minHeight, targets[i])));
        if (Math.abs(col[i].height - h) > 0.5) { col[i].height = h; changed = true; }
      }
    }
    return changed;
  };

  /* ---------------------------------- 视图变换 ---------------------------------- */
  C.applyWorld = () => {
    const w = ws();
    if (!C.world) return;
    C.world.style.transform = `translate(${w.panX || 0}px, ${w.panY || 0}px) scale(${zoom()})`;
  };
  C.applyView = () => { C.applyWorld(); C.syncMinis(); C.drawWires(); C.drawMinimap(); if (Z.refreshToolbar) Z.refreshToolbar(); };

  /* ---------------------------------- 重排 ---------------------------------- */
  C.relayout = (opts = {}) => {
    const w = ws();
    if (!C.world) return;
    C.autoFitCardHeights();
    C.recomputePositions();
    // 清理已删除的卡片
    for (const id of [...Z.Card.els.keys()]) if (!w.nodes.some((n) => n.id === id)) Z.Card.destroy(id);
    for (const n of w.nodes) {
      const el = Z.Card.els.get(n.id) || Z.Card.create(n);
      if (Z.state.maximized === n.id) { C.applyMaxFrame(); continue; }
      if (el.parentElement !== C.cardsLayer) C.cardsLayer.appendChild(el);
      if (n.minimized) { el.style.display = 'none'; continue; }
      el.style.display = '';
      const p = C.positions.get(n.id) || { x: n.x, y: n.y };
      el.style.width = n.width + 'px';
      el.style.height = n.height + 'px';
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
      el.classList.remove('dim');
    }
    C.syncMinis();
    C.applyWorld();
    C.drawWires();
    C.drawMinimap();
    if (Z.updateEmpty) Z.updateEmpty();
    if (Z.refreshToolbar) Z.refreshToolbar();
  };

  /** 只更新尺寸，不重算位置（卡片最大化时窗口尺寸变化用） */
  C.applySizesOnly = () => {
    const w = ws();
    for (const n of w.nodes) {
      if (Z.state.maximized === n.id || n.minimized) continue;
      const el = Z.Card.els.get(n.id); if (!el) continue;
      el.style.width = n.width + 'px'; el.style.height = n.height + 'px';
    }
  };

  /* ---------------------------------- 导线 ---------------------------------- */
  C.drawWires = () => {
    const w = ws();
    if (!C.wires) return;
    const connAlpha = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--conn-alpha')) || 0.9;
    const crisp = w.appearance === 'crisp';
    const minis = C.minis;
    let svg = '';
    const anchorOf = (n) => {
      // 开合动画期间，导线端点跟随卡片的实时动画帧，避免与卡片脱节
      const an = C.anims && C.anims.get(n.id);
      if (an) {
        const el = Z.Card.els.get(n.id);
        if (el) {
          const r = el.getBoundingClientRect(), cr = C.canvas.getBoundingClientRect(), z = zoom();
          return { x: (r.left - cr.left - (w.panX || 0)) / z, y: (r.top - cr.top - (w.panY || 0)) / z, w: r.width / z, h: r.height / z };
        }
      }
      if (n.minimized) { const p = C.positions.get(n.id) || { x: n.x, y: n.y }; return { x: p.x, y: p.y, w: 168, h: 38, mini: true }; }
      const p = C.positions.get(n.id) || { x: n.x, y: n.y };
      return { x: p.x, y: p.y, w: n.width, h: n.height };
    };
    // 父卡片中被打开的目录行 → 该行的实时中心 y（世界坐标）。
    // 用 getBoundingClientRect 相对卡片矩形换算：不受 .card-rows 滚动、offsetParent、画布缩放与开合动画影响。
    // 若该行被滚动或筛选隐藏而不可见，则钳制到行可视区的最近边缘，保证仍有明确指向。
    const rowAnchorY = (parent, pa, child, cache) => {
      const key = (child.archivePath || child.path || '').toLowerCase();
      const ck = parent.id + '|' + key;
      if (cache.has(ck)) return cache.get(ck);
      let res = null;
      const pel = Z.Card.els.get(parent.id);
      const wrap = pel && pel.querySelector('.card-rows');
      const row = pel && pel.querySelector(`.rows > .row[data-path="${cssEsc(child.archivePath || child.path)}"]`);
      if (pel && wrap && row) {
        const cr = pel.getBoundingClientRect();
        const rr = row.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
        if (cr.height > 0 && rr.height > 0) {
          const scale = cr.height / pa.h || 1;                       // 画布缩放 / 动画中的临时比例
          const relY = (rr.top + rr.height / 2 - cr.top) / scale;    // 行中心相对卡片顶部的布局坐标
          const visTop = (wr.top - cr.top) / scale + 7;              // 行可视区（不含滚动条区域）
          const visBottom = (wr.bottom - cr.top) / scale - 7;
          const y = Math.max(Math.min(visTop, pa.h - 10), Math.min(Math.max(visBottom, 48), relY));
          res = { y: pa.y + y, exact: relY >= visTop && relY <= visBottom };
        }
      }
      cache.set(ck, res);
      return res;
    };
    const rowCache = new Map();
    for (const node of w.nodes) {
      if (!node.parentID) continue;
      const parent = w.nodes.find((n) => n.id === node.parentID);
      if (!parent) continue;
      const pa = anchorOf(parent), ca = anchorOf(node);
      let x1, y1, x2, y2, horizontal;
      const pcx = pa.x + pa.w / 2, pcy = pa.y + pa.h / 2, ccx = ca.x + ca.w / 2, ccy = ca.y + ca.h / 2;
      const dx = ccx - pcx, dy = ccy - pcy;
      horizontal = Math.abs(dx) >= Math.abs(dy) * 0.6;
      if (horizontal) {
        horizontal = true;
        if (dx >= 0) { x1 = pa.x + pa.w; x2 = ca.x; } else { x1 = pa.x; x2 = ca.x + ca.w; }
        // 起点：父卡片中该子卡对应目录行的中心（一一对应）；最小化父卡或找不到行时退回卡片中线
        if (pa.mini) { y1 = pcy; }
        else {
          const ra = rowAnchorY(parent, pa, node, rowCache);
          y1 = ra ? ra.y : pa.y + Math.min(pa.h / 2, 26);
        }
        // 终点：子卡标题栏左缘中线（子卡最小化时指向图标中心）
        if (ca.mini) y2 = ccy;
        else if (ca.h < 60) y2 = ccy;
        else y2 = ca.y + Math.min(ca.h / 2, 18);
      } else {
        horizontal = false;
        if (dy >= 0) { y1 = pa.y + pa.h; y2 = ca.y; } else { y1 = pa.y; y2 = ca.y + ca.h; }
        x1 = pcx; x2 = ca.mini ? ccx : ca.x + ca.w / 2;
      }
      const d = horizontal
        ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + (x2 - x1) * 0.5).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - (x2 - x1) * 0.5).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
        : `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 + (y2 - y1) * 0.5).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - (y2 - y1) * 0.5).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const color = Z.branchColor(node);
      svg += `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="${crisp ? connAlpha : Math.min(1, connAlpha)}" stroke-width="${crisp ? 1.9 : 2.3}" stroke-linecap="round"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="${crisp ? 2.6 : 3.2}" fill="${color}" fill-opacity="${connAlpha}"/><circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="${crisp ? 2.6 : 3.2}" fill="${color}" fill-opacity="${connAlpha}"/>`;
    }
    // v2.6+ 选集卡的来源关系：平时不画（只在选中条目时高亮来源卡与来源行）；右键「显示来源关系」时才画细浅虚线
    if (C.sourceShowId) {
      const cn = w.nodes.find((n) => n.id === C.sourceShowId && n.isCollection);
      if (cn) {
        const ca = anchorOf(cn);
        const srcs = new Map();
        for (const it of cn.items || []) { const p = typeof it === 'string' ? it : it.path; for (const n of w.nodes) if (!n.isCollection && !n.isSearchCard && Z.samePath(n.path, Z.dirName(p))) srcs.set(n.id, n); }
        for (const s of srcs.values()) {
          const sa = anchorOf(s);
          const x1 = sa.x + sa.w, y1 = sa.y + Math.min(sa.h - 20, 64), x2 = ca.x, y2 = ca.y + Math.min(ca.h - 20, 64);
          const dash = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + 60).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - 60).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          svg += `<path d="${dash}" fill="none" stroke="currentColor" stroke-opacity="0.32" stroke-width="1.3" stroke-dasharray="4 5" stroke-linecap="round"/>`;
        }
      }
    }
    C.wires.innerHTML = svg;
  };
  function cssEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
  C.animateWires = (ms = 320) => {
    if (C.animating) return;
    C.animating = true;
    const t0 = performance.now();
    const step = () => { C.drawWires(); C.drawMinimap(); if (performance.now() - t0 < ms) requestAnimationFrame(step); else C.animating = false; };
    requestAnimationFrame(step);
  };

  /* ---------------------------------- 小地图 ---------------------------------- */
  C.drawMinimap = () => {
    const cv = document.getElementById('minimap'); if (!cv || !C.canvas) return;
    const w = ws(), dpr = window.devicePixelRatio || 1, W = 200, H = 128;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const vs = viewSize(), z = zoom();
    const vp = { x: -(w.panX || 0) / z, y: -(w.panY || 0) / z, w: vs.w / z, h: vs.h / z };
    let minX = vp.x, minY = vp.y, maxX = vp.x + vp.w, maxY = vp.y + vp.h;
    const rects = [];
    for (const n of w.nodes) {
      const p = C.positions.get(n.id) || { x: n.x, y: n.y };
      const rw = n.minimized ? 150 : n.width, rh = n.minimized ? 38 : n.height;
      if (Z.state.maximized === n.id) continue;
      rects.push({ x: p.x, y: p.y, w: rw, h: rh, c: Z.branchColor(n), mini: n.minimized });
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x + rw); maxY = Math.max(maxY, p.y + rh);
    }
    const pad = 30; minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
    const s = Math.min(W / bw, H / bh), ox = (W - bw * s) / 2 - minX * s, oy = (H - bh * s) / 2 - minY * s;
    C._mm = { s, ox, oy };
    const alpha = w.panX !== undefined ? 0.16 : 0.2;
    ctx.fillStyle = alpha > 0.18 ? 'rgba(69,135,209,.12)' : 'rgba(69,135,209,.10)';
    ctx.strokeStyle = 'rgba(69,135,209,.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(vp.x * s + ox, vp.y * s + oy, vp.w * s, vp.h * s, 3); ctx.fill(); ctx.stroke();
    for (const r of rects) {
      ctx.globalAlpha = r.mini ? 0.45 : 0.78; ctx.fillStyle = r.c;
      ctx.beginPath(); ctx.roundRect(r.x * s + ox, r.y * s + oy, Math.max(2, r.w * s), Math.max(2, r.h * s), 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  };
  function onMinimapDown(e) {
    e.preventDefault(); e.stopPropagation();
    const cv = e.currentTarget; const moveTo = (ev) => {
      const r = cv.getBoundingClientRect(), m = C._mm; if (!m) return;
      const lx = (ev.clientX - r.left - m.ox) / m.s, ly = (ev.clientY - r.top - m.oy) / m.s;
      const vs = viewSize(), w = ws();
      w.panX = vs.w / 2 - lx * zoom(); w.panY = vs.h / 2 - ly * zoom();
      C.applyView();
    };
    moveTo(e);
    const up = () => { window.removeEventListener('pointermove', moveTo); window.removeEventListener('pointerup', up); Z.save(); };
    window.addEventListener('pointermove', moveTo); window.addEventListener('pointerup', up);
  }

  /* ---------------------------------- 缩放 / 平移 ---------------------------------- */
  C.setZoom = (z, cx, cy) => {
    const w = ws(), vs = viewSize();
    z = Z.clamp(z, 0.22, 2.5);
    cx = cx ?? vs.w / 2; cy = cy ?? vs.h / 2;
    const lx = (cx - (w.panX || 0)) / zoom(), ly = (cy - (w.panY || 0)) / zoom();
    w.zoom = z; w.panX = cx - lx * z; w.panY = cy - ly * z;
    C.applyView(); Z.save();
  };
  C.zoomBy = (f, cx, cy) => C.setZoom(zoom() * f, cx, cy);
  function onWheel(e) {
    e.preventDefault();
    const w = ws();
    if (e.ctrlKey || e.metaKey) {
      const rect = C.canvas.getBoundingClientRect();
      const f = Math.exp(-e.deltaY * 0.0016);
      C.setZoom(zoom() * f, e.clientX - rect.left, e.clientY - rect.top);
    } else {
      w.panX = (w.panX || 0) - (e.shiftKey ? e.deltaY : e.deltaX);
      w.panY = (w.panY || 0) - (e.shiftKey ? 0 : e.deltaY);
      C.applyView(); Z.save();
    }
  }

  /* ---------------------------------- 画布空白交互：平移 / 框选 ---------------------------------- */
  function onCanvasPointerDown(e) {
    if (e.button === 2) return;
    const target = e.target;
    const onBlank = target === C.canvas || target === C.world || target === C.cardsLayer || target === C.minisLayer || target === C.wires;
    if (!onBlank) return;
    if (Z.menu) Z.menu.close();
    if (e.button === 1 || (e.button === 0 && !e.shiftKey && !Z.state.selectionMode)) {
      // 平移
      e.preventDefault();
      const w = ws(), sx = e.clientX, sy = e.clientY, px = w.panX || 0, py = w.panY || 0;
      C.canvas.classList.add('panning');
      const move = (ev) => { w.panX = px + ev.clientX - sx; w.panY = py + ev.clientY - sy; C.applyView(); };
      const up = () => { C.canvas.classList.remove('panning'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); Z.save(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      return;
    }
    if (e.button === 0 && (e.shiftKey || Z.state.selectionMode)) {
      e.preventDefault();
      const rect = C.stage.getBoundingClientRect(), rb = document.getElementById('rubber');
      const sx = e.clientX, sy = e.clientY;
      const baseSel = new Set(e.ctrlKey ? Z.state.selectedCards : []);
      rb.style.display = 'block';
      const move = (ev) => {
        const x = Math.min(sx, ev.clientX), y = Math.min(sy, ev.clientY), w = Math.abs(ev.clientX - sx), h = Math.abs(ev.clientY - sy);
        rb.style.left = (x - rect.left) + 'px'; rb.style.top = (y - rect.top) + 'px'; rb.style.width = w + 'px'; rb.style.height = h + 'px';
        const sel = new Set(baseSel);
        for (const n of ws().nodes) {
          if (n.minimized || Z.state.maximized === n.id) continue;
          const p = C.positions.get(n.id) || { x: n.x, y: n.y };
          const a = C.logicalToScreen(p.x, p.y), b = C.logicalToScreen(p.x + n.width, p.y + n.height);
          if (a.x < x + w && b.x > x && a.y < y + h && b.y > y) sel.add(n.id);
        }
        C.setSelectedCards(sel, true);
      };
      const up = () => { rb.style.display = 'none'; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    }
  }
  C.logicalToScreen = (lx, ly) => { const r = C.canvas.getBoundingClientRect(), w = ws(); return { x: r.left + (w.panX || 0) + lx * zoom(), y: r.top + (w.panY || 0) + ly * zoom() }; };
  C.screenToLogical = (sx, sy) => { const r = C.canvas.getBoundingClientRect(), w = ws(); return { x: (sx - r.left - (w.panX || 0)) / zoom(), y: (sy - r.top - (w.panY || 0)) / zoom() }; };

  C.setSelectedCards = (set, silent) => {
    Z.state.selectedCards = new Set(set);
    for (const [id, el] of Z.Card.els) el.classList.toggle('selected', Z.state.selectedCards.has(id) && Z.state.maximized !== id);
    if (Z.refreshToolbar && !silent) Z.refreshToolbar();
  };

  /* ---------------------------------- 卡片拖动 ---------------------------------- */
  C.startCardDrag = (e, id) => {
    e.preventDefault();
    if (Z.menu) Z.menu.close();
    const sel = Z.state.selectedCards;
    if (e.ctrlKey || e.metaKey) { sel.has(id) ? sel.delete(id) : sel.add(id); C.setSelectedCards(sel); }
    else if (!sel.has(id)) C.setSelectedCards(new Set([id]));
    const ids = [...Z.state.selectedCards].filter((x) => Z.node(x) && !Z.node(x).minimized);
    if (!ids.length) return;
    if (Z.state.maximized && ids.includes(Z.state.maximized)) ids.splice(ids.indexOf(Z.state.maximized), 1);
    const w = ws(), z = zoom(), sx = e.clientX, sy = e.clientY;
    const origin = new Map(ids.map((x) => { const n = Z.node(x), p = C.positions.get(x) || { x: n.x, y: n.y }; return [x, { x: p.x, y: p.y }]; }));
    let moved = false;
    const move = (ev) => {
      const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
      if (!moved && Math.hypot(dx * z, dy * z) < 4) return;
      if (!moved) {
        moved = true;
        if (w.layoutMode !== 'manual') { for (const n of w.nodes) { const p = C.positions.get(n.id) || { x: n.x, y: n.y }; n.x = p.x; n.y = p.y; } w.layoutMode = 'manual'; Z.refreshToolbar && Z.refreshToolbar(); }
        for (const x of ids) Z.Card.els.get(x)?.classList.add('dragging');
      }
      for (const x of ids) {
        const n = Z.node(x), o = origin.get(x); if (!n) continue;
        n.x = Math.round(o.x + dx); n.y = Math.round(o.y + dy);
        const el = Z.Card.els.get(x); if (el) el.style.transform = `translate(${n.x}px, ${n.y}px)`;
        C.positions.set(x, { x: n.x, y: n.y });
      }
      C.drawWires(); C.drawMinimap();
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      for (const x of ids) Z.Card.els.get(x)?.classList.remove('dragging');
      if (moved) { Z.save(); C.relayout(); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  /* ---------------------------------- 卡片尺寸 ---------------------------------- */
  C.startCardResize = (e, id) => {
    const n = Z.node(id); if (!n) return;
    const z = zoom(), sx = e.clientX, sy = e.clientY, sw = n.width, sh = n.height;
    const el = Z.Card.els.get(id);
    el.classList.add('no-trans');
    const move = (ev) => {
      n.width = Math.round(Z.clamp(sw + (ev.clientX - sx) / z, 300, 1200));
      n.height = Math.round(Z.clamp(sh + (ev.clientY - sy) / z, 116, 1600));
      if (Math.abs(ev.clientY - sy) > 3) n.autoHeight = false;
      el.style.width = n.width + 'px'; el.style.height = n.height + 'px';
      C.positions.set(id, C.positions.get(id) || { x: n.x, y: n.y });
      C.drawWires(); C.drawMinimap();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); el.classList.remove('no-trans'); Z.save(); C.relayout(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  /* ---------------------------------- 最小化 / 恢复 ---------------------------------- */
  /** v2.6.3：统一缓动过渡（60Hz 浏览器合成动画；系统「减弱动态效果」时直接到位） */
  C.prefersReducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  /** FLIP 过渡：元素已处于最终位置时，从 fromRect（视口坐标）缓动到当前实际矩形 */
  C.flipFrom = (el, fromRect, duration = 240) => {
    if (!el || !fromRect || C.prefersReducedMotion()) return null;
    const to = el.getBoundingClientRect();
    const dx = fromRect.left - to.left, dy = fromRect.top - to.top;
    const sx = to.width ? fromRect.width / to.width : 1, sy = to.height ? fromRect.height / to.height : 1;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) return null;
    try {
      el.classList.add('no-trans');
      const anim = el.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.35 },
        { transform: 'translate(0px, 0px) scale(1, 1)', opacity: 1 },
      ], { duration, easing: 'cubic-bezier(.165,.84,.44,1)' });
      anim.onfinish = anim.oncancel = () => { try { el.classList.remove('no-trans'); C.drawWires(); } catch {} };
      return anim;
    } catch (e) { el.classList.remove('no-trans'); return null; }
  };
  /** 用轻量幽灵克隆在固定定位层上做收起 / 最小化过渡（不改动真实卡片的即时状态） */
  C.makeGhost = (el) => {
    if (!el || !el.isConnected || C.prefersReducedMotion()) return null;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return null;
    const g = el.cloneNode(true);
    g.classList.add('card-ghost'); g.classList.remove('selected', 'maximized', 'dim', 'opening', 'dragging', 'no-trans');
    g.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;transform:none;transform-origin:top left;pointer-events:none;z-index:80;transition:none;`;
    document.body.appendChild(g);
    return g;
  };
  C.animateGhost = (g, toRect, opts = {}) => {
    const duration = opts.duration || 220;
    if (!g || !toRect) return null;
    const r = { left: parseFloat(g.style.left) || 0, top: parseFloat(g.style.top) || 0, width: g.offsetWidth || 1, height: g.offsetHeight || 1 };
    const dx = toRect.left - r.left, dy = toRect.top - r.top;
    const sx = toRect.width / r.width, sy = toRect.height / r.height;
    try {
      const anim = g.animate([
        { transform: 'translate(0px,0px) scale(1,1)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: opts.endOpacity == null ? 0 : opts.endOpacity },
      ], { duration, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      let done = false;
      const kill = () => { if (done) return; done = true; try { g.remove(); } catch {} if (opts.onDone) opts.onDone(); };
      anim.onfinish = kill; anim.oncancel = () => { try { g.remove(); } catch {} };
      setTimeout(kill, duration + 180);
      return anim;
    } catch (e) { try { g.remove(); } catch {} return null; }
  };
  /** v2.6.4：最小化 / 还原的作用范围——「设置 → 画布与快照 → 最小化及还原应用到子卡片」开启时包含分枝上所有后代 */
  C.minimizeTargets = (id) => {
    const w = ws();
    const on = !!(Z.state.collection && Z.state.collection.minimizeIncludesSubcards);
    if (!on) return [id];
    const result = [id], seen = new Set([id]), queue = [id];
    while (queue.length) {
      const cur = queue.shift();
      for (const n of w.nodes) if (n.parentID === cur && !seen.has(n.id)) { seen.add(n.id); result.push(n.id); queue.push(n.id); }
    }
    return result;
  };
  C.minimize = (id) => {
    const n = Z.node(id); if (!n) return;
    if (Z.state.maximized === id) C.restoreMaximized(false);
    // 只作用于尚未最小化的目标（批量最小化所选卡片时，子卡片会被父卡片一并收拢）
    const targets = C.minimizeTargets(id).map((tid) => Z.node(tid)).filter((x) => x && !x.minimized);
    if (!targets.length) return;
    const ghosts = [];
    for (const t of targets) { const el = Z.Card.els.get(t.id); if (el && el.style.display !== 'none') { const g = C.makeGhost(el); if (g) ghosts.push({ g, id: t.id }); } }
    for (const t of targets) { t.minimized = true; const el = Z.Card.els.get(t.id); if (el) el.style.display = 'none'; }
    C.relayout(); Z.Card.refreshOpenedStates(); Z.save();
    for (const { g, id: tid } of ghosts) {
      const mini = C.minis.get(tid);
      if (!mini) continue;
      const mr = mini.getBoundingClientRect();
      // 卡片收拢成一枚小图标：克隆卡片缩向图标位置
      C.animateGhost(g, { left: mr.left, top: mr.top, width: mr.width, height: mr.height }, { duration: 240, endOpacity: 0.25 });
      mini.classList.add('mini-pop'); setTimeout(() => mini.classList.remove('mini-pop'), 280);
    }
    if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
  };
  C.restoreMinimized = (id) => {
    const n = Z.node(id); if (!n || !n.minimized) return;
    const targets = C.minimizeTargets(id).map((tid) => Z.node(tid)).filter((x) => x && x.minimized);
    if (!targets.length) return;
    const fromRect = C.minis.get(id) ? C.minis.get(id).getBoundingClientRect() : null;
    for (const t of targets) {
      t.minimized = false;
      const m = C.minis.get(t.id); if (m) { m.remove(); C.minis.delete(t.id); }
    }
    C.relayout(); Z.Card.refreshOpenedStates(); Z.save();
    const el = Z.Card.els.get(id);
    if (el && fromRect) {
      // 先固定在原卡片坐标上，再从图标位置 FLIP 展开
      C.flipFrom(el, fromRect, 260);
    }
    if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
  };
  C.removeMini = (id) => { const m = C.minis.get(id); if (m) { m.remove(); C.minis.delete(id); } };
  C.syncMinis = () => {
    const w = ws();
    for (const n of w.nodes) {
      if (!n.minimized) { if (C.minis.has(n.id)) { C.minis.get(n.id).remove(); C.minis.delete(n.id); } continue; }
      let m = C.minis.get(n.id);
      if (!m) {
        m = document.createElement('div');
        m.className = 'mini'; m.dataset.id = n.id;
        m.innerHTML = `<span class="mini-dot"></span><span class="mini-title"></span><span class="mini-count"></span><button class="mini-x" title="关闭">${Z.icon('x', 12)}</button>`;
        C.minisLayer.appendChild(m);
        m.addEventListener('click', (e) => { if (e.target.closest('.mini-x')) { Z.closeCard(n.id); } else if (!m._dragged) C.restoreMinimized(n.id); });
        m.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); Z.showCardMenu(e.clientX, e.clientY, n.id); });
        m.addEventListener('pointerdown', (e) => { if (e.button === 0 && !e.target.closest('.mini-x')) C.startMiniDrag(e, n.id); });
        C.minis.set(n.id, m);
      }
      const p = C.positions.get(n.id) || { x: n.x, y: n.y };
      m.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
      m.style.borderColor = Z.hexToRgba(Z.branchColor(n), 0.55);
      m.style.setProperty('--branch-border', Z.hexToRgba(Z.branchColor(n), 0.55));
      m.querySelector('.mini-dot').style.background = Z.branchColor(n);
      m.querySelector('.mini-title').textContent = n.isSearchCard ? '搜索：' + (n.searchQuery || '') : (Z.baseName(n.path) || n.path);
      m.title = n.isSearchCard ? '搜索结果卡片' : n.path;
      const d = Z.state.cardData.get(n.id);
      const cnt = n.isSearchCard ? (Z.search.results[n.id] || []).length : (d ? d.entries.length : 0);
      m.querySelector('.mini-count').textContent = String(cnt);
    }
  };
  C.startMiniDrag = (e, id) => {
    const m = C.minis.get(id), n = Z.node(id); if (!m || !n) return;
    const w = ws(), z = zoom(), sx = e.clientX, sy = e.clientY;
    const p0 = C.positions.get(id) || { x: n.x, y: n.y };
    let moved = false; m._dragged = false;
    const move = (ev) => {
      const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
      if (!moved && Math.hypot(dx * z, dy * z) < 4) return;
      if (!moved) {
        moved = true; m._dragged = true; m.classList.add('dragging');
        if (w.layoutMode !== 'manual') { for (const x of w.nodes) { const pp = C.positions.get(x.id) || { x: x.x, y: x.y }; x.x = pp.x; x.y = pp.y; } w.layoutMode = 'manual'; Z.refreshToolbar && Z.refreshToolbar(); }
      }
      n.x = Math.round(p0.x + dx); n.y = Math.round(p0.y + dy);
      m.style.transform = `translate(${n.x}px, ${n.y}px)`; C.positions.set(id, { x: n.x, y: n.y });
      C.drawWires(); C.drawMinimap();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); m.classList.remove('dragging'); setTimeout(() => { m._dragged = false; }, 30); if (moved) { Z.save(); C.relayout(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  /* ---------------------------------- 最大化 / 恢复 ---------------------------------- */
  C.applyMaxFrame = () => {
    const id = Z.state.maximized; if (!id) return;
    const el = Z.Card.els.get(id); if (!el) return;
    const w = C.stage.clientWidth, h = C.stage.clientHeight, margin = w < 900 ? 20 : 36;
    el.style.width = Math.max(320, w - margin * 2) + 'px';
    el.style.height = Math.max(240, h - margin * 2) + 'px';
    el.style.transform = `translate(${margin}px, ${margin}px)`;
  };
  C.toggleMaximize = (id) => { if (Z.state.maximized === id) C.restoreMaximized(true); else C.maximize(id); };
  C.maximize = (id) => {
    const n = Z.node(id); if (!n) return;
    if (Z.state.maximized) C.restoreMaximized(false);
    if (n.minimized) C.restoreMinimized(id);
    const el = Z.Card.els.get(id); if (!el) return;
    const fromRect = el.getBoundingClientRect();
    Z.state.maximized = id;
    el.classList.add('maximized'); el.classList.remove('no-trans');
    C.maxLayer.appendChild(el);
    C.maxLayer.classList.add('on');
    for (const [oid, oel] of Z.Card.els) if (oid !== id) oel.classList.add('dim');
    C.applyMaxFrame();
    // v2.6.3：从原卡片矩形缓动放大到最大化画框
    if (fromRect && fromRect.width) {
      const anim = C.flipFrom(el, fromRect, 260);
      if (anim) { C.anims.set(id, anim); const done = () => { if (C.anims.get(id) === anim) C.anims.delete(id); C.drawWires(); }; anim.onfinish = done; anim.oncancel = done; }
    }
    requestAnimationFrame(() => { C.drawWires(); C.drawMinimap(); });
    Z.refreshToolbar && Z.refreshToolbar();
  };
  C.restoreMaximized = (animated) => {
    const id = Z.state.maximized; if (!id) return;
    const el = Z.Card.els.get(id);
    const fromRect = el ? el.getBoundingClientRect() : null;
    Z.state.maximized = null;
    C.maxLayer.classList.remove('on');
    for (const oel of Z.Card.els.values()) oel.classList.remove('dim');
    if (el) { el.classList.remove('maximized'); C.cardsLayer.appendChild(el); }
    C.relayout();
    // v2.6.3：从最大化画框缓动收回原卡片位置
    if (animated && el && fromRect && fromRect.width) {
      const anim = C.flipFrom(el, fromRect, 260);
      if (anim) { C.anims.set(id, anim); const done = () => { if (C.anims.get(id) === anim) C.anims.delete(id); C.drawWires(); }; anim.onfinish = done; anim.oncancel = done; }
    }
    Z.refreshToolbar && Z.refreshToolbar();
  };

  /* ---------------------------------- 适配 / 聚焦 / 整理 ---------------------------------- */
  C.boundsOfNodes = () => {
    const w = ws(); let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of w.nodes) {
      if (Z.state.maximized === n.id) continue;
      const p = C.positions.get(n.id) || { x: n.x, y: n.y };
      const rw = n.minimized ? 168 : n.width, rh = n.minimized ? 38 : n.height;
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x + rw); maxY = Math.max(maxY, p.y + rh);
    }
    if (!isFinite(minX)) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  };
  C.fitCanvas = (animate) => {
    const b = C.boundsOfNodes(); if (!b) return;
    const vs = viewSize(), w = ws();
    const z = Z.clamp(Math.min((vs.w - 70) / b.w, (vs.h - 90) / b.h), 0.22, 0.98);
    w.zoom = z; w.panX = (vs.w - b.w * z) / 2 - b.x * z; w.panY = (vs.h - b.h * z) / 2 - b.y * z;
    C.applyView(); Z.save();
  };
  C.focusNode = (id) => {
    const n = Z.node(id); if (!n) return;
    const p = C.positions.get(id) || { x: n.x, y: n.y }, vs = viewSize(), w = ws(), z = zoom();
    const cx = p.x + (n.minimized ? 80 : n.width / 2), cy = p.y + (n.minimized ? 19 : Math.min(n.height, 300) / 2);
    const sx = (w.panX || 0) + cx * z, sy = (w.panY || 0) + cy * z;
    if (sx < 40 || sy < 40 || sx > vs.w - 40 || sy > vs.h - 40) {
      w.panX = vs.w / 2 - cx * z; w.panY = vs.h / 2 - cy * z; C.applyView(); Z.save();
    }
    C.setSelectedCards(new Set([id]));
  };
  C.focusEntry = (path, select) => {
    const w = ws();
    for (const n of w.nodes) {
      if (n.isSearchCard) continue;
      if (Z.samePath(n.path, path)) { C.focusNode(n.id); return true; }
      if (Z.samePath(n.path, Z.dirName(path))) {
        const d = Z.getData(n.id);
        if (select !== false) { d.selected.clear(); d.selected.add(path); d.anchor = path; Z.Card.refreshRowStates(n.id); }
        C.focusNode(n.id);
        const el = Z.Card.els.get(n.id);
        const row = el && el.querySelector(`.row[data-path="${cssEsc(path)}"]`);
        if (row) row.scrollIntoView({ block: 'center' });
        return true;
      }
    }
    return false;
  };
  C.tidyCards = () => {
    const w = ws();
    if (w.layoutMode === 'manual') {
      // 按“向右展开”的规则重新计算坐标，写回手动坐标
      const saveMode = w.layoutMode; w.layoutMode = 'treeRight';
      const before = new Map(w.nodes.map((n) => [n.id, n.pinned]));
      w.nodes.forEach((n) => { n.pinned = false; });
      C.autoFitCardHeights(); C.recomputePositions();
      for (const n of w.nodes) { const p = C.positions.get(n.id); n.x = p.x; n.y = p.y; }
      w.nodes.forEach((n) => { n.pinned = before.get(n.id); });
      w.layoutMode = saveMode;
    }
    C.relayout();
    C.fitCanvas();
    Z.toast('已整理画布', 'ok', 1400);
    Z.save();
  };

  /* ---------------------------------- 打开动画（复刻 addNode：新卡从父卡右缘长出来） ---------------------------------- */
  C.anims = C.anims || new Map();
  /** v2.4+ 新卡完整可见：纯平移校正（不缩放、不改布局坐标）。opts.full 时保证整张卡片落在可视区内 */
  C.revealNodeIfOutside = (id, opts = {}) => {
    const n = Z.node(id); if (!n) return false;
    const p = C.positions.get(id) || { x: n.x, y: n.y }, vs = viewSize(), w = ws(), z = zoom();
    const panX0 = w.panX || 0, panY0 = w.panY || 0;
    const sx = p.x * z + panX0, sy = p.y * z + panY0;
    const sw = (n.minimized ? 168 : n.width) * z, sh = (n.minimized ? 38 : n.height) * z;
    let panX = panX0, panY = panY0;
    if (opts.full) {
      const M = 28;
      if (sw > vs.w - M * 2) panX = M - sx;                      // 比视口还宽：贴左对齐
      else if (sx < M) panX += M - sx; else if (sx + sw > vs.w - M) panX -= (sx + sw) - (vs.w - M);
      if (sh > vs.h - M * 2) panY = M - sy;
      else if (sy < M) panY += M - sy; else if (sy + sh > vs.h - M) panY -= (sy + sh) - (vs.h - M);
      if (panX === panX0 && panY === panY0) return false;
      w.panX = Math.round(panX); w.panY = Math.round(panY); C.applyView(); Z.save();
      return true;
    }
    // 旧行为：完全不可见时才平移
    if (sx < vs.w && sx + sw > 0 && sy < vs.h && sy + sh > 0) return false;
    if (sx < 32) panX += 32 - sx; else if (sx + sw > vs.w - 32) panX -= (sx + sw) - (vs.w - 32);
    if (sy < 32) panY += 32 - sy; else if (sy + sh > vs.h - 32) panY -= (sy + sh) - (vs.h - 32);
    w.panX = panX; w.panY = panY; C.applyView(); Z.save();
    return true;
  };
  /** 为新卡寻找一个不与现有卡片重叠的竖直位置：最右列右侧 +40pt，向下找第一个空位（v2.5 手动排布避让） */
  C.findFreeSpot = (width, height) => {
    const w = ws();
    let maxRight = -Infinity;
    for (const n of w.nodes) { const p = C.positions.get(n.id) || { x: n.x, y: n.y }; maxRight = Math.max(maxRight, p.x + (n.minimized ? 168 : n.width)); }
    const x = isFinite(maxRight) ? maxRight + 40 : 60;
    const rects = w.nodes.map((n) => { const p = C.positions.get(n.id) || { x: n.x, y: n.y }; return { x: p.x, y: p.y, w: n.minimized ? 168 : n.width, h: n.minimized ? 38 : n.height }; });
    let y = 60;
    for (let guard = 0; guard < 200; guard++) {
      const hit = rects.find((r) => x < r.x + r.w + 16 && x + width + 16 > r.x && y < r.y + r.h + 12 && y + height + 12 > r.y);
      if (!hit) break;
      y = hit.y + hit.h + 20;
    }
    return { x: Math.round(x), y: Math.round(y) };
  };
  C.animateOpen = (id, parent, duration = 300, onDone) => {
    const el = Z.Card.els.get(id), n = Z.node(id); if (!el || !n) { if (onDone) { try { onDone(); } catch {} } return; }
    if (C.prefersReducedMotion && C.prefersReducedMotion()) { if (onDone) { try { onDone(); } catch {} } return; }
    const p = C.positions.get(id) || { x: 0, y: 0 };
    const W = n.width, H = n.height;
    // 起点：子卡自父卡右缘（标题下方）以小矩形长出；根卡从目标中心出现
    let from;
    if (parent) {
      const pp = C.positions.get(parent.id) || { x: parent.x, y: parent.y };
      from = { x: pp.x + parent.width - 6, y: Math.min(pp.y + parent.height - 40, pp.y + 48), w: 28, h: 36 };
    } else {
      from = { x: p.x + W / 2 - 14, y: p.y + H / 2 - 14, w: 28, h: 28 };
    }
    try {
      el.classList.add('no-trans');
      const anim = el.animate([
        { transform: `translate(${from.x}px, ${from.y}px)`, width: from.w + 'px', height: from.h + 'px', opacity: 0 },
        { transform: `translate(${p.x}px, ${p.y}px)`, width: W + 'px', height: H + 'px', opacity: 1 },
      ], { duration, easing: 'cubic-bezier(.165,.84,.44,1)', fill: 'both' });
      C.anims.set(id, anim);
      let finished = false;
      const finish = (cancelAnim) => {
        if (finished) return; finished = true;
        clearTimeout(timer);
        if (C.anims.get(id) === anim) C.anims.delete(id);
        if (cancelAnim) { try { anim.cancel(); } catch {} }
        el.classList.remove('no-trans');
        C.drawWires();
        // v2.6.3：先原地展开，完全展开后再平移画布带入视野（由调用方在回调里做纯平移校正）
        if (onDone) { try { onDone(); } catch (e) { console.warn(e); } }
      };
      // 兜底：即使窗口被遮挡、渲染帧暂停（动画时间线不推进），到点也强制落在最终帧
      const timer = setTimeout(() => finish(true), duration + 150);
      // 动画结束必须 cancel 掉：否则 fill 会一直以结束帧覆盖之后 relayout/自动高度写入的行内样式
      anim.onfinish = () => finish(true);
      anim.oncancel = () => finish(false);
    } catch (e) { el.classList.remove('no-trans'); if (onDone) { try { onDone(); } catch {} } }
    C.animateWires(duration + 60);
  };

  /* ---------------------------------- 卡片内文件拖放（自定义指针拖拽，含落点预览胶囊 / 安全确认 / 待放置 / 废纸篓胶囊 / 选集） ---------------------------------- */
  C.prepareFileDrag = (e, nodeId, path) => {
    const sx = e.clientX, sy = e.clientY;
    let ghost = null, dragPaths = null, srcNodeId = nodeId, lastTarget = null, started = false, fromCollection = false;
    const move = (ev) => {
      if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (started) { update(ev); return; }
      started = true;
      const node = Z.node(nodeId);
      if (!node) return finish();
      const d = Z.getData(nodeId);
      const selPaths = d.selected.has(path) ? [...d.selected] : [path];
      fromCollection = !!node.isCollection;
      dragPaths = selPaths.map((p) => ({ p, ent: Z.Card.entryFor(node, p) })).filter((x) => x.ent).map((x) => ({ path: x.p, name: x.ent.name, isDir: x.ent.isDir, size: x.ent.size, mtime: x.ent.mtime }));
      if (!dragPaths.length) return finish();
      ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.innerHTML = `${Z.icon(fromCollection ? 'collection' : 'copy', 15)}<span></span>`;
      document.body.appendChild(ghost);
      e.currentTarget && e.currentTarget.querySelectorAll('.row.sel').forEach((r) => r.classList.add('dragging-src'));
      Z.showDragCapsules && Z.showDragCapsules(true);
      update(ev);
    };
    const hitTest = (ev) => {
      const els = document.elementsFromPoint(ev.clientX, ev.clientY);
      for (const el of els) {
        if (el === ghost || !el.closest) continue;
        const tc = el.closest('.trash-capsule'); if (tc) return { type: 'trash', hl: tc };
        const sc = el.closest('.staging-capsule'); if (sc) return { type: 'staging', hl: sc };
      }
      for (const el of els) {
        if (el === ghost || !el.closest || el.closest('#drop-capsule')) continue;
        const c = el.closest('.card');
        if (c && Z.node(c.dataset.id)) {
          const tn = Z.node(c.dataset.id);
          if (tn.isCollection) return { type: 'collection', node: tn, hl: c };
          if (el.classList && el.classList.contains('row')) return { type: 'dir', node: tn, row: el, hl: el };
          return { type: 'dir', node: tn, row: null, hl: c };
        }
      }
      return null;
    };
    const clearHl = () => { if (lastTarget) { lastTarget.classList.remove('drop-hint', 'drop-card', 'hot'); lastTarget = null; } };
    const update = (ev) => {
      ghost.style.left = ev.clientX + 14 + 'px'; ghost.style.top = ev.clientY + 16 + 'px';
      const copying = !!ev.ctrlKey;
      const N = dragPaths.length;
      const what = N > 1 ? N + ' 个项目' : dragPaths[0].name;
      ghost.querySelector('span').textContent = (copying ? '复制 ' : fromCollection ? '引用 ' : '移动 ') + what;
      clearHl();
      const t = hitTest(ev);
      if (!t) { Z.showDropCapsule(ev, '', 'none'); return; }
      if (t.type === 'trash') {
        if (copying) { Z.showDropCapsule(ev, '复制时不能拖入废纸篓', 'warn'); return; }
        t.hl.classList.add('hot'); lastTarget = t.hl; lastTarget._drop = t;
        Z.showDropCapsule(ev, `移到废纸篓：${N > 1 ? N + ' 个项目' : dragPaths[0].name}（松手后确认）`, 'danger');
        return;
      }
      if (t.type === 'staging') {
        t.hl.classList.add('hot'); lastTarget = t.hl; lastTarget._drop = t;
        Z.showDropCapsule(ev, `加入待放置：${N > 1 ? N + ' 个项目' : dragPaths[0].name}`, 'ok');
        return;
      }
      if (t.type === 'collection') {
        if (fromCollection && Z.samePath(srcNodeId, t.node.id) && srcNodeId === t.node.id) { Z.showDropCapsule(ev, '', 'none'); return; }
        t.hl.classList.add('drop-card'); lastTarget = t.hl; lastTarget._drop = t;
        Z.showDropCapsule(ev, `将 ${N} 项加入选集“${t.node.name}”（仅引用）`, 'ok');
        return;
      }
      const targetNode = t.node;
      if (targetNode.archivePath) { Z.showDropCapsule(ev, '压缩包卡片来自只读缓存，不能作为落点', 'warn'); return; }
      if (targetNode.isSearchCard) { Z.showDropCapsule(ev, '搜索结果卡片是只读列表，不能作为落点', 'warn'); return; }
      let destDir = targetNode.path, hl = t.hl;
      if (t.row) {
        const ent = Z.Card.entryFor(targetNode, t.row.dataset.path);
        if (ent && ent.isDir) destDir = ent.path; else { Z.showDropCapsule(ev, `移动到「${Z.baseName(targetNode.path)}」`, copying ? 'ok' : 'ok'); return; }
      }
      // 不允许拖入自身或子目录
      for (const dp of dragPaths) if (Z.isSubPath(destDir, dp.path)) { Z.showDropCapsule(ev, '不能移动到自身或其子目录', 'warn'); return; }
      const srcDir = Z.dirName(dragPaths[0].path);
      if (!fromCollection && Z.samePath(destDir, srcDir) && Z.samePath(srcDir, Z.node(srcNodeId)?.path || targetNode.path)) { Z.showDropCapsule(ev, '', 'none'); return; }
      const risk = Z.dropRisk ? Z.dropRisk(destDir) : null;
      hl.classList.add(hl === t.row ? 'drop-hint' : 'drop-card');
      lastTarget = hl; lastTarget._drop = Object.assign({ destDir }, t);
      Z.showDropCapsule(ev, (risk ? '⚠ ' : '') + (copying ? '复制到「' : '移动到「') + (Z.baseName(destDir) || destDir) + '」' + (risk ? ' · 系统目录，需确认' : ''), risk ? 'warn' : 'ok');
    };
    const finish = async () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', finish);
      if (ghost) ghost.remove();
      document.querySelectorAll('.dragging-src').forEach((r) => r.classList.remove('dragging-src'));
      Z.showDragCapsules && Z.showDragCapsules(false);
      Z.showDropCapsule && Z.showDropCapsule(null, '', 'none');
      const drop = lastTarget && lastTarget._drop ? lastTarget._drop : null;
      clearHl();
      if (!started || !drop || !dragPaths) return;
      const paths = dragPaths.map((x) => x.path);
      const N = dragPaths.length;
      const copying = e.ctrlKey || window.__dragCopy;
      if (drop.type === 'trash') {
        const names = dragPaths.slice(0, 5).map((x) => x.name).join('、') + (N > 5 ? ` 等 ${N} 项` : '');
        const ok = await Z.confirm({ title: '移到回收站', message: `将把以下 ${N} 个项目移到枝格回收站：`, detail: names + '\n可在侧栏「回收站」还原，或按 Ctrl+Z 撤销。', okText: '移到回收站', danger: true });
        if (ok) await Z.ops.trash(paths);
        return;
      }
      if (drop.type === 'staging') { await Z.stagingAdd(paths, dragPaths); return; }
      if (drop.type === 'collection') { Z.collectionAddItems(drop.node, dragPaths, { fromCollection }); return; }
      if (drop.type === 'dir' && drop.destDir) {
        const risk = Z.dropRisk ? Z.dropRisk(drop.destDir) : null;
        if (risk) {
          const ok = await Z.confirm({ title: copying ? '确认复制' : '确认移动', message: '注意：目标是系统目录，移动或改动其中的文件可能影响系统或其他应用，请确认后再继续。', detail: drop.destDir, okText: copying ? '仍要复制' : '仍要移动', danger: true });
          if (!ok) return;
        }
        if (copying) Z.ops.copy(paths, drop.destDir); else Z.ops.move(paths, drop.destDir);
      }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', finish);
  };

  /* ---------------------------------- 从资源管理器拖入（含待放置 / 废纸篓胶囊 / 选集） ---------------------------------- */
  async function onOSDrop(e) {
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files].map((f) => { try { return api.pathForFile(f); } catch { return null; } }).filter(Boolean);
    if (!files.length) return;
    // 落在某张卡片的目录行上 → 移入/复制到该目录（先检查废纸篓 / 待放置 / 选集胶囊与卡片）
    const els = document.elementsFromPoint(e.clientX, e.clientY);
    if (els.some((el) => el.closest && el.closest('.trash-capsule'))) {
      const names = files.slice(0, 5).map((p) => Z.baseName(p)).join('、') + (files.length > 5 ? ` 等 ${files.length} 项` : '');
      const ok = await Z.confirm({ title: '移到回收站', message: `将把以下 ${files.length} 个项目移到枝格回收站：`, detail: names + '\n可在侧栏「回收站」还原，或按 Ctrl+Z 撤销。', okText: '移到回收站', danger: true });
      if (ok) await Z.ops.trash(files);
      return;
    }
    if (els.some((el) => el.closest && el.closest('.staging-capsule'))) {
      const items = [];
      for (const p of files) { const st = await api.stat(p); items.push({ path: p, name: Z.baseName(p), isDir: !!(st.ok && st.isDir), size: st.ok ? st.size : null, mtime: st.ok ? st.mtime : 0 }); }
      await Z.stagingAdd(files, items);
      return;
    }
    let cardEl = null, rowEl = null;
    for (const el of els) { const c = el.closest && el.closest('.card'); if (c && Z.node(c.dataset.id)) { cardEl = c; if (el.classList.contains('row')) rowEl = el; break; } }
    if (cardEl) {
      const tn = Z.node(cardEl.dataset.id);
      if (tn.isCollection) {
        const items = [];
        for (const p of files) { const st = await api.stat(p); items.push({ path: p, name: Z.baseName(p), isDir: !!(st.ok && st.isDir), size: st.ok ? st.size : null, mtime: st.ok ? st.mtime : 0 }); }
        Z.collectionAddItems(tn, items);
        return;
      }
      if (tn.archivePath || tn.isSearchCard) { Z.toast('压缩包卡片 / 搜索结果卡片是只读的，不能作为落点', 'err'); return; }
      let dest = tn.path;
      if (rowEl) { const ent = Z.Card.entryFor(tn, rowEl.dataset.path); if (ent && ent.isDir) dest = ent.path; }
      if (files.every((p) => Z.isSubPath(dest, p))) { Z.toast('不能移动到自身或其子目录', 'err'); return; }
      const copying = !!e.ctrlKey;
      const risk = Z.dropRisk ? Z.dropRisk(dest) : null;
      if (risk) { const ok = await Z.confirm({ title: copying ? '确认复制' : '确认移动', message: '注意：目标是系统目录，移动或改动其中的文件可能影响系统或其他应用，请确认后再继续。', detail: dest, okText: copying ? '仍要复制' : '仍要移动', danger: true }); if (!ok) return; }
      if (copying) await Z.ops.copy(files, dest); else await Z.ops.move(files, dest);
      return;
    }
    // 落在空白画布 → 目录作为新卡片打开；文件加入待放置
    for (const p of files) {
      const st = await api.stat(p);
      if (st.ok && st.isDir) await Z.openRoot(p, { focus: false });
    }
    C.fitCanvas(); Z.save();
  }
})();