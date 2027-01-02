// v2.7.0 对齐 macOS 原版：目录卡片最大化时托出为独立窗口（类 Finder：快捷按钮栏、状态栏、预览面板、窗口内目录导航）
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;
  const st = Z.state;
  const C = Z.Canvas;

  const origMaximize = C.maximize;
  const origRestoreMaximized = C.restoreMaximized;
  const origToggleMaximize = C.toggleMaximize;

  const hexFromCss = (v, fb) => {
    const s = String(v || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('');
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
    if (m) return '#' + [m[1], m[2], m[3]].map((x) => Math.max(0, Math.min(255, Math.round(Number(x)))).toString(16).padStart(2, '0')).join('');
    return fb || '#000000';
  };

  /** 独立窗口需要的主窗口状态：撤销/重做可用性与名称、隐藏文件开关、主题外观 */
  function childState() {
    const w = Z.ws() || {};
    const col = st.collection || {};
    return {
      canUndo: st.undoStack.length > 0, canRedo: st.redoStack.length > 0,
      undoLabel: Z.undoLabel(), redoLabel: Z.redoLabel(),
      showHidden: !!Z.showHidden(), fontSize: col.fontSize || 11,
      workspace: { theme: w.theme || 'system', appearance: w.appearance || 'classic', cardPalette: w.cardPalette || 'paper' },
    };
  }
  function overlayColors() {
    const cs = getComputedStyle(document.documentElement);
    return {
      color: hexFromCss(cs.getPropertyValue('--card-header'), '#ffffff'),
      symbolColor: hexFromCss(cs.getPropertyValue('--fg'), '#222222'),
      height: 40,
    };
  }
  const defaultOpen = async (payload) => {
    try { return await api.standaloneOpen(payload); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  };

  /** 把目录卡片托出为独立窗口：主窗口隐藏，独立窗口从卡片位置适配尺寸弹出；关闭窗口即还原回画布 */
  async function openCardAsStandalone(n) {
    if (!n) return false;
    const w = Z.ws(); if (!w) return false;
    if (n.minimized) C.restoreMinimized(n.id);
    if (st.maximized) origRestoreMaximized.call(C, false);
    Z.Canvas.setSelectedCards(new Set([n.id]));
    Z.Card.refreshOpenedStates();
    const el = Z.Card.els.get(n.id);
    const r = el ? el.getBoundingClientRect() : { left: 60, top: 60, width: 456, height: 360 };
    const color = Z.paletteColor(n.colorIndex || 0);
    const cs = getComputedStyle(document.documentElement);
    const payload = {
      title: Z.baseName(n.path) || n.path,
      cardRect: { x: r.left, y: r.top, width: r.width, height: r.height },
      overlay: overlayColors(),
      backgroundColor: hexFromCss(cs.getPropertyValue('--card'), '#ffffff'),
      init: {
        path: n.path, name: Z.baseName(n.path) || n.path, color,
        state: childState(), debugPreview: !!Z.v270._debugPreview,
      },
    };
    st.standaloneNodeId = n.id;
    st.standaloneColor = color;
    const res = await Z.v270.openStandalone(payload);
    if (!res || res.ok === false) {
      st.standaloneNodeId = null;
      Z.Canvas.relayout(); Z.Card.refreshOpenedStates();
      Z.toast('无法打开独立窗口：' + ((res && res.error) || ''), 'err', 3200);
      return false;
    }
    return true;
  }

  /** 独立窗口已关闭 / 请求关闭：清掉状态并让画布回到原位（卡片模型路径与坐标从未改变） */
  function restoreAfterStandalone() {
    if (!st.standaloneNodeId) return;
    st.standaloneNodeId = null; st.standaloneColor = null;
    Z.Canvas.relayout(); Z.Card.refreshOpenedStates();
    Z.save(); Z.refreshToolbar && Z.refreshToolbar(); Z.refreshSidebar && Z.refreshSidebar();
    if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
  }
  function closeStandalone() {
    if (!st.standaloneNodeId) return;
    if (Z.v270._stubMode) { restoreAfterStandalone(); return; }
    try { api.standaloneClose(); } catch {}
  }

  /** 独立窗口快捷按钮栏命令：撤销/重做走主窗口统一撤销栈；隐藏文件切换与主窗口共用工作区设置 */
  async function handleCommand(cmd) {
    try {
      if (cmd === 'undo' || cmd === 'redo') {
        Z._lastToastMsg = null;
        try { await (cmd === 'undo' ? Z.doUndo() : Z.doRedo()); } catch (e) {}
        const t = Z._lastToastMsg;
        return { state: childState(), changed: true, message: t && t.kind === 'err' ? t.text : '' };
      }
      if (cmd === 'toggleHidden') {
        Z.toggleHiddenFiles();
        return { state: childState(), changed: true, message: '' };
      }
      if (cmd === 'state') return { state: childState(), changed: false };
      return { state: childState(), changed: false };
    } catch (e) { return { state: childState(), changed: false, message: String((e && e.message) || e) }; }
  }

  /** 设置 → 画布与快照：「最大化时托出为独立窗口」；关闭时若正处于独立窗口，先还原回画布 */
  function setStandaloneMaximizeEnabled(on) {
    st.collection.standaloneMaximizeEnabled = !!on;
    Z.save();
    if (!on && st.standaloneNodeId) closeStandalone();
  }

  C.maximize = function (id) {
    const n = Z.node(id);
    const enabled = !st.collection || st.collection.standaloneMaximizeEnabled !== false;
    // 仅普通目录卡片托出为独立窗口；搜索卡、压缩包卡、选集卡始终画布内最大化
    if (enabled && n && !n.isSearchCard && !n.isCollection && !n.archivePath) {
      Z.v270.openCardAsStandalone(n);
      return;
    }
    return origMaximize.call(C, id);
  };
  C.restoreMaximized = function (animated) {
    if (st.standaloneNodeId) { closeStandalone(); return; }
    return origRestoreMaximized.call(C, animated);
  };

  Z.v270 = {
    childState, handleCommand, openCardAsStandalone, closeStandalone, restoreAfterStandalone,
    setStandaloneMaximizeEnabled,
    openStandalone: defaultOpen,
    _stubMode: false, _debugPreview: false,
    _orig: { maximize: origMaximize, restoreMaximized: origRestoreMaximized, toggleMaximize: origToggleMaximize },
  };

  if (api && api.onStandaloneClosed) api.onStandaloneClosed(() => { try { restoreAfterStandalone(); } catch (e) { console.warn(e); } });
})();
