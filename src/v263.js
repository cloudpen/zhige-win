// v2.6.3 对齐 macOS 原版：底部状态栏、行首复选框多选、卡片便签浮动抽屉、相关命令入口与数据迁移
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;
  const st = Z.state;

  /* ============================================================ 0. 行首复选框多选（设置 → 通用） ============================================================ */
  Z.checkboxEnabled = () => { const c = st.collection; return !c || c.checkboxSelection !== false; };
  Z.rerenderAllRows = () => { const w = Z.ws && Z.ws(); if (!w) return; for (const n of w.nodes) Z.Card.renderRows(n); };

  /* ============================================================ 1. 底部状态栏（复刻 StatusBarView.swift / StatusBarSummary） ============================================================ */
  const SB = (Z.StatusBar = { el: null, progress: null, lastFullPath: '', sizeCache: new Map(), sizePending: new Set(), _clearTimer: 0 });

  SB.pad2 = (x) => String(x).padStart(2, '0');
  SB.fmtZhDate = (ms) => {
    const d = new Date(ms || 0), now = new Date();
    const hm = `${SB.pad2(d.getHours())}:${SB.pad2(d.getMinutes())}`;
    return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}月${d.getDate()}日 ${hm}` : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  };
  SB.typeDesc = (name, isDir) => {
    if (isDir) return '文件夹';
    const ext = Z.extOf(name || '');
    return ext ? `${ext.toUpperCase()} 文件` : '文件';
  };
  SB.selectionText = (entries) => {
    if (!entries || !entries.length) return '';
    if (entries.length === 1) {
      const e = entries[0]; const parts = [];
      if (!e.isDir) parts.push(Z.fmtSize(e.size || 0));
      parts.push(SB.typeDesc(e.name, e.isDir));
      if (e.mtime) parts.push(SB.fmtZhDate(e.mtime));
      return parts.join(' · ');
    }
    const n = entries.length;
    if (n <= 200) {
      let total = 0, dirs = 0;
      for (const e of entries) { if (e.isDir) { dirs++; continue; } total += (e.size || 0); }
      if (dirs === 0) return `已选 ${n} 项 · 合计 ${Z.fmtSize(total)}`;
      if (dirs > 0) return `已选 ${n} 项 · 含 ${dirs} 个文件夹`;
    }
    return `已选 ${n} 项`;
  };
  SB.folderText = (count, sizeBytes) => {
    let text = count === 0 ? '空文件夹' : `共 ${count} 项`;
    if (sizeBytes != null) text += ' · 占用 ' + Z.fmtSize(sizeBytes);
    return text;
  };
  SB.crumbs = (p) => {
    const std = String(p || '').replace(/\//g, '\\');
    const m = /^([A-Za-z]):\\(.*)$/.exec(std);
    if (!m) return [std];
    const info = st.info || {};
    const d = (info.drives || []).find((x) => String(x.letter).toUpperCase() === m[1].toUpperCase());
    const label = d ? ((d.label ? d.label + ' ' : '') + (d.letter === 'C' ? '本地磁盘 (C:)' : `磁盘 (${d.letter}:)`)) : (m[1].toUpperCase() + ':\\');
    const rest = m[2].split('\\').filter(Boolean);
    return [label, ...rest];
  };
  SB.sizeOf = (path) => {
    if (SB.sizeCache.has(path)) return SB.sizeCache.get(path);
    if (!SB.sizePending.has(path)) {
      SB.sizePending.add(path);
      api.dirSize(path).then((n) => {
        if (SB.sizeCache.size > 300) SB.sizeCache.delete(SB.sizeCache.keys().next().value);
        SB.sizeCache.set(path, typeof n === 'number' ? n : (n && n.size) || 0);
      }).catch(() => SB.sizeCache.set(path, 0)).finally(() => { SB.sizePending.delete(path); SB.refresh(); });
    }
    return null;
  };

  SB.focusedNode = () => {
    const w = Z.ws && Z.ws(); if (!w) return null;
    if (Z.state.maximized) { const n = Z.node(Z.state.maximized); if (n) return n; }
    let id = null;
    if (st.selectedCards.size === 1) id = [...st.selectedCards][0];
    else if (st.focusNodeId && Z.node(st.focusNodeId)) id = st.focusNodeId;
    if (id) { const n = Z.node(id); if (n && !n.minimized) return n; }
    return w.nodes.find((n) => !n.minimized && Z.Card.els.has(n.id)) || null;
  };
  SB.computePath = () => {
    const n = SB.focusedNode();
    if (!n) return null;
    if (n.isCollection) {
      const d = Z.getData(n.id);
      const sel = [...d.selected].map((p) => Z.Card.entryFor(n, p)).filter(Boolean);
      if (sel.length === 1) {
        const e = sel[0];
        return { crumbs: SB.crumbs(e.path), componentPaths: SB.componentPaths(e.path, SB.crumbs(e.path)), displayPath: e.path, trailing: e.missing ? '原位置已失效' : '', fullPath: e.path, stats: e.missing ? '' : SB.selectionText([e]) };
      }
      return { crumbs: ['虚拟选集', `${n.name || '选集'} · ${(n.items || []).length} 项`], componentPaths: [], displayPath: null, trailing: '', fullPath: `虚拟选集：${n.name || '选集'}`, stats: '' };
    }
    const d = Z.getData(n.id);
    const sel = [...d.selected].map((p) => Z.Card.entryFor(n, p)).filter(Boolean);
    if (sel.length >= 1) {
      return { crumbs: SB.crumbs(sel[0].path), componentPaths: SB.componentPaths(sel[0].path, SB.crumbs(sel[0].path)), displayPath: sel[0].path, trailing: sel.length > 1 ? `等 ${sel.length - 1} 项` : '', fullPath: sel[0].path, stats: SB.selectionText(sel) };
    }
    if (n.isSearchCard) {
      return { crumbs: ['搜索结果', n.searchQuery || ''], componentPaths: [], displayPath: null, trailing: '', fullPath: `搜索结果：${n.searchQuery || ''}`, stats: '' };
    }
    if (n.archivePath) return { crumbs: SB.crumbs(n.archivePath), componentPaths: SB.componentPaths(n.archivePath, SB.crumbs(n.archivePath)), displayPath: n.archivePath, trailing: '', fullPath: n.archivePath, stats: '' };
    const total = d.entries.filter((e) => !e.hidden || d.includeHidden || Z.showHidden()).length;
    const size = SB.sizeOf(n.path);
    const cr = SB.crumbs(n.path);
    return { crumbs: cr, componentPaths: SB.componentPaths(n.path, cr), displayPath: n.path, trailing: '', fullPath: n.path, stats: SB.folderText(total, size) };
  };
  /** v2.6.4：面包屑各分段对应的磁盘路径（与 crumbs 一一对应；虚拟路径或对不上时为空串），供点击定位 */
  SB.componentPaths = (displayPath, components) => {
    const empty = Array.from({ length: (components || []).length }, () => '');
    if (!displayPath) return empty;
    const std = String(displayPath).replace(/\//g, '\\').replace(/\\+$/, '');
    const m = /^([A-Za-z]):\\(.*)$/.exec(std);
    if (!m) return empty;
    const result = [m[1].toUpperCase() + ':\\'];
    let cur = result[0];
    const parts = m[2].split('\\').filter(Boolean);
    for (const p of parts) { cur = cur.endsWith('\\') ? cur + p : cur + '\\' + p; result.push(cur); }
    if (result.length !== (components || []).length) return empty;
    return result;
  };
  SB.renderLeft = (info) => {
    const el = SB.el; if (!el) return;
    const pathEl = el.querySelector('.sbar-path'); if (!pathEl) return;
    if (!info || !info.crumbs || !info.crumbs.length) { pathEl.innerHTML = ''; return; }
    const cps = info.componentPaths || [];
    pathEl.innerHTML = info.crumbs.map((c, i) => {
      const last = i === info.crumbs.length - 1;
      const p = cps[i] || '';
      const seg = p
        ? `<span class="sbar-seg clickable${last ? ' sbar-last' : ''}" data-path="${Z.esc(p)}" title="点击定位到该目录：${Z.esc(p)}">${Z.esc(c)}</span>`
        : `<span class="${last ? 'sbar-last' : ''}">${Z.esc(c)}</span>`;
      return (i > 0 ? '<span class="sbar-sep">&gt;</span>' : '') + seg;
    }).join('') + (info.trailing ? `<span class="sbar-tag">${Z.esc(info.trailing)}</span>` : '');
    pathEl.title = info.fullPath || '';
  };
  SB.renderRight = () => {
    const el = SB.el; if (!el) return;
    const stats = el.querySelector('.sbar-stats'), bar = el.querySelector('.sbar-bar');
    if (!stats || !bar) return;
    const p = SB.progress;
    if (p) {
      stats.textContent = p.text || '';
      stats.classList.add('progress');
      stats.title = p.text || '';
      bar.style.display = '';
      bar.classList.toggle('indet', p.fraction == null);
      bar.firstElementChild.style.width = p.fraction == null ? '' : Math.round(Z.clamp(p.fraction, 0, 1) * 100) + '%';
    } else {
      const info = SB._info || {};
      stats.textContent = info.stats || '';
      stats.classList.remove('progress');
      stats.title = info.stats || '';
      bar.style.display = 'none';
    }
  };
  SB.refresh = () => {
    const col = st.collection, el = SB.el; if (!col || !el) return;
    const on = col.statusBarVisible !== false;
    el.classList.toggle('hidden', !on);
    document.body.classList.toggle('statusbar-hidden', !on);
    if (!on) return;
    const info = SB.computePath();
    SB._info = info || {};
    SB.lastFullPath = (info && info.fullPath) || '';
    SB.renderLeft(info);
    SB.renderRight();
  };
  SB.setVisible = (on) => {
    const col = st.collection; if (!col) return;
    col.statusBarVisible = on !== false; Z.save(); SB.refresh(); Z.refreshToolbar && Z.refreshToolbar();
  };
  SB.toggle = () => { SB.setVisible(!(st.collection && st.collection.statusBarVisible !== false)); Z.toast('状态栏：' + (st.collection.statusBarVisible !== false ? '显示' : '隐藏')); };

  /* ---- 文件操作逐项进度（ops 为整批 IPC，这里按条目数推进阶段进度并在完成后显示结果提示） ---- */
  SB.begin = (verb, doneVerb, paths, opts = {}) => {
    const list = paths || []; const total = list.length || 1;
    const single = list.length === 1 ? (Z.baseName(list[0]) || list[0]) : '';
    clearTimeout(SB._clearTimer);
    const prog = { text: single ? `${verb}“${single}”…` : `${verb} ${total} 项…`, fraction: list.length <= 1 ? null : 0.04, indet: list.length <= 1, verb, doneVerb, opts, list };
    SB.progress = prog; SB.refresh();
    let step = 0;
    const tick = setInterval(() => {
      if (SB.progress !== prog) { clearInterval(tick); return; }
      if (list.length <= 1) return;
      step = Math.min(total - 1, step + 1);
      prog.fraction = Math.max(0.04, step / total);
      prog.text = `${verb} ${step}/${total} 项`;
      SB.renderRight();
    }, 160);
    let done = false;
    return {
      progress: prog,
      finish: (result, failed) => {
        if (done) return; done = true; clearInterval(tick);
        if (SB.progress === prog) SB.progress = null;
        let ok = total, fail = 0, msg = '';
        let res = result;
        if (res && res.__skip) { SB.refresh(); return; }
        if (opts.assumeOk && !failed) { ok = total; fail = 0; }
        else if (Array.isArray(res)) {
          ok = res.filter((r) => r && r.dst && !r.error && !r.skipped).length;
          fail = res.filter((r) => r && r.error).length;
          if (Array.isArray(result) && result.length && ok === 0 && fail === 0) { SB.refresh(); return; } // 全部跳过：已在目标位置
        } else if (res && typeof res === 'object' && 'ok' in res) {
          if (res.ok === false) { ok = 0; fail = 1; } else { ok = 1; fail = 0; }
          if (res.ok === false && res.error) { SB.refresh(); return; } // 失败原因由 toast 显示
        } else if (res === false || res === null || res === undefined) {
          if (failed) { ok = 0; fail = total; } else if (!opts.quietResult) { ok = 0; fail = 0; }
        }
        if (failed && fail === 0 && ok === total && !opts.assumeOk) { ok = 0; fail = total; }
        if (ok === 0 && fail === 0) { SB.refresh(); return; }
        if (opts.doneSingle && single && ok === 1) msg = opts.doneSingle(single, res);
        else if (single && ok === 1 && fail === 0) msg = `${doneVerb}“${single}”`;
        else if (single && fail === 1) msg = `${doneVerb}失败：“${single}”`;
        else { msg = `${doneVerb} ${ok} 项` + (fail ? `，${fail} 项失败` : ''); }
        SB.progress = { text: msg, fraction: null, indet: false, transient: true };
        SB.refresh();
        SB._clearTimer = setTimeout(() => { if (SB.progress && SB.progress.transient) { SB.progress = null; SB.refresh(); } }, 2200);
      },
    };
  };

  /* ============================================================ 2. 卡片便签浮动抽屉（复刻 CardNotesDrawer.swift） ============================================================ */
  const DR = (Z.NotesDrawer = { el: null, open: false, filter: 'all', query: '', editing: null, exists: new Map(), probing: new Set(), _saveTimer: 0 });
  DR.stateLabel = (s) => s === 'canvas' ? '画布中' : s === 'minimized' ? '已最小化' : s === 'invalid' ? '路径已失效' : '未打开';
  DR.stateClass = (s) => s === 'canvas' ? 'on' : s === 'minimized' ? 'min' : s === 'invalid' ? 'invalid' : '';
  DR.probe = (path) => {
    if (DR.exists.has(path)) return DR.exists.get(path);
    if (!DR.probing.has(path)) {
      DR.probing.add(path);
      api.stat(path).then((r) => DR.exists.set(path, !!(r && r.ok && r.isDir))).catch(() => DR.exists.set(path, false)).finally(() => { DR.probing.delete(path); if (DR.open) DR.refresh(false); });
    }
    return true;
  };
  DR.build = () => {
    const w = Z.ws(); const out = []; const invalidKeys = [];
    for (const [key, note] of Object.entries(w.cardNotes || {})) {
      const text = (note && note.text) || '', colorHex = (note && note.colorHex) || '', updatedAt = (note && note.updatedAt) || 0;
      if (key.startsWith('collection:')) {
        const id = key.slice('collection:'.length);
        const col = w.nodes.find((n) => n.isCollection && n.id === id);
        if (!col) { invalidKeys.push(key); continue; }
        out.push({ key, text, colorHex, updatedAt, title: col.name || '选集', detail: `选集 · ${(col.items || []).length} 个文件`, path: null, isCollection: true, state: col.minimized ? 'minimized' : 'canvas', accent: colorHex || Z.branchColor(col) });
      } else {
        const node = w.nodes.find((n) => !n.isSearchCard && !n.isCollection && Z.samePath(n.path, key));
        const exists = DR.exists.has(key) ? DR.exists.get(key) : DR.probe(key);
        if (exists === false) invalidKeys.push(key);
        const state = !exists ? 'invalid' : node ? (node.minimized ? 'minimized' : 'canvas') : 'notOpen';
        out.push({ key, text, colorHex, updatedAt, title: Z.baseName(key) || key, detail: key, path: key, isCollection: false, state, accent: colorHex || Z.paletteColor(node ? node.colorIndex : 0) });
      }
    }
    out.sort((a, b) => {
      if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
      const ao = a.state === 'canvas' || a.state === 'minimized', bo = b.state === 'canvas' || b.state === 'minimized';
      if (ao !== bo) return ao ? -1 : 1;
      return a.title.localeCompare(b.title, 'zh-CN');
    });
    return { entries: out, invalidKeys };
  };
  DR.filtered = (entries) => {
    const q = DR.query.trim().toLowerCase();
    return entries.filter((e) => {
      if (DR.filter === 'canvas' && !(e.state === 'canvas' || e.state === 'minimized')) return false;
      if (DR.filter === 'notOpen' && e.state !== 'notOpen') return false;
      if (DR.filter === 'invalid' && e.state !== 'invalid') return false;
      if (!q) return true;
      return (e.text || '').toLowerCase().includes(q) || (e.title || '').toLowerCase().includes(q) || (e.detail || '').toLowerCase().includes(q) || !!(e.path && e.path.toLowerCase().includes(q));
    });
  };
  DR.rowHtml = (e) => {
    const editing = DR.editing && DR.editing.key === e.key;
    const selText = e.text && e.text.trim() ? e.text : (e.colorHex ? '（仅标记色，点击添加文字…）' : '（仅标记色，点击添加文字…）');
    const empty = !(e.text && e.text.trim());
    const body = editing
      ? `<textarea class="nd-edit" spellcheck="false" placeholder="写点什么…（输入即自动保存）">${Z.esc(e.text || '')}</textarea>`
      : `<div class="nd-text ${empty ? 'placeholder' : ''}" data-act="edit" title="点击便签文字直接编辑">${Z.esc(selText)}</div>`;
    return `<div class="nd-row ${editing ? 'editing' : ''}" data-key="${Z.esc(e.key)}">
      <div class="nd-r1"><span class="nd-dot" style="background:${Z.esc(e.accent)}"></span><span class="nd-rtitle" title="${Z.esc(e.title)}">${Z.esc(e.title)}</span><span class="nd-state ${DR.stateClass(e.state)}">${DR.stateLabel(e.state)}</span>
        <span class="nd-acts"><button class="nd-btn" data-act="locate" title="定位到画布上的对应卡片">定位</button><button class="nd-btn danger" data-act="clear" title="清除这条便签">清除</button></span></div>
      <div class="nd-path" title="${Z.esc(e.detail)}">${Z.esc(e.detail)}</div>
      ${body}
    </div>`;
  };
  DR.refresh = (force) => {
    const el = DR.el; if (!el) return;
    if (force) DR.exists.clear();
    const col = st.collection; if (!col || !Z.ws()) return;
    const { entries, invalidKeys } = DR.build();
    DR._entries = entries; DR._invalid = invalidKeys;
    // 头部与工具条只在首次或结构变化时重建；输入框与下拉保持焦点
    if (!el.dataset.built) {
      el.innerHTML = `<div class="nd-head"><span class="nd-title">${Z.icon('note', 16)}<span>卡片便签</span></span><span class="nd-count"></span><button class="nd-x" title="关闭（Esc）">${Z.icon('x', 14)}</button></div>
        <div class="nd-tools"><input class="nd-search" type="text" placeholder="搜索便签、卡片或路径" spellcheck="false"><select class="nd-filter" title="按状态筛选"><option value="all">全部</option><option value="canvas">画布中</option><option value="notOpen">未打开</option><option value="invalid">已失效</option></select></div>
        <div class="nd-list"></div>
        <div class="nd-foot"><span class="nd-hint">点击便签文字直接编辑 · 定位后抽屉保持打开</span><button class="nd-clear-invalid" style="display:none"></button></div>`;
      el.dataset.built = '1';
      el.querySelector('.nd-x').addEventListener('click', () => DR.setOpen(false));
      const s = el.querySelector('.nd-search');
      s.addEventListener('input', () => { DR.query = s.value; DR.refresh(false); });
      s.addEventListener('pointerdown', (e) => e.stopPropagation());
      const f = el.querySelector('.nd-filter');
      f.addEventListener('change', () => { DR.filter = f.value; DR.refresh(false); });
      const list = el.querySelector('.nd-list');
      list.addEventListener('click', (ev) => {
        const act = ev.target.closest('[data-act]'); if (!act) return;
        const row = act.closest('.nd-row'); if (!row) return;
        const key = row.dataset.key; const a = act.dataset.act;
        if (a === 'edit') { DR.startEdit(key); }
        else if (a === 'locate') { DR.locate(key); }
        else if (a === 'clear') { DR.clearKey(key); }
      });
      list.addEventListener('contextmenu', (ev) => {
        const row = ev.target.closest('.nd-row'); if (!row) return;
        ev.preventDefault(); ev.stopPropagation();
        const key = row.dataset.key; const e = (DR._entries || []).find((x) => x.key === key);
        Z.menu.show(ev.clientX, ev.clientY, [
          { label: '定位卡片', icon: 'fit', action: () => DR.locate(key) },
          { label: '复制便签文字', icon: 'copy', action: () => Z.copyText((e && e.text) || '') },
          ...(e && e.path ? [{ label: '复制路径', icon: 'path', action: () => Z.copyText(e.path) }] : []),
          { sep: true },
          { label: '清除', icon: 'trash', danger: true, action: () => DR.clearKey(key) },
        ]);
      });
      el.querySelector('.nd-clear-invalid').addEventListener('click', () => DR.clearInvalid());
    }
    el.querySelector('.nd-count').textContent = `共 ${entries.length} 条`;
    const filterEl = el.querySelector('.nd-filter'); if (filterEl && filterEl.value !== DR.filter) filterEl.value = DR.filter;
    const searchEl = el.querySelector('.nd-search'); if (searchEl && searchEl.value !== DR.query) searchEl.value = DR.query;
    const btn = el.querySelector('.nd-clear-invalid');
    btn.style.display = invalidKeys.length ? '' : 'none';
    btn.textContent = `清除失效便签（${invalidKeys.length}）`;
    // 正在编辑某条便签时不重建列表（避免输入中断），由结束编辑时再刷新
    if (DR.editing) { const ta = el.querySelector('.nd-edit'); if (ta && document.activeElement === ta) return; }
    const list = DR.filtered(entries);
    const listEl = el.querySelector('.nd-list');
    if (!list.length) listEl.innerHTML = `<div class="nd-empty">${entries.length ? '没有匹配的便签' : '当前工作区还没有卡片便签<br><span style="font-size:.88em;opacity:.85">点击卡片标题栏的便签按钮，或右键卡片「便签…」即可添加</span>'}</div>`;
    else listEl.innerHTML = list.map((e) => DR.rowHtml(e)).join('');
    DR.showEditing();
  };
  DR.showEditing = () => {
    if (!DR.editing || !DR.el) return;
    const ta = DR.el.querySelector('.nd-edit'); if (!ta) return;
    ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch {}
    const key = DR.editing.key;
    ta.addEventListener('input', () => {
      const val = ta.value;
      clearTimeout(DR._saveTimer);
      DR._saveTimer = setTimeout(() => { if (DR.editing && DR.editing.key === key) { Z.writeNote(key, val, (Z.getNote(key).colorHex || ''), {}); } }, 180);
    });
    ta.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); DR.endEdit(); }
      else if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); DR.endEdit(); }
    });
    ta.addEventListener('blur', () => { setTimeout(() => { if (DR.editing && DR.editing.key === key) DR.endEdit(); }, 0); });
  };
  DR.startEdit = (key) => {
    if (DR.editing && DR.editing.key === key) return;
    if (DR.editing) DR.endEdit();
    const note = Z.getNote(key);
    DR.editing = { key, text: note.text || '' };
    DR.refresh(false);
  };
  DR.endEdit = () => {
    const ed = DR.editing; if (!ed) return;
    clearTimeout(DR._saveTimer);
    const ta = DR.el && DR.el.querySelector('.nd-edit');
    const text = ta ? ta.value : ed.text;
    DR.editing = null;
    Z.writeNote(ed.key, text, (Z.getNote(ed.key).colorHex || ''), {});
    DR.refresh(false);
  };
  DR.clearKey = (key) => { const ed = DR.editing; if (ed && ed.key === key) DR.editing = null; Z.writeNote(key, '', '', {}); DR.refresh(false); };
  DR.locate = async (key) => {
    const w = Z.ws(); if (!w) return;
    if (key.startsWith('collection:')) {
      const id = key.slice('collection:'.length);
      const n = w.nodes.find((x) => x.isCollection && x.id === id); if (!n) return;
      if (Z.state.maximized) Z.Canvas.restoreMaximized(false);
      if (n.minimized) Z.Canvas.restoreMinimized(n.id);
      Z.Canvas.setSelectedCards(new Set([n.id])); Z.Canvas.focusNode(n.id); Z.Canvas.revealNodeIfOutside(n.id, { full: true });
      DR.avoidFocused();
      return;
    }
    const node = w.nodes.find((n) => !n.isSearchCard && !n.isCollection && Z.samePath(n.path, key));
    if (node) {
      if (Z.state.maximized && Z.state.maximized !== node.id) Z.Canvas.restoreMaximized(false);
      if (node.minimized) Z.Canvas.restoreMinimized(node.id);
      Z.Canvas.setSelectedCards(new Set([node.id])); Z.Canvas.focusNode(node.id); Z.Canvas.revealNodeIfOutside(node.id, { full: true });
      DR.avoidFocused();
      return;
    }
    // 未打开：校验磁盘目录存在后打开（作为子卡或新根卡）
    const r = await api.stat(key).catch(() => null);
    if (!r || !r.ok || !r.isDir) { DR.exists.set(key, false); DR.refresh(false); Z.toast('目录已不存在，无法定位', 'err'); return; }
    const n2 = await Z.openRoot(key, { focus: true });
    if (n2) { Z.Canvas.revealNodeIfOutside(n2.id, { full: true }); DR.avoidFocused(); }
  };
  /** 定位后若目标卡片被右侧抽屉遮住，平移画布让出抽屉区域（不缩放） */
  DR.avoidFocused = () => {
    if (!DR.open || !DR.el) return;
    const dr = DR.el.getBoundingClientRect(); if (!dr.width) return;
    const id = (Z.state.selectedCards && Z.state.selectedCards.size === 1) ? [...Z.state.selectedCards][0] : null;
    const el = id ? Z.Card.els.get(id) : null; if (!el) return;
    const r = el.getBoundingClientRect();
    const limit = dr.left - 16;
    if (r.right > limit && r.left < dr.right) {
      const w = Z.ws(); w.panX -= Math.min(r.right - limit, r.left - 24); Z.Canvas.applyView(); Z.save();
    }
  };
  DR.clearInvalid = () => {
    const w = Z.ws(); if (!w) return;
    const keys = (DR.build().invalidKeys || []).slice();
    if (!keys.length) { Z.toast('没有失效的便签'); return; }
    for (const key of keys) {
      delete w.cardNotes[key];
      if (!key.startsWith('collection:')) for (const n of w.nodes) if (!n.isSearchCard && !n.isCollection && n.path === key) { n.note = ''; n.noteColor = ''; }
    }
    for (const n of w.nodes) { Z.Card.renderNote(n); Z.Card.renderHead(n); }
    Z.Canvas.relayout(); Z.save(); Z.refreshSidebar && Z.refreshSidebar();
    Z.toast(`已清除 ${keys.length} 条失效便签`, 'ok');
    DR.refresh(true);
  };
  /** 便签被任何入口（浮窗、右键标记色、抽屉行内编辑）修改后同步抽屉与侧栏角标 */
  DR.onNoteChanged = (key) => {
    if (Z.refreshSidebar) Z.refreshSidebar();
    if (!DR.open || !DR.el) return;
    if (DR.editing && DR.editing.key === key) return;
    DR.refresh(false);
  };
  DR.setOpen = (open) => {
    const el = DR.el; if (!el) return;
    if (open) DR.refresh(true);
    DR.open = !!open;
    if (!open && DR.editing) { clearTimeout(DR._saveTimer); DR.editing = null; }
    el.classList.toggle('closed', !open);
    el.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (Z.refreshSidebar) Z.refreshSidebar();
    if (Z.refreshToolbar) Z.refreshToolbar();
  };
  Z.toggleNotesDrawer = () => DR.setOpen(!DR.open);

  /* ============================================================ 3. 包装文件操作：状态栏逐项进度 ============================================================ */
  function wrapOps() {
    if (!Z.ops || Z.ops.__progressWrapped) return; Z.ops.__progressWrapped = true;
    const wrap = (name, verb, doneVerb, opts = {}) => {
      const orig = Z.ops[name]; if (typeof orig !== 'function') return;
      Z.ops[name] = async function (...args) {
        const paths = Array.isArray(args[0]) ? args[0] : [];
        const tok = (paths.length && Z.StatusBar && Z.StatusBar.el) ? Z.StatusBar.begin(verb, doneVerb, paths, opts) : null;
        try {
          const r = await orig.apply(this, args);
          if (tok) tok.finish(r, false);
          if (opts.after) { try { opts.after(r); } catch {} }
          return r;
        } catch (e) {
          if (tok) tok.finish(null, true);
          throw e;
        }
      };
    };
    wrap('move', '正在移动', '已移动');
    wrap('copy', '正在复制', '已复制');
    wrap('trash', '正在移到废纸篓', '已移到废纸篓', { assumeOk: true });
    wrap('zip', '正在压缩', '已压缩', { doneSingle: (name, res) => `已压缩为“${Z.baseName(res) || name}”` });
    wrap('unzip', '正在解压', '已解压', { quietResult: false });
  }

  /* ============================================================ 4. 菜单 / 命令面板 / 侧栏 入口 ============================================================ */
  function hookMenus() {
    // 画布右键：在 v2.6 菜单基础上加入「显示」分区的状态栏与卡片便签入口
    Z.showCanvasMenu = (x, y) => {
      const w = Z.ws();
      const col = st.collection;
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
        { label: '显示状态栏', icon: 'statusbar', checked: col.statusBarVisible !== false, action: () => Z.StatusBar.setVisible(col.statusBarVisible === false) },
        { label: '卡片便签…', icon: 'note', checked: DR.open, action: () => Z.toggleNotesDrawer() },
        { sep: true },
        { label: '保存当前快照…', icon: 'camera', action: () => Z.saveSnapshot() },
        ...(col.snapshots.length ? [{ label: '恢复快照', icon: 'restore', sub: () => col.snapshots.map((s) => ({ label: s.name, hint: Z.fmtTime(s.createdAt), action: () => Z.restoreSnapshot(s.id) })) }] : []),
        { sep: true },
        { label: '全选卡片', icon: 'select', hint: 'Ctrl+A', action: () => { Z.Canvas.setSelectedCards(new Set(w.nodes.filter((n) => !n.minimized).map((n) => n.id))); } },
        { label: '框选模式', icon: 'select', checked: st.selectionMode, action: () => Z.toggleSelectionMode() },
        { sep: true },
        { label: '设置…', icon: 'settings', hint: 'Ctrl+,', action: () => Z.openSettings() },
      ]);
    };
    // 选集卡右键菜单：加入「便签…」（v2.6.3 起选集卡也支持卡片便签）
    const origCardMenu = Z.showCardMenu;
    Z.showCardMenu = (x, y, id) => {
      const n = Z.node(id);
      if (n && n.isCollection) {
        Z.menu.show(x, y, [
          { label: '便签…', icon: 'note', action: () => Z.openNote(n) },
          { label: '重命名选集…', icon: 'rename', action: () => Z.renameCollection(n) },
          { label: '加入条目', icon: 'plus', sub: () => Z.collectionAddMenu([]) },
          { label: Z.Canvas.sourceShowId === id ? '隐藏来源关系' : '显示来源关系', icon: 'path', action: () => { Z.Canvas.sourceShowId = Z.Canvas.sourceShowId === id ? null : id; Z.Canvas.drawWires(); } },
          { label: '复制选集清单', icon: 'copy', action: () => Z.copyText((n.items || []).map((it) => (typeof it === 'string' ? it : it.path)).join('\n')) },
          { sep: true },
          { label: n.pinned ? '取消固定' : '固定位置', icon: 'pin', action: () => { if (!n.pinned) { const p = Z.Canvas.positions.get(id) || { x: n.x, y: n.y }; n.x = p.x; n.y = p.y; } n.pinned = !n.pinned; Z.Canvas.relayout(); Z.save(); } },
          { label: st.maximized === id ? '恢复卡片' : '最大化', icon: 'fit', action: () => Z.Canvas.toggleMaximize(id) },
          { label: n.minimized ? '恢复卡片' : '最小化', icon: 'minus', action: () => { n.minimized ? Z.Canvas.restoreMinimized(id) : Z.Canvas.minimize(id); } },
          { sep: true },
          { label: '关闭卡片', icon: 'x', danger: true, action: () => Z.closeCard(id) },
        ]);
        return;
      }
      origCardMenu(x, y, id);
    };
    // 命令面板补充
    const origCommands = Z.getCommands;
    Z.getCommands = () => {
      const base = origCommands();
      const extra = [
        { title: '显示 / 隐藏状态栏', cat: '显示', keywords: 'status bar bottom', run: () => Z.StatusBar.toggle() },
        { title: '卡片便签抽屉…', cat: '显示', keywords: 'notes drawer sticky memo', run: () => Z.toggleNotesDrawer() },
      ];
      return [...base, ...extra];
    };
  }

  /* ============================================================ 5. 启动挂载 ============================================================ */
  function init() {
    // 状态栏 DOM（若 index.html 未提供则补建）
    let sb = document.getElementById('statusbar');
    if (!sb) { sb = document.createElement('div'); sb.id = 'statusbar'; const main = document.getElementById('main'); main.appendChild(sb); }
    SB.el = sb;
    sb.innerHTML = `<span class="sbar-path"></span><span class="sbar-right"><span class="sbar-stats"></span><span class="sbar-bar" style="display:none"><i></i></span></span>`;
    sb.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      const full = SB.lastFullPath; if (!full) return;
      Z.menu.show(e.clientX, e.clientY, [{ label: '复制完整路径', icon: 'copy', action: () => Z.copyText(full) }]);
    });
    DR.el = document.getElementById('notes-drawer');
    DR.refresh(true);

    // 状态变化 → 刷新状态栏
    const origRelayout = Z.Canvas.relayout;
    Z.Canvas.relayout = function (...a) { const r = origRelayout.apply(this, a); try { SB.refresh(); } catch {} return r; };
    const origSetSel = Z.Canvas.setSelectedCards;
    Z.Canvas.setSelectedCards = function (...a) { const r = origSetSel.apply(this, a); try { SB.refresh(); } catch {} return r; };
    const origFocus = Z.Canvas.focusNode;
    Z.Canvas.focusNode = function (...a) { const r = origFocus.apply(this, a); try { SB.refresh(); } catch {} return r; };
    const origUpdateFocus = Z.updateFocus;
    Z.updateFocus = function (...a) { const r = origUpdateFocus.apply(this, a); try { SB.refresh(); } catch {} return r; };
    const origRefreshSb = Z.refreshSidebar;
    Z.refreshSidebar = function (...a) { const r = origRefreshSb.apply(this, a); try { if (DR.open) DR.refresh(false); SB.refresh(); } catch {} return r; };
    const origReloadAll = Z.reloadAll;
    Z.reloadAll = async function (...a) { DR.exists.clear(); const r = await origReloadAll.apply(this, a); SB.refresh(); return r; };
    // 行首复选框设置
    const origApplyThemeAll = Z.applyThemeAll;
    Z.applyThemeAll = function (...a) { const r = origApplyThemeAll.apply(this, a); try { SB.refresh(); } catch {} return r; };
    // Esc 关闭便签抽屉（在其它 Esc 行为之前）
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (st.maximized || (Z._modalStack && Z._modalStack.length) || Z.menu.stack.length) return;
      if (DR.open) { e.preventDefault(); DR.setOpen(false); }
    });
    window.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (Z._modalStack && Z._modalStack.length) return;
      if (ctrl && e.shiftKey && key === 'b') { e.preventDefault(); DR.setOpen(!DR.open); }
      if (ctrl && e.altKey && key === 's') { e.preventDefault(); Z.StatusBar.toggle(); }
    }, true);
    try { if (Z.Canvas.prefersReducedMotion && Z.Canvas.prefersReducedMotion()) document.body.classList.add('reduce-motion'); } catch {}
  }

  wrapOps();
  hookMenus();

  document.addEventListener('DOMContentLoaded', () => {
    const waitReady = () => {
      if (!st.collection || !Z.ws || !Z.ws() || !Z.Canvas.cardsLayer) { setTimeout(waitReady, 50); return; }
      try { init(); } catch (e) { console.error('v263 init', e); }
    };
    setTimeout(waitReady, 30);
  });
})();
