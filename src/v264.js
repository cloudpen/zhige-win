// v2.6.4：状态栏路径分段点击定位、工具栏撤销/重做按钮长按或右键查看「最近操作」
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;

  const norm = (p) => String(p || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');
  const isRoot = (p) => /^[a-z]:$/i.test(norm(p));
  const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
  const join = (a, b) => (a.endsWith('\\') ? a + b : a + '\\' + b);

  /**
   * 目标目录到 endFolder 的逐级目录链（含两端）。
   * endFolderHint：当前显示路径对应的目录（调用方已确认 displayed 是目录时直接传入；未传则把 displayed 当作文件取所在目录）。
   * target 为根，或 endFolder 位于 target 之下时才逐级生成，否则只定位 target。
   */
  Z.pathDirectoryChain = (target, displayedFull, endFolderHint) => {
    const t = norm(target); if (!t) return [];
    const shown = norm(endFolderHint || displayedFull);
    let endFolder = norm(endFolderHint) || (Z.dirName(shown) || shown);
    if (!same(endFolder, t) && !norm(endFolder).toLowerCase().startsWith(t.toLowerCase() + '\\')) endFolder = '';
    if (!endFolder || same(endFolder, t)) return [t];
    const chain = []; let cur = endFolder;
    for (let i = 0; i < 64; i++) {
      chain.push(cur);
      if (same(cur, t)) break;
      const up = Z.dirName(cur);
      if (!up || same(up, cur)) break;
      cur = up;
    }
    if (!same(chain[chain.length - 1], t)) return [t];
    return chain.reverse();
  };

  /** v2.6.4：点击状态栏路径分段 → 在画布上定位该目录；沿当前显示路径逐级展开缺失的卡片，并聚焦、还原最小化卡片 */
  Z.focusPathSegment = async (segmentPath, displayedFull) => {
    if (!segmentPath) return;
    const stt = await api.stat(segmentPath);
    if (!stt || !stt.ok || !stt.isDir) return;              // 分段是文件或已不存在：仅支持定位目录
    const w = Z.ws(); if (!w) return;
    if (Z.state.maximized) Z.Canvas.restoreMaximized(true);
    // displayed 可能是文件（选中文件时）：存在且为目录才作为 endFolder；否则取其所在目录（再不行就只定位 target）
    let hint = '';
    if (displayedFull) {
      const ds = await api.stat(displayedFull);
      hint = ds && ds.ok && ds.isDir ? displayedFull : (Z.dirName(displayedFull) || '');
      if (hint && !same(hint, segmentPath) && !norm(hint).toLowerCase().startsWith(norm(segmentPath).toLowerCase() + '\\')) hint = '';
    }
    const chain = Z.pathDirectoryChain(segmentPath, displayedFull, hint);
    let targetID = null, prevNode = null;
    for (let i = 0; i < chain.length; i++) {
      const p = chain[i];
      const isTarget = same(p, segmentPath);
      // 已在画布上的目录卡（含最小化的）：直接复用为下一级的父卡片
      let node = w.nodes.find((n) => !n.isSearchCard && !n.isCollection && !n.archivePath && Z.samePath(n.path, p));
      if (!node) {
        const st = await api.stat(p);
        if (!st || !st.ok || !st.isDir) { if (isTarget) return; break; }
        if (prevNode && Z.node(prevNode.id)) {
          node = await Z.openChild(prevNode, p, { reveal: false });
        } else {
          const nn = Z.newNode(p, null, (w.branchStart || 0) + (w.nodes.filter((n) => !n.parentID).length % 16));
          nn.colorIndex = nn.colorIndex % 16;
          w.nodes.push(nn);
          Z.Canvas.relayout();
          await Z.loadNode(nn, { quiet: true });
          Z.Card.refreshOpenedStates(); Z.Canvas.relayout();
          node = nn;
        }
        if (!node) break;
      }
      prevNode = node;
      if (isTarget) targetID = node.id;       // 记录目标，但继续沿显示路径补全其下级目录
    }
    if (!targetID || !Z.node(targetID)) return;
    const tnode = Z.node(targetID);
    if (tnode.minimized) Z.Canvas.restoreMinimized(targetID);
    Z.Canvas.relayout();
    Z.Canvas.focusNode(targetID);
    if (Z.Canvas.revealNodeIfOutside) Z.Canvas.revealNodeIfOutside(targetID, { full: false });
    Z.save(); Z.refreshSidebar && Z.refreshSidebar();
    Z.Card.refreshOpenedStates();
    if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
  };

  /* ------------------------------ 撤销 / 重做按钮：长按或右键查看最近操作 ------------------------------ */
  function showHistory(kind) {
    const isUndo = kind === 'undo';
    const btn = document.getElementById(isUndo ? 'tb-undo' : 'tb-redo');
    const list = (isUndo ? Z.undoHistory() : Z.redoHistory()).slice(0, 10);
    const items = [{ label: '最近操作', icon: isUndo ? 'undo' : 'redo', disabled: true }];
    if (!list.length) {
      items.push({ label: isUndo ? '暂无可撤销的操作' : '暂无可重做的操作', disabled: true });
    } else {
      for (const it of list) {
        items.push({
          label: it.label,
          action: async () => {
            const entries = isUndo ? await Z.undoDownTo(it.index) : await Z.redoDownTo(it.index);
            if (!entries || !entries.length) return;
            if (isUndo) Z.toast(`已撤销 ${entries.length} 步：${it.label}`, 'ok');
            else Z.toast(`已重做 ${entries.length} 步：${it.label}`, 'ok');
          },
        });
      }
      items.push({ sep: true });
      items.push({ label: isUndo ? '点击某项，撤销该操作及其后的全部操作' : '点击某项，重做该操作及其后的全部操作', disabled: true });
    }
    if (btn) { const r = btn.getBoundingClientRect(); Z.menu.show(r.left, r.bottom + 4, items); }
  }
  function bindHold(btn, kind) {
    if (!btn) return;
    let timer = 0;
    const clear = () => { clearTimeout(timer); timer = 0; btn.classList.remove('tb-pressing'); };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btn.disabled) return;
      clear();
      btn.classList.add('tb-pressing');
      timer = setTimeout(() => {
        timer = 0; btn.classList.remove('tb-pressing');
        btn._suppressClick = true; setTimeout(() => { btn._suppressClick = false; }, 400);
        showHistory(kind);
      }, 450);
    });
    btn.addEventListener('pointerup', clear);
    btn.addEventListener('pointerleave', clear);
    btn.addEventListener('pointercancel', clear);
    btn.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!btn.disabled) showHistory(kind); });
  }

  function init() {
    // 状态栏路径分段点击（事件委托：路径内容每次刷新都会重绘）
    document.addEventListener('click', (e) => {
      const seg = e.target.closest && e.target.closest('.sbar-seg.clickable');
      if (!seg) return;
      e.preventDefault(); e.stopPropagation();
      const info = (Z.StatusBar && Z.StatusBar._info) || {};
      Z.focusPathSegment(seg.dataset.path, info.displayPath || info.fullPath || '');
    });
    // 工具栏在 boot() 中异步构建，等按钮出现后再绑定（只绑一次）
    const waitBtns = () => {
      const u = document.getElementById('tb-undo'), r = document.getElementById('tb-redo');
      if (!u || !r) { setTimeout(waitBtns, 50); return; }
      bindHold(u, 'undo'); bindHold(r, 'redo');
    };
    waitBtns();
  }
  Z.v264 = { init, showHistory };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
  else setTimeout(init, 0);
})();
