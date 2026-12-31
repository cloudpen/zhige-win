// 菜单、模态框、快速查看、批量重命名、设置、关于、操作记录、命令面板等界面组件
(function () {
  const Z = (window.Z = window.Z || {});
  const api = window.zhige;
  const root = () => document.getElementById('overlay-root');
  Z.fileUrl = (p) => 'file:///' + encodeURI(String(p).replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F');

  /* ---------------------------------- 右键菜单 ---------------------------------- */
  Z.menu = {
    stack: [],
    close() { this.stack.forEach((m) => m.remove()); this.stack = []; this._closer && window.removeEventListener('mousedown', this._closer, true); this._closer = null; },
    show(x, y, items, opts = {}) {
      this.close();
      const first = this._build(items, x, y, 0);
      this._closer = (ev) => { if (!this.stack.some((m) => m.contains(ev.target))) this.close(); };
      setTimeout(() => window.addEventListener('mousedown', this._closer, true), 0);
      window.addEventListener('blur', () => this.close(), { once: true });
      window.addEventListener('resize', () => this.close(), { once: true });
      return first;
    },
    _build(items, x, y, depth, parentEl) {
      const el = document.createElement('div');
      el.className = 'menu';
      el.style.zIndex = String(400 + depth);
      const render = (list, container) => {
        container.innerHTML = '';
        for (const it of list) {
          if (!it) continue;
          if (it.sep) { const s = document.createElement('div'); s.className = 'menu-sep'; container.appendChild(s); continue; }
          if (it.custom) { container.appendChild(it.custom()); continue; }
          const row = document.createElement('div');
          row.className = 'menu-item' + (it.disabled ? ' disabled' : '') + (it.danger ? ' danger' : '');
          row.innerHTML = `<span class="mi-ic">${it.icon ? Z.icon(it.icon, 15) : (it.checked ? Z.icon('check', 14) : '')}</span><span class="mi-label">${Z.esc(it.label)}</span>${it.hint ? `<span class="mi-hint">${Z.esc(it.hint)}</span>` : ''}${it.sub ? `<span class="mi-arrow">${Z.icon('chevronRight', 13)}</span>` : ''}`;
          let subEl = null;
          const openSub = () => {
            let subs;
            try { subs = typeof it.sub === 'function' ? it.sub() : it.sub; } catch (e) { console.error(e); subs = null; }
            if (!subs || !subs.length) return;
            const r = row.getBoundingClientRect();
            // 子菜单紧贴父菜单右侧展开（_build 会在右侧越界时自动翻到父菜单左侧）
            subEl = Z.menu._build(subs, r.right - 4, r.top - 5, depth + 1, el);
          };
          row.addEventListener('mouseenter', () => {
            Z.menu.stack.slice(depth + 1).forEach((m) => m.remove()); Z.menu.stack.length = depth + 1;
            if (it.sub) openSub();
          });
          row.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (it.sub) { if (Z.menu.stack.length <= depth + 1) openSub(); return; }
            if (it.keepOpen) { it.action && it.action(row); return; }
            Z.menu.close();
            it.action && it.action();
          });
          container.appendChild(row);
        }
      };
      render(items, el);
      root().appendChild(el);
      const r = el.getBoundingClientRect();
      let px = x, py = y;
      if (px + r.width > window.innerWidth - 6) px = Math.max(6, (depth && parentEl) ? parentEl.getBoundingClientRect().left - r.width - 2 : window.innerWidth - r.width - 6);
      if (py + r.height > window.innerHeight - 6) py = Math.max(6, window.innerHeight - r.height - 6);
      el.style.left = px + 'px'; el.style.top = py + 'px';
      this.stack[depth] = el; this.stack.length = depth + 1;
      return el;
    },
  };

  /* ---------------------------------- 模态框 ---------------------------------- */
  Z.modal = ({ title, body, foot, width, height, cls, onClose, maskClose = true, icon }) => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    const box = document.createElement('div');
    box.className = 'modal ' + (cls || '');
    if (width) box.style.width = typeof width === 'number' ? width + 'px' : width;
    if (height) box.style.height = typeof height === 'number' ? height + 'px' : height;
    box.innerHTML = `<div class="modal-head">${icon ? Z.icon(icon, 18) : ''}<span class="mh-title">${Z.esc(title || '')}</span><button class="modal-x" title="关闭">${Z.icon('x', 16)}</button></div><div class="modal-body"></div>${foot ? '<div class="modal-foot"></div>' : ''}`;
    const bodyEl = box.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
    const footEl = box.querySelector('.modal-foot');
    if (foot && footEl) {
      footEl.innerHTML = '';
      if (foot.left) { const l = document.createElement('div'); l.className = 'foot-left'; l.innerHTML = foot.left; footEl.appendChild(l); }
      for (const b of foot.buttons || foot) {
        if (!b || !b.label) continue;
        const btn = document.createElement('button');
        btn.className = 'btn ' + (b.cls || '');
        btn.innerHTML = b.label;
        btn.addEventListener('click', async () => { if (b.onClick) { const r = await b.onClick(close); if (r === false) return; } if (b.close !== false) close(); });
        footEl.appendChild(btn);
      }
    }
    const close = () => {
      mask.remove();
      window.removeEventListener('keydown', esc, true);
      if (Z._modalStack) Z._modalStack = Z._modalStack.filter((x) => x !== close);
      onClose && onClose();
    };
    const esc = (ev) => { if (ev.key === 'Escape' && Z._modalStack && Z._modalStack[Z._modalStack.length - 1] === close) { ev.stopPropagation(); ev.preventDefault(); close(); } };
    Z._modalStack = Z._modalStack || [];
    Z._modalStack.push(close);
    window.addEventListener('keydown', esc, true);
    box.querySelector('.modal-x').addEventListener('click', close);
    if (maskClose) mask.addEventListener('mousedown', (ev) => { if (ev.target === mask) close(); });
    mask.appendChild(box);
    root().appendChild(mask);
    return { el: box, body: bodyEl, foot: footEl, close, mask };
  };
  Z.closeTopModal = () => { const s = Z._modalStack || []; if (s.length) s[s.length - 1](); };

  Z.prompt = ({ title, label, value = '', placeholder = '', okText = '确定' }) => new Promise((resolve) => {
    let done = false;
    const body = `<div class="field"><label>${Z.esc(label || '')}</label><input class="text-input prompt-input" type="text" placeholder="${Z.esc(placeholder)}" value="${Z.esc(value)}"></div>`;
    const m = Z.modal({
      title, body, width: 420, onClose: () => { if (!done) resolve(null); },
      foot: [{ label: '取消', onClick: () => { done = true; resolve(null); } }, { label: okText, cls: 'primary', onClick: (close) => { done = true; resolve(m.body.querySelector('input').value); } }],
    });
    const input = m.body.querySelector('input');
    input.focus(); input.select();
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { done = true; resolve(input.value); m.close(); } });
  });
  Z.confirm = ({ title, message, okText = '确定', danger = false, detail = '' }) => new Promise((resolve) => {
    let done = false;
    const m = Z.modal({
      title, width: 440, onClose: () => { if (!done) resolve(false); },
      body: `<div style="line-height:1.8">${message}${detail ? `<div class="hint" style="margin-top:8px;word-break:break-all">${Z.esc(detail)}</div>` : ''}</div>`,
      foot: [{ label: '取消', onClick: () => { done = true; resolve(false); } }, { label: okText, cls: danger ? 'danger' : 'primary', onClick: () => { done = true; resolve(true); } }],
    });
    const b = m.foot.querySelector('.btn:last-child'); b && b.focus();
  });
  Z.alert = ({ title, body }) => new Promise((resolve) => {
    Z.modal({ title, body, width: 440, onClose: () => resolve(true), foot: [{ label: '知道了', cls: 'primary', onClick: () => resolve(true) }] });
  });

  /* ---------------------------------- 图标（关于 / 空状态） ---------------------------------- */
  // 应用标识：直接使用原版 macOS 应用图标（assets/icon.png 来自 AppIcon.iconset）
  Z.logoSvg = (size = 96) => `<img class="app-logo" src="../assets/icon.png" width="${size}" height="${size}" alt="枝格" draggable="false" style="display:block;width:${size}px;height:${size}px;object-fit:contain">`;

  /* ---------------------------------- 快速查看 ---------------------------------- */
  Z.quicklook = {
    el: null, list: [], index: 0, open: false,
    init() {
      this.el = document.createElement('div');
      this.el.id = 'quicklook';
      this.el.innerHTML = `<div class="ql-box"><div class="ql-head"><span class="ql-name"></span><span class="ql-meta"></span></div><div class="ql-body"></div><div class="ql-foot"><button class="ql-nav ql-prev" title="上一个（←）">${Z.icon('chevronLeft', 18)}</button><button class="ql-nav ql-next" title="下一个（→）">${Z.icon('chevronRight', 18)}</button><span class="ql-path"></span><button class="btn small ql-open">打开</button><button class="btn small ql-reveal">在资源管理器中显示</button></div></div>`;
      document.body.appendChild(this.el);
      this.el.addEventListener('mousedown', (e) => { if (e.target === this.el) this.close(); });
      this.el.querySelector('.ql-prev').addEventListener('click', () => this.step(-1));
      this.el.querySelector('.ql-next').addEventListener('click', () => this.step(1));
      this.el.querySelector('.ql-open').addEventListener('click', () => { const it = this.list[this.index]; if (it) { this.close(); api.open(it.path); } });
      this.el.querySelector('.ql-reveal').addEventListener('click', () => { const it = this.list[this.index]; if (it) api.reveal(it.path); });
    },
    show(list, index = 0) { this.list = list; this.index = index; this.open = true; this.el.classList.add('on'); this.render(); },
    close() { this.open = false; this.el.classList.remove('on'); const b = this.el.querySelector('.ql-body'); b.innerHTML = ''; },
    step(d) { if (!this.list.length) return; this.index = (this.index + d + this.list.length) % this.list.length; this.render(); },
    async render() {
      const it = this.list[this.index];
      if (!it) return;
      const nameEl = this.el.querySelector('.ql-name'), metaEl = this.el.querySelector('.ql-meta'), body = this.el.querySelector('.ql-body'), pathEl = this.el.querySelector('.ql-path');
      nameEl.textContent = it.name || Z.baseName(it.path);
      pathEl.textContent = it.path + (this.list.length > 1 ? `　(${this.index + 1}/${this.list.length})` : '');
      metaEl.textContent = it.isDir ? '文件夹' : Z.fmtSize(it.size) + ' · ' + Z.fmtDate(it.mtime);
      body.innerHTML = '<div class="ql-info">正在载入预览…</div>';
      const token = (this._token = (this._token || 0) + 1);
      const t = it.isDir ? 'folder' : Z.fileType(it.name, false);
      if (it.isDir) {
        let count = '—';
        const r = await api.readDir(it.path);
        if (r.ok) count = r.entries.length + ' 项';
        if (token !== this._token) return;
        body.innerHTML = `<div class="ql-info">${Z.icon('folderOpen', 64, 1.3)}<b>${Z.esc(it.name)}</b>${count}　·　${Z.fmtDate(it.mtime)}<br>双击目录行即可在画布中展开它</div>`;
        return;
      }
      if (t === 'image') {
        let img = null;
        try { const r = await api.thumb(it.path, 1800); if (r.ok) img = r; } catch {}
        if (token !== this._token) return;
        if (img) {
          metaEl.textContent = `${img.width} × ${img.height} · ${Z.fmtSize(it.size)} · ${Z.fmtDate(it.mtime)}`;
          body.innerHTML = `<img src="${img.dataUrl}" alt="">`;
          return;
        }
        body.innerHTML = `<img src="${Z.fileUrl(it.path)}" alt="">`;
        return;
      }
      if (t === 'video') { body.innerHTML = `<video src="${Z.fileUrl(it.path)}" controls autoplay></video>`; return; }
      if (t === 'audio') { body.innerHTML = `<div class="ql-info">${Z.icon('music', 64, 1.3)}<b>${Z.esc(it.name)}</b><audio src="${Z.fileUrl(it.path)}" controls autoplay style="margin-top:14px;width:420px"></audio></div>`; return; }
      if (t === 'pdf') { body.innerHTML = `<iframe src="${Z.fileUrl(it.path)}"></iframe>`; return; }
      if (Z.isTextLike(it.name) && (it.size === null || it.size <= 4 * 1024 * 1024)) {
        const r = await api.textPreview(it.path, 220 * 1024);
        if (token !== this._token) return;
        if (r.ok) {
          const text = r.text.length > 12000 ? r.text.slice(0, 12000) + '\n\n…（仅预览前部内容）' : r.text;
          body.innerHTML = `<pre></pre>`; body.querySelector('pre').textContent = text || '（空文件）';
          return;
        }
      }
      body.innerHTML = `<div class="ql-info">${Z.icon('info', 56, 1.3)}<b>${Z.esc(it.name)}</b>${Z.fmtSize(it.size)}　·　${Z.fmtDate(it.mtime)}<br>暂无内置预览，按「打开」用系统默认程序查看</div>`;
    },
  };

  /* ---------------------------------- 便签 ---------------------------------- */
  Z.NOTE_COLORS = ['#e5a43b', '#d95f5f', '#4f95e0', '#4fa87a', '#8a6fd0', '#d97ba8', '#5aa8b8', '#7a8494'];
  /** v2.6.3 便签键：目录/压缩包卡片用路径，选集卡片用 "collection:<id>"（与 macOS 原版一致） */
  Z.noteKey = (node) => !node ? '' : (node.isCollection ? 'collection:' + node.id : (node.path || ''));
  Z.getNote = (key) => { const ws = Z.ws(); const n = key && ws.cardNotes && ws.cardNotes[key]; return n ? { text: n.text || '', colorHex: n.colorHex || '', updatedAt: n.updatedAt || 0 } : { text: '', colorHex: '', updatedAt: 0 }; };
  /** 统一的便签写入口：写入工作区（带 updatedAt）、同步已打开卡片与抽屉/状态栏；空便签即删除条目 */
  Z.writeNote = (key, text, colorHex, opts = {}) => {
    const ws = Z.ws(); if (!key) return;
    const has = !!(text || colorHex);
    if (!key.startsWith('collection:')) {
      for (const n of ws.nodes) if (!n.isSearchCard && !n.isCollection && n.path === key) { n.note = has ? (text || '') : ''; n.noteColor = has ? (colorHex || '') : ''; }
    }
    if (has) ws.cardNotes[key] = { text: text || '', colorHex: colorHex || '', updatedAt: Date.now() };
    else delete ws.cardNotes[key];
    // 同步画布上所有同键卡片（目录卡或选集卡）
    for (const n of ws.nodes) {
      if (Z.noteKey(n) !== key) continue;
      Z.Card.renderNote(n); Z.Card.renderHead(n);
    }
    if (Z.Canvas && Z.Canvas.relayout) Z.Canvas.relayout();
    if (Z.NotesDrawer && Z.NotesDrawer.onNoteChanged) Z.NotesDrawer.onNoteChanged(key);
    if (Z.StatusBar && Z.StatusBar.refresh) Z.StatusBar.refresh();
    if (opts.saveNow && Z.saveNow) Z.saveNow(); else if (Z.save) Z.save();
  };
  // 便签变了：刷新卡片底部便签条与标题栏便签按钮；有/无便签切换时重算卡片高度
  Z.updateNote = (node) => {
    if (!node) return;
    Z.Card.renderNote(node); Z.Card.renderHead(node);
    if (Z.Canvas && Z.Canvas.relayout) Z.Canvas.relayout();
  };
  // 便签编辑浮窗（复刻 CardNoteEditor.swift）：贴在卡片标题栏便签按钮下方，输入即自动保存，点外部/ Esc /「完成」收起
  Z.openNote = (node, anchorEl) => {
    if (!node || node.isSearchCard) return;
    const key = Z.noteKey(node);
    const pop = Z._notePop;
    if (pop && pop.nodeId === node.id) { Z.closeNote(); return; } // 再点一次同一按钮 = 收起
    if (pop) Z.closeNote();
    const cur = Z.getNote(key);
    let color = cur.colorHex || '';
    const title = node.isCollection ? (node.name || '选集') : (Z.baseName(node.path) || node.path);
    const el = document.createElement('div');
    el.className = 'note-pop';
    el.innerHTML = `
      <div class="np-head"><span class="np-title">${Z.icon('note', 15)}<span>卡片便签 · ${Z.esc(title)}</span></span><button class="np-x" title="收起（Esc）">${Z.icon('x', 14)}</button></div>
      <textarea class="text-input note-input" rows="5" placeholder="写点什么，留给下次打开这个文件夹的自己…（输入即自动保存）" spellcheck="false"></textarea>
      <div class="note-colors"><span class="hint" style="margin-right:4px">标记色</span><button class="note-c ${color === '' ? 'on' : ''}" data-c="" title="跟随分支色" style="background:linear-gradient(135deg,#4587d1 50%,#cf7d45 50%)"></button>${Z.NOTE_COLORS.map((c) => `<button class="note-c ${color === c ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}</div>
      <div class="np-foot"><button class="btn small np-clear">清除便签</button><span class="np-hint">仅保存在枝格工作区，不写入文件夹</span><button class="btn small primary np-done">完成</button></div>`;
    document.body.appendChild(el);
    const ta = el.querySelector('.note-input');
    ta.value = cur.text || '';
    // 定位：优先贴在卡片右侧空白处（不遮住刚写的便签条），右侧放不下改贴卡片左侧，再不行才叠在按钮下方
    const anchor = (anchorEl && anchorEl.getBoundingClientRect) ? anchorEl.getBoundingClientRect() : (Z.Card.els.get(node.id) || {}).getBoundingClientRect ? Z.Card.els.get(node.id).querySelector('.hb-note').getBoundingClientRect() : { left: innerWidth / 2, top: 120, bottom: 140, right: innerWidth / 2 };
    const r = el.getBoundingClientRect();
    const cardEl = Z.Card.els.get(node.id);
    const cr = cardEl ? cardEl.getBoundingClientRect() : null;
    let x, y;
    if (cr && cr.width > 0) {
      x = Math.round(cr.right + 12); y = Math.round(cr.top + 44);
      if (x + r.width > innerWidth - 8) x = Math.round(cr.left - r.width - 12);
      if (x < 8) { x = Math.round(anchor.right - r.width + 16); y = Math.round(anchor.bottom + 8); if (y + r.height > innerHeight - 8) y = Math.round(anchor.top - r.height - 8); }
    } else { x = Math.round(anchor.right - r.width + 16); y = Math.round(anchor.bottom + 8); if (y + r.height > innerHeight - 8) y = Math.round(anchor.top - r.height - 8); }
    x = Math.max(8, Math.min(innerWidth - r.width - 8, x)); y = Math.max(8, Math.min(innerHeight - r.height - 8, y));
    el.style.left = x + 'px'; el.style.top = y + 'px';

    let had = !!(cur.text || cur.colorHex);
    let saveTimer = null;
    const apply = (immediate) => {
      const text = ta.value;
      const has = !!(text.trim() || color);
      Z.writeNote(key, has ? text : '', color, { saveNow: immediate });
      if (has !== had) { had = has; Z.Canvas.relayout(); }
    };
    ta.addEventListener('input', () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => apply(false), 160); });
    el.querySelectorAll('.note-c').forEach((b) => b.addEventListener('click', () => { color = b.dataset.c; el.querySelectorAll('.note-c').forEach((x) => x.classList.toggle('on', x === b)); apply(true); }));
    el.querySelector('.np-clear').addEventListener('click', () => { clearTimeout(saveTimer); ta.value = ''; color = ''; el.querySelectorAll('.note-c').forEach((x) => x.classList.toggle('on', x.dataset.c === '')); apply(true); ta.focus(); });
    el.querySelector('.np-done').addEventListener('click', () => { clearTimeout(saveTimer); apply(true); Z.closeNote(); });
    el.querySelector('.np-x').addEventListener('click', () => { clearTimeout(saveTimer); apply(true); Z.closeNote(); });

    const onDown = (ev) => {
      if (el.contains(ev.target) || ev.target.closest('.hb-note, .card-note')) return; // 便签按钮自己负责开合
      clearTimeout(saveTimer); apply(true); Z.closeNote();
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); clearTimeout(saveTimer); apply(true); Z.closeNote(); ta.blur(); }
      else if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); clearTimeout(saveTimer); apply(true); Z.closeNote(); }
    };
    setTimeout(() => { window.addEventListener('mousedown', onDown, true); }, 0);
    window.addEventListener('keydown', onKey, true);
    Z._notePop = { nodeId: node.id, el, cleanup: () => { window.removeEventListener('mousedown', onDown, true); window.removeEventListener('keydown', onKey, true); } };
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  };
  Z.closeNote = () => { const p = Z._notePop; if (!p) return; p.cleanup(); p.el.remove(); Z._notePop = null; };

  /* ---------------------------------- 属性 ---------------------------------- */
  Z.openProperties = async (p) => {
    const st = await api.stat(p);
    const body = document.createElement('div');
    body.innerHTML = '<div class="ql-info" style="padding:20px">正在读取…</div>';
    const m = Z.modal({ title: '属性', body, width: 480, icon: 'info', foot: [{ label: '复制完整路径', onClick: () => Z.copyText(p) }, { label: '关闭' }] });
    if (!st.ok) { body.innerHTML = `<div class="hint">无法读取：${Z.esc(st.error)}</div>`; return; }
    let size = st.size, count = '';
    if (st.isDir) {
      size = await api.dirSize(p);
      const rd = await api.readDir(p);
      if (rd.ok) count = rd.entries.length + ' 项';
    }
    body.innerHTML = `<div class="prop-table"><div class="pk">名称</div><div class="pv">${Z.esc(Z.baseName(p))}</div><div class="pk">类型</div><div class="pv">${st.isDir ? '文件夹' : Z.fileType(Z.baseName(p), false) + ' 文件'}</div><div class="pk">位置</div><div class="pv">${Z.esc(Z.dirName(p))}</div><div class="pk">大小</div><div class="pv">${Z.fmtSize(size)}${st.isDir ? '（含子项）' : ''}${count ? ' · ' + count : ''}</div><div class="pk">修改时间</div><div class="pv">${Z.fmtDate(st.mtime)}</div><div class="pk">创建时间</div><div class="pv">${Z.fmtDate(st.ctime)}</div><div class="pk">完整路径</div><div class="pv">${Z.esc(p)}</div></div>`;
  };
  Z.copyText = async (text) => { try { await navigator.clipboard.writeText(String(text)); Z.toast('已复制路径', 'ok', 1400); } catch { Z.toast('复制失败', 'err'); } };

  /* ---------------------------------- 批量重命名 ---------------------------------- */
  Z.openBatchRename = (entries) => {
    if (!entries || !entries.length) { Z.toast('请先选择要重命名的文件'); return; }
    const items = entries.map((e) => ({ path: e.path, oldName: e.name, isDir: e.isDir, mtime: e.mtime || Date.now() }));
    const state = { mode: 'replace', find: '', replace: '', seqPrefix: '', seqStart: 1, seqPad: 3, seqSuffix: '', seqKeepName: false, dateFmt: 'yyyy-MM-dd', dateKeepName: true, caseMode: 'lower', reFind: '', reReplace: '', keepExt: true };
    const modes = [['replace', '替换文本'], ['sequence', '序号'], ['date', '日期'], ['case', '大小写'], ['regex', '正则']];
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="chip-row" style="margin:4px 0 12px">${modes.map(([k, l]) => `<button class="chip ${k === 'replace' ? 'on' : ''}" data-mode="${k}">${l}</button>`).join('')}</div><div id="br-ctl"></div><div class="hint" style="margin-top:4px">实时预览（共 ${items.length} 项）</div><div class="br-preview"></div>`;
    const ctl = wrap.querySelector('#br-ctl'), prev = wrap.querySelector('.br-preview');
    const pad = (n, w) => String(n).padStart(w, '0');
    const fmtDateStr = (ms, f) => { const d = new Date(ms), p = (x) => String(x).padStart(2, '0'); return f.replace(/yyyy/g, d.getFullYear()).replace(/MM/g, p(d.getMonth() + 1)).replace(/dd/g, p(d.getDate())).replace(/HH/g, p(d.getHours())).replace(/mm/g, p(d.getMinutes())).replace(/ss/g, p(d.getSeconds())); };
    const splitExt = (name, isDir) => { if (isDir || !state.keepExt) return [name, '']; const i = name.lastIndexOf('.'); return i > 0 ? [name.slice(0, i), name.slice(i)] : [name, '']; };
    const compute = (it, idx) => {
      let [base, ext] = splitExt(it.oldName, it.isDir);
      if (state.mode === 'replace') { if (state.find) base = base.split(state.find).join(state.replace); }
      else if (state.mode === 'sequence') base = state.seqPrefix + pad(Number(state.seqStart) + idx, Math.max(1, Number(state.seqPad) || 1)) + state.seqSuffix + (state.seqKeepName ? ' ' + base : '');
      else if (state.mode === 'date') base = fmtDateStr(it.mtime, state.dateFmt) + (state.dateKeepName ? ' ' + base : '');
      else if (state.mode === 'case') base = state.caseMode === 'upper' ? base.toUpperCase() : state.caseMode === 'lower' ? base.toLowerCase() : base.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
      else if (state.mode === 'regex') { try { const re = new RegExp(state.reFind, 'g'); base = base.replace(re, state.reReplace); } catch {} }
      return base + ext;
    };
    const renderCtl = () => {
      const f = (label, key, attrs = '') => `<div class="field"><label>${label}</label><input class="text-input" data-k="${key}" ${attrs} value="${Z.esc(state[key])}"></div>`;
      if (state.mode === 'replace') ctl.innerHTML = `<div class="br-grid">${f('查找文本', 'find', 'placeholder="要替换的文本"')}${f('替换为', 'replace', 'placeholder="留空表示删除"')}</div>`;
      else if (state.mode === 'sequence') ctl.innerHTML = `<div class="br-grid">${f('前缀', 'seqPrefix', 'placeholder="如 IMG_"')}<div class="field"><label>起始序号</label><input class="text-input" type="number" data-k="seqStart" value="${state.seqStart}"></div>${f('后缀', 'seqSuffix', 'placeholder="序号之后的名字"')}<div class="field"><label>序号位数</label><input class="text-input" type="number" data-k="seqPad" min="1" max="10" value="${state.seqPad}"></div></div><label class="hint"><input type="checkbox" data-k="seqKeepName" ${state.seqKeepName ? 'checked' : ''}> 在序号后保留原名称</label>`;
      else if (state.mode === 'date') ctl.innerHTML = `<div class="br-grid"><div class="field"><label>日期格式</label><select class="text-input" data-k="dateFmt">${['yyyy-MM-dd', 'yyyyMMdd', 'yyyy-MM-dd_HHmm', 'yyyy-MM-dd_HHmmss'].map((x) => `<option ${state.dateFmt === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div class="field"><label>选项</label><label class="hint" style="height:34px;display:flex;align-items:center"><input type="checkbox" data-k="dateKeepName" ${state.dateKeepName ? 'checked' : ''}>&nbsp;日期后保留原名称</label></div></div><div class="hint">日期取每个文件的修改时间。</div>`;
      else if (state.mode === 'case') ctl.innerHTML = `<div class="seg">${[['lower', '全小写'], ['upper', '全大写'], ['title', '首字母大写']].map(([k, l]) => `<button data-case="${k}" class="${state.caseMode === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      else if (state.mode === 'regex') ctl.innerHTML = `<div class="br-grid">${f('正则表达式', 'reFind', 'placeholder="如 (\\\\d+)"')}${f('替换为（可用 $1）', 'reReplace', 'placeholder="如 No.$1"')}</div><div class="hint">按 JavaScript 正则语法匹配，全局替换；语法错误时不做改动。</div>`;
      ctl.querySelectorAll('input[data-k], select[data-k]').forEach((inp) => {
        const k = inp.dataset.k;
        const handler = () => { state[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Number(inp.value) : inp.value; renderPreview(); };
        inp.addEventListener('input', handler); inp.addEventListener('change', handler);
      });
      ctl.querySelectorAll('[data-case]').forEach((b) => b.addEventListener('click', () => { state.caseMode = b.dataset.case; renderCtl(); renderPreview(); }));
    };
    let plan = [];
    const renderPreview = () => {
      const seen = new Map();
      plan = items.map((it, idx) => { const newName = compute(it, idx); const key = newName.toLowerCase(); const dup = seen.has(key); seen.set(key, true); return { it, idx, newName, dup }; });
      const counts = {}; plan.forEach((p) => { const k = p.newName.toLowerCase(); counts[k] = (counts[k] || 0) + 1; });
      prev.innerHTML = plan.slice(0, 400).map((p) => {
        const bad = !p.newName || /[<>:"/\\|?*]/.test(p.newName) || /[. ]+$/.test(p.newName) || counts[p.newName.toLowerCase()] > 1 || p.newName === p.it.oldName;
        const same = p.newName === p.it.oldName;
        const flag = !p.newName ? '无效名称' : /[<>:"/\\|?*]/.test(p.newName) || /[. ]+$/.test(p.newName) ? '含非法字符' : counts[p.newName.toLowerCase()] > 1 ? '重名冲突' : '';
        return `<div class="br-row ${flag ? 'bad' : same ? 'same' : ''}"><span class="br-old">${Z.esc(p.it.oldName)}</span><span class="br-arrow">→</span><span class="br-new">${Z.esc(p.newName)}</span>${flag ? `<span class="br-flag">${flag}</span>` : ''}</div>`;
      }).join('') + (plan.length > 400 ? `<div class="hint" style="padding:8px 10px">仅预览前 400 项，实际将处理全部 ${plan.length} 项。</div>` : '');
      const changed = plan.filter((p) => p.newName !== p.it.oldName && p.newName && !/[<>:"/\\|?*]/.test(p.newName) && counts[p.newName.toLowerCase()] === 1).length;
      const cnt = m && m.el ? m.el.querySelector('.br-count') : null; if (cnt) cnt.textContent = `将重命名 ${changed} 项`;
    };
    wrap.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { state.mode = b.dataset.mode; wrap.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b)); renderCtl(); renderPreview(); }));
    wrap.insertAdjacentHTML('beforeend', `<label class="hint" style="display:block;margin-top:8px"><input type="checkbox" id="br-keep-ext" checked> 保留扩展名</label>`);
    const m = Z.modal({
      title: '批量重命名（' + items.length + ' 项）', body: wrap, width: 620, icon: 'rename',
      foot: { left: '<span class="br-count"></span>', buttons: [{ label: '取消' }, { label: '应用重命名', cls: 'primary', onClick: async (close) => { const valid = plan.filter((p) => p.newName !== p.it.oldName && p.newName && !/[<>:"/\\|?*]/.test(p.newName) && plan.filter((x) => x.newName.toLowerCase() === p.newName.toLowerCase()).length === 1).map((p) => ({ path: p.it.path, oldName: p.it.oldName, newName: p.newName })); if (!valid.length) { Z.toast('没有可应用的重命名'); return false; } close(); await Z.ops.batchRename(valid); } }] },
    });
    wrap.querySelector('#br-keep-ext').addEventListener('change', (e) => { state.keepExt = e.target.checked; renderPreview(); });
    renderCtl(); renderPreview();
  };

  /* ---------------------------------- 操作记录 ---------------------------------- */
  Z.openLogWindow = async () => {
    const list = await api.logList();
    const wrap = document.createElement('div');
    const types = ['全部', ...new Set(list.map((x) => x.type))];
    wrap.innerHTML = `<div class="log-tools"><select class="kind-select" id="lg-type" style="max-width:120px">${types.map((t) => `<option>${Z.esc(t)}</option>`).join('')}</select><input class="text-input" id="lg-kw" placeholder="按名称或路径关键词筛选" style="flex:1;height:30px"><button class="btn small danger" id="lg-clear">清空记录</button></div><div class="log-list"></div>`;
    const listEl = wrap.querySelector('.log-list');
    const draw = () => {
      const t = wrap.querySelector('#lg-type').value, kw = wrap.querySelector('#lg-kw').value.toLowerCase();
      const rows = list.filter((x) => (t === '全部' || x.type === t) && (!kw || (x.detail || '').toLowerCase().includes(kw))).reverse();
      listEl.innerHTML = rows.length ? rows.map((x) => `<div class="log-row ${x.ok === false ? 'fail' : ''}"><span class="lg-time">${Z.fmtDate(x.time)}</span><span class="lg-type">${Z.esc(x.type)}</span><span class="lg-detail">${Z.esc(x.detail || '')}</span></div>`).join('') : '<div class="rows-msg">暂无操作记录。在「设置 → 通用」中开启“记录文件操作”后，移动、复制、重命名、回收站与压缩解压都会记录在这里。</div>';
    };
    wrap.querySelector('#lg-type').addEventListener('change', draw); wrap.querySelector('#lg-kw').addEventListener('input', draw);
    wrap.querySelector('#lg-clear').addEventListener('click', async () => { if (await Z.confirm({ title: '清空操作记录', message: '将清空全部操作记录，不影响任何文件。', okText: '清空', danger: true })) { await api.logClear(); list.length = 0; draw(); } });
    Z.modal({ title: '操作记录', body: wrap, cls: 'log-modal', width: 800, height: 520, icon: 'refresh', foot: [{ label: '关闭' }] });
    draw();
  };

  /* ---------------------------------- 快捷键一览 ---------------------------------- */
  Z.openShortcuts = () => {
    const rows = [
      ['打开文件夹…', ['Ctrl', 'O']], ['打开设置', ['Ctrl', ',']], ['聚焦搜索', ['Ctrl', 'Shift', 'F']],
      ['向右展开排布', ['Ctrl', '1']], ['向下展开排布', ['Ctrl', '2']], ['星形放射排布', ['Ctrl', '3']], ['手动摆放排布', ['Ctrl', '4']],
      ['缩小 / 放大', ['Ctrl', '-', '/', '+']], ['适配全部卡片', ['Ctrl', '0']], ['显示 / 隐藏侧栏', ['Ctrl', '\\']],
      ['快速查看选中文件', ['Space']], ['撤销 / 重做', ['Ctrl', 'Z', '/', 'Shift', 'Z']], ['命令面板', ['Ctrl', 'Shift', 'P']],
      ['重命名工作区', ['Ctrl', 'Shift', 'R']], ['操作记录', ['Ctrl', 'Shift', 'L']], ['全选卡片', ['Ctrl', 'A']],
      ['框选多卡', ['Shift', '拖动空白']], ['重命名所选文件', ['F2']], ['移到回收站', ['Delete']], ['复制 / 剪切 / 粘贴', ['Ctrl', 'C', '/', 'X', '/', 'V']],
      ['新建文件夹', ['Ctrl', 'Shift', 'N']], ['刷新全部卡片', ['F5']], ['快捷键一览', ['F1']],
      ['卡片便签抽屉', ['Ctrl', 'Shift', 'B']], ['显示 / 隐藏底部状态栏', ['Ctrl', 'Alt', 'S']], ['收起便签抽屉', ['Esc']],
    ];
    const body = `<div class="shortcut-grid">${rows.map(([n, ks]) => `<div class="sc-row"><span class="sc-name">${n}</span><span class="sc-keys">${ks.map((k) => k === '/' ? '<span style="color:var(--fg2)">/</span>' : `<span class="kbd">${k}</span>`).join('')}</span></div>`).join('')}</div><div class="hint" style="margin-top:12px">卡片间拖放可移动文件；按住 Ctrl 拖放为复制。拖动卡片标题栏可自由摆放（自动切换为手动排布）。缩放：Ctrl + 滚轮，或以鼠标位置为中心。空白处拖动为平移画布。</div>`;
    Z.modal({ title: '快捷键一览', body, width: 640, icon: 'keyboard', foot: [{ label: '关闭' }] });
  };

  /* ---------------------------------- 关于 ---------------------------------- */
  // 题诗与 macOS 原版 L10n.chinesePoem 保持一致（v2.6.x 四言版）
  Z.POEM = `层屉既启，摊卷以披。
目录分枝，一纸无歧。

枝生别条，同色为丝。
线牵来处，本末可知。

一格一隅，各安其宜。
拖过留白，落点无疑。

一帧存局，可以复追。
一辞索隐，散格可窥。

《史记·律书》曰：“角者，言万物皆有枝格如角也。”

枝格相交，一脉相随。`;
  // 「关于枝格」：应用标识、题诗与作者信息，文案与 macOS 原版 AboutWindowController 保持一致
  Z.openAbout = () => {
    const ver = Z.state.info?.version || '2.6.3';
    const body = `<div class="about-page">
      <div class="ab-header">${Z.logoSvg(112)}<div class="ab-title"><div class="ab-name">枝格</div><div class="ab-sub">画布式树状文件管理器</div><div class="ab-meta">版本 ${Z.esc(ver)} · Windows 版</div></div></div>
      <div class="ab-sep"></div>
      <div class="ab-h">小诗 · 枝格</div>
      <div class="ab-poem">${Z.POEM}</div>
      <div class="ab-sep"></div>
      <div class="ab-h">作者信息</div>
      <div class="ab-author">作者：大麦先生</div>
      <div class="ab-row"><span class="ab-k">邮箱：</span><span class="link" id="ab-mail">ntzyl@outlook.com</span></div>
      <div class="ab-row"><span class="ab-k">GitHub：</span><span class="link" id="ab-gh">https://github.com/cloudpen/zhige</span></div>
      <div class="ab-sep"></div>
      <div class="ab-hint">按住 Control 查看快捷键一览；Ctrl+Z 撤销，Ctrl+Shift+P 命令面板，Ctrl+Shift+L 查看操作记录。所有文件操作均在本机完成，不上传任何数据。</div>
    </div>`;
    Z.modal({ title: '关于枝格', body, width: 620, cls: 'about-modal', icon: 'note', foot: [{ label: '关闭' }] });
    const gh = document.getElementById('ab-gh'), mail = document.getElementById('ab-mail');
    gh && gh.addEventListener('click', () => api.openExternal('https://github.com/cloudpen/zhige'));
    mail && mail.addEventListener('click', () => api.openExternal('mailto:ntzyl@outlook.com'));
  };

  /* ---------------------------------- 命令面板 ---------------------------------- */
  Z.openPalette = () => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-mask';
    overlay.style.background = 'rgba(10,14,20,.28)';
    overlay.style.alignItems = 'flex-start';
    overlay.innerHTML = `<div id="palette"><input class="pal-input" placeholder="输入命令名称，例如：排布、整理、快照、侧栏、撤销…" spellcheck="false"><div class="pal-list"></div></div>`;
    root().appendChild(overlay);
    const input = overlay.querySelector('.pal-input'), listEl = overlay.querySelector('.pal-list');
    const cmds = (Z.getCommands ? Z.getCommands() : []).filter((c) => !c.hidden);
    let filtered = cmds, idx = 0;
    const score = (c, terms) => { const t = (c.title + ' ' + (c.keywords || '') + ' ' + (c.cat || '')).toLowerCase(); const tt = c.title.toLowerCase(); let s = 0; for (const term of terms) { if (!t.includes(term)) return -1; const p = tt.indexOf(term); s += p === 0 ? 30 : p > 0 ? 18 : 6; } return s; };
    const draw = () => {
      const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      filtered = cmds.map((c, i) => ({ c, s: terms.length ? score(c, terms) : 10 - i * 0.01 })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).map((x) => x.c);
      if (idx >= filtered.length) idx = 0;
      listEl.innerHTML = filtered.length ? filtered.map((c, i) => `<div class="pal-item ${i === idx ? 'sel' : ''}" data-i="${i}"><span class="pal-cat">${Z.esc(c.cat || '命令')}</span><span class="pal-title">${Z.esc(c.title)}</span>${c.key ? `<span class="pal-key">${c.key}</span>` : ''}</div>`).join('') : '<div class="pal-empty">没有匹配的命令</div>';
      const sel = listEl.querySelector('.sel'); sel && sel.scrollIntoView({ block: 'nearest' });
    };
    const close = () => { overlay.remove(); window.removeEventListener('keydown', onKey, true); };
    const run = (c) => { close(); setTimeout(() => c.run && c.run(), 0); };
    const onKey = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); close(); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); idx = Math.min(filtered.length - 1, idx + 1); draw(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      else if (ev.key === 'Enter') { ev.preventDefault(); if (filtered[idx]) run(filtered[idx]); }
    };
    input.addEventListener('input', () => { idx = 0; draw(); });
    input.addEventListener('keydown', onKey);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    listEl.addEventListener('click', (e) => { const it = e.target.closest('.pal-item'); if (it) run(filtered[Number(it.dataset.i)]); });
    listEl.addEventListener('mousemove', (e) => { const it = e.target.closest('.pal-item'); if (it && Number(it.dataset.i) !== idx) { idx = Number(it.dataset.i); listEl.querySelectorAll('.pal-item').forEach((x, i) => x.classList.toggle('sel', i === idx)); } });
    input.focus(); draw();
  };
})();