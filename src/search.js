// 全文检索：搜索面板、结果列表、可固定的搜索结果卡片
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;

  const S = (Z.search = { results: {}, running: {}, tasks: {}, panel: null, open: false, hits: [], sel: -1, lastQuery: '', lastRoots: [], lastContent: false, lastScope: 'canvas' });

  const SCOPE_LABELS = { canvas: '当前画布已打开的文件夹', home: '主目录', pc: '此电脑（全部磁盘）', desktop: '桌面', documents: '文档', downloads: '下载' };

  S.init = () => {
    const p = document.createElement('div');
    p.id = 'search-panel';
    p.innerHTML = `
      <div class="sp-row1">
        <input class="sp-input" type="text" placeholder="输入关键词后回车检索，例如：报告 ext:pdf　kind:image　size:>10MB" spellcheck="false">
        <button class="sp-btn sp-content" title="同时检索文件内容（含内容检索）">${Z.icon('documents', 18)}</button>
        <button class="sp-btn sp-close" title="关闭（Esc）">${Z.icon('x', 18)}</button>
      </div>
      <div class="sp-row2">
        <span>范围</span><select class="sp-scope">${Object.entries(SCOPE_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <span style="margin-left:auto">按 <span class="kbd">Enter</span> 开始检索</span>
      </div>
      <div class="sp-status"><span class="sp-count">尚未检索</span><span class="grow"></span><button class="btn small sp-pin" title="把当前结果固定为画布上的一张卡片">${Z.icon('pin', 13)} 固定为卡片</button></div>
      <div class="sp-results"></div>
      <div class="sp-hint">支持：<code>ext:pdf</code> <code>kind:image|doc|media|archive|code|folder</code> <code>size:&gt;10MB</code> <code>dm:&gt;2025-01-01</code> <code>"完整短语"</code>；多个词为“且”关系。双击结果打开；右键可「把当前检索结果固定为画布卡片」或快速查看。点右上「固定为卡片」后，结果会成为画布上一张可移动、可双击打开、可刷新重检的独立搜索卡片。</div>`;
    document.body.appendChild(p);
    S.panel = p;
    const input = p.querySelector('.sp-input'), results = p.querySelector('.sp-results');
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); S.start(input.value.trim()); }
      else if (e.key === 'Escape') { e.preventDefault(); S.close(); }
      else if (e.key === 'ArrowDown' && S.hits.length) { e.preventDefault(); S.select(Math.min(S.hits.length - 1, S.sel + 1)); if (!input.value) return; }
      else if (e.key === 'ArrowUp' && S.hits.length) { e.preventDefault(); S.select(Math.max(0, S.sel - 1)); }
    });
    p.querySelector('.sp-content').addEventListener('click', () => { const b = p.querySelector('.sp-content'); b.classList.toggle('on'); b.title = b.classList.contains('on') ? '含内容检索：已开启' : '同时检索文件内容（含内容检索）'; });
    p.querySelector('.sp-close').addEventListener('click', () => S.close());
    p.querySelector('.sp-pin').addEventListener('click', () => S.pinAsCard());
    results.addEventListener('click', (e) => { const row = e.target.closest('.sp-hit'); if (row) S.select(Number(row.dataset.i)); });
    results.addEventListener('dblclick', (e) => { const row = e.target.closest('.sp-hit'); if (row) { const h = S.hits[Number(row.dataset.i)]; S.close(); S.openHit(h); } });
    results.addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.sp-hit'); if (!row) return;
      e.preventDefault(); S.select(Number(row.dataset.i));
      const h = S.hits[S.sel];
      Z.menu.show(e.clientX, e.clientY, [
        { label: h.isDir ? '在画布中展开' : '打开并定位到卡片', icon: 'folderOpen', action: () => { S.close(); S.openHit(h); } },
        { label: '快速查看', icon: 'eye', action: () => Z.quicklook.show(S.hits, S.sel) },
        { sep: true },
        { label: '把当前检索结果固定为画布卡片', icon: 'pin', action: () => S.pinAsCard() },
        { label: '在资源管理器中显示', icon: 'external', action: () => api.reveal(h.path) },
        { sep: true },
        { label: '复制完整路径', icon: 'copy', action: () => Z.copyText(h.path) },
        { label: '属性', icon: 'info', action: () => Z.openProperties(h.path) },
      ]);
    });
    document.addEventListener('pointerdown', (e) => { if (S.open && !p.contains(e.target) && !e.target.closest('#tb-search') && !e.target.closest('.menu')) S.close(); }, true);

    api.onSearchBatch(({ taskId, hits }) => {
      const t = S.tasks[taskId]; if (!t) return;
      if (t.type === 'panel') { S.hits.push(...hits); S.appendHits(hits); S.updateStatus(); }
      else { const arr = S.results[t.nodeId] || (S.results[t.nodeId] = []); arr.push(...hits); const n = Z.node(t.nodeId); if (n) { S.fitCardHeight(n); Z.Card.renderHead(n); Z.Card.renderRows(n); Z.Canvas.relayout(); } }
    });
    api.onSearchDone(({ taskId, hits, total, truncated, visited, elapsed, cancelled }) => {
      const t = S.tasks[taskId]; if (!t) return; delete S.tasks[taskId];
      if (t.type === 'panel') {
        S.hits = hits; S.sel = hits.length ? 0 : -1; S.renderHits(); S.updateStatus({ total, truncated, elapsed, visited, cancelled });
        S.running = false;
      } else {
        S.results[t.nodeId] = hits; S.running[t.nodeId] = false;
        const n = Z.node(t.nodeId); if (n) { S.fitCardHeight(n); Z.Card.render(n); Z.Canvas.relayout(); Z.save(); }
      }
    });
  };

  S.openPanel = (anchorEl) => {
    const p = S.panel; p.classList.add('on'); S.open = true;
    const r = anchorEl ? anchorEl.getBoundingClientRect() : { left: window.innerWidth / 2 - 320, bottom: 84 };
    p.style.left = Math.max(8, Math.min(window.innerWidth - 648, r.left - 120)) + 'px';
    p.style.top = Math.min(window.innerHeight - 420, r.bottom + 6) + 'px';
    const input = p.querySelector('.sp-input'); input.focus(); input.select();
  };
  S.close = () => { S.panel.classList.remove('on'); S.open = false; };
  S.toggle = (anchorEl) => { if (S.open) S.close(); else S.openPanel(anchorEl); };

  S.rootsFor = async (scope) => {
    const info = Z.state.info;
    if (scope === 'canvas') {
      const roots = [...new Set(Z.ws().nodes.filter((n) => !n.isSearchCard).map((n) => n.path))];
      return roots.length ? roots : [info.home];
    }
    if (scope === 'home') return [info.home];
    if (scope === 'pc') return info.drives.map((d) => d.root);
    if (scope === 'desktop') return [info.special.desktop];
    if (scope === 'documents') return [info.special.documents];
    if (scope === 'downloads') return [info.special.downloads];
    return [info.home];
  };

  S.start = async (query) => {
    if (!query) { S.panel.querySelector('.sp-input').focus(); return; }
    for (const [id, t] of Object.entries(S.tasks)) if (t.type === 'panel') { api.searchCancel(id); delete S.tasks[id]; }
    const p = S.panel;
    const scope = p.querySelector('.sp-scope').value, includeContent = p.querySelector('.sp-content').classList.contains('on');
    const roots = await S.rootsFor(scope);
    S.lastQuery = query; S.lastRoots = roots; S.lastContent = includeContent; S.lastScope = scope;
    S.hits = []; S.sel = -1; S.running = true;
    p.querySelector('.sp-results').innerHTML = ''; p.querySelector('.sp-results').classList.add('on');
    S.updateStatus({ searching: true });
    const taskId = 'p:' + Z.uid(); S.tasks[taskId] = { type: 'panel' };
    S._taskId = taskId;
    api.searchStart(taskId, { query, roots, includeContent });
  };

  S.updateStatus = (info = {}) => {
    const p = S.panel, el = p.querySelector('.sp-count'), pin = p.querySelector('.sp-pin');
    // 「固定为卡片」始终可见可用：即使结果还在流式返回或尚未回车，也可按当前查询把结果固定成画布卡片
    pin.style.display = ''; pin.disabled = false;
    if (info.searching) { el.textContent = '正在检索…'; return; }
    if (info.total !== undefined) {
      let txt = `找到 ${info.total} 项${info.truncated ? '（结果过多，仅显示前若干项）' : ''} · 用时 ${(info.elapsed / 1000).toFixed(2)} 秒 · 扫描 ${info.visited} 个条目`;
      if (info.cancelled) txt = '检索已取消，' + txt;
      el.textContent = txt;
    } else if (S.running) el.textContent = `正在检索… 已找到 ${S.hits.length} 项`;
  };

  S.hitHtml = (h, i) => {
    const marks = (s) => { let out = Z.esc(s); for (const term of S.lastQuery.toLowerCase().split(/\s+/).filter((t) => t && !t.includes(':'))) { out = out.replace(new RegExp('(' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>'); } return out; };
    return `<div class="sp-hit ${i === S.sel ? 'sel' : ''}" data-i="${i}">${Z.fileIcon(h.name, h.isDir, false)}<div class="hit-main"><div class="hit-name">${marks(h.name)}${h.matchedInContent ? ' <span class="sr-badge">内容命中</span>' : ''}</div><div class="hit-path">${Z.esc(Z.dirName(h.path))}${h.snippet ? '　·　…' + Z.esc(h.snippet) + '…' : ''}</div></div><div class="hit-meta">${h.isDir ? '文件夹' : Z.fmtSize(h.size)}<br>${Z.fmtDate(h.mtime)}</div></div>`;
  };
  S.renderHits = () => { const r = S.panel.querySelector('.sp-results'); r.innerHTML = S.hits.map((h, i) => S.hitHtml(h, i)).join('') || '<div class="rows-msg">没有找到匹配的文件。可以尝试更换关键词，或在工具栏开启「含内容检索」。</div>'; };
  S.appendHits = (hits) => {
    const r = S.panel.querySelector('.sp-results');
    if (!r.querySelector('.sp-hit')) r.innerHTML = '';
    const start = S.hits.length - hits.length;
    r.insertAdjacentHTML('beforeend', hits.map((h, k) => S.hitHtml(h, start + k)).join(''));
    if (S.sel < 0 && S.hits.length) { S.sel = 0; r.querySelector('.sp-hit')?.classList.add('sel'); }
  };
  S.select = (i) => {
    S.sel = i; const r = S.panel.querySelector('.sp-results');
    r.querySelectorAll('.sp-hit').forEach((row, k) => row.classList.toggle('sel', k === i));
    const row = r.querySelector(`.sp-hit[data-i="${i}"]`); row && row.scrollIntoView({ block: 'nearest' });
  };

  S.openHit = (hit) => {
    if (!hit) return;
    if (hit.isDir) {
      const existing = Z.ws().nodes.find((n) => !n.isSearchCard && Z.samePath(n.path, hit.path));
      if (existing) { if (existing.minimized) Z.Canvas.restoreMinimized(existing.id); Z.Canvas.focusNode(existing.id); return; }
      Z.openRoot(hit.path);
      return;
    }
    // 若父目录已经在画布上，定位并选中；否则打开文件
    const found = Z.Canvas.focusEntry(hit.path);
    if (!found) api.open(hit.path);
    else { const row = document.querySelector(`.card .row.sel`); row && row.scrollIntoView({ block: 'center' }); }
  };

  S.pinAsCard = async () => {
    const p = S.panel;
    const typed = p.querySelector('.sp-input').value.trim();
    const query = typed || S.lastQuery;
    if (!query) { Z.toast('请先输入检索关键词并检索', 'err'); p.querySelector('.sp-input').focus(); return null; }
    const ws = Z.ws();
    // 查询与上次检索一致时沿用当时的范围与根目录，否则按面板当前范围现算
    const same = query === S.lastQuery && S.lastRoots && S.lastRoots.length;
    const scope = same ? S.lastScope : p.querySelector('.sp-scope').value;
    const includeContent = same ? !!S.lastContent : p.querySelector('.sp-content').classList.contains('on');
    const roots = same ? S.lastRoots.slice() : await S.rootsFor(scope);
    if (Z.state.maximized) Z.Canvas.toggleMaximize(Z.state.maximized);
    // 新分支色（照 CanvasView.addSearchCard）
    const used = new Set(ws.nodes.map((n) => n.colorIndex));
    let colorIndex = ws.nodes.length % 16; for (let k = 0; k < 16; k++) if (!used.has(k)) { colorIndex = k; break; }
    // 以当前可见区域为基准找一个不重叠的位置
    const z = ws.zoom || 1;
    let ox = Math.round(-(ws.panX || 0) / z + 72), oy = Math.round(-(ws.panY || 0) / z + 64);
    for (let k = 0; k < 24; k++) {
      // 与现有卡片矩形两两不相交（留 24 间距），否则右下错开继续找
      const overlaps = ws.nodes.some((o) => {
        const q = Z.Canvas.positions.get(o.id) || { x: o.x, y: o.y };
        const ow = o.width || 456, oh = o.minimized ? 38 : (o.height || 360);
        return !(ox + 520 + 24 <= q.x || q.x + ow + 24 <= ox || oy + 480 + 24 <= q.y || q.y + oh + 24 <= oy);
      });
      if (!overlaps) break; ox += 48; oy += 48;
    }
    // 独立卡片：无父子关系、置顶固定、不随自动排布移动（复刻 addSearchCard: pinned = true）
    const node = Z.newNode('search:' + query, null, colorIndex, {
      isSearchCard: true, pinned: true, searchQuery: query, searchScope: scope, searchRoots: roots, includeContent,
      autoHeight: true, width: 520, height: 480, x: ox, y: oy,
    });
    ws.nodes.push(node);
    S.results[node.id] = []; S.running[node.id] = true;
    Z.Card.create(node); Z.Card.render(node);
    Z.Canvas.relayout();
    await S.runForCard(node);
    Z.Canvas.relayout();
    Z.Canvas.animateOpen(node.id, null, 300, () => { if (Z.node(node.id)) Z.Canvas.revealNodeIfOutside(node.id, { full: true }); });
    Z.Canvas.setSelectedCards(new Set([node.id]));
    Z.save(); Z.refreshSidebar && Z.refreshSidebar(); Z.updateEmpty && Z.updateEmpty();
    S.close();
    Z.toast('已把检索结果固定为画布卡片「' + query + '」，可继续筛选、排序与双击打开', 'ok');
    return node;
  };

  /** 搜索卡片随结果数量自动收放高度（用户手动拖动过大小则不再自动改） */
  S.fitCardHeight = (node) => {
    if (!node || !node.isSearchCard || node.autoHeight === false) return;
    const h = Math.max(180, Math.min(680, Math.round(Z.Canvas.contentHeight(node) + 6)));
    if (Math.abs((node.height || 0) - h) > 0.5) node.height = h;
  };

  S.runForCard = async (node, force) => {
    const taskId = 'c:' + node.id + ':' + Date.now();
    S.results[node.id] = []; S.running[node.id] = true; S.tasks[taskId] = { type: 'card', nodeId: node.id };
    Z.Card.renderHead(node); Z.Card.renderRows(node);
    api.searchStart(taskId, { query: node.searchQuery || '', roots: node.searchRoots || [], includeContent: !!node.includeContent, maxResults: 2000 });
  };
})();