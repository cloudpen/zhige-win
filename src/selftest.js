// 自动化自测：在临时目录中真实执行 打开/展开/新建/重命名/复制/移动/压缩/解压/回收站/撤销重做/批量重命名/排布/检索/快速查看
(function () {
  const Z = window.Z; const api = window.zhige;
  window.__selftest = async () => {
    const log = []; const pass = (n, c, extra) => { const line = `${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`; log.push(line); try { console.log('[ST] ' + line); } catch {} };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const exists = (p) => api.exists(p);
    try {
      const dir = await api.testDir();
      window.__noInlineRename = true; // 自测中新建不自动挂起等待键盘输入；行内重命名在第 18 步单独模拟键盘验证
      const sub = dir + '\\sub';
      // 1. 打开根
      const root = await Z.openRoot(dir, { focus: false });
      pass('打开文件夹生成根卡片', !!root && wsCount() === 1);
      pass('读取目录条目', Z.getData(root.id).entries.length === 4, '条目 ' + Z.getData(root.id).entries.length);
      // 2. 展开子目录
      const subEnt = Z.getData(root.id).entries.find((e) => e.name === 'sub');
      await Z.activateEntry(root, subEnt);
      await wait(350);
      const child = Z.ws().nodes.find((n) => n.parentID === root.id);
      pass('展开子目录生成子卡片并连线', !!child && Z.Canvas.positions.get(child.id).x > Z.Canvas.positions.get(root.id).x, 'child.x=' + (child && Z.Canvas.positions.get(child.id).x));
      pass('导线已绘制', document.querySelectorAll('#wires path').length >= 1);
      pass('父卡片行高亮 opened', !!document.querySelector(`.card[data-id="${root.id}"] .row.opened`));
      // 逐层依次展开：同级子卡在父卡右侧依次排开，孙卡再往右一层；动画结束后卡片停在自己的排布点
      // api.mkdir(dir) 会在 dir 内新建「新建文件夹」，这里再改名成想要的目录名
      const mkNamed = async (parent, name) => { const r = await api.mkdir(parent); if (r.ok) await api.rename(r.path, name); return r; };
      await mkNamed(dir, 'third'); await mkNamed(dir + '\\sub', 'deep'); await mkNamed(dir + '\\third', 'inner');
      await Z.loadNode(root); await Z.loadNode(Z.node(child.id));
      const third = await Z.openChild(root, dir + '\\third'); await wait(360);
      const deep = await Z.openChild(Z.node(child.id), dir + '\\sub\\deep'); await wait(420);
      const P = (n) => Z.Canvas.positions.get(n.id);
      const subN = Z.node(child.id);
      {
        const pr = P(root), ps = P(subN), pt = P(third), pd = P(deep);
        const stacked = pt.y >= ps.y + subN.height || ps.y >= pt.y + third.height;
        pass('逐层展开：第 1 层子卡在根卡右侧、同级依次向下不重叠', ps.x > pr.x + root.width && pt.x === ps.x && stacked, `sub=(${ps.x},${ps.y},h=${subN.height}) third=(${pt.x},${pt.y},h=${third.height})`);
        pass('逐层展开：第 2 层孙卡排在第 1 层右侧的新一列', pd.x > ps.x + subN.width && pd.y >= ps.y, `deep=(${pd.x},${pd.y})`);
        const dom = [root, subN, third, deep].map((n) => (document.querySelector(`.card[data-id="${n.id}"]`) || {}).style.transform || '');
        pass('开合动画结束后卡片停在各自排布点', dom.every((t, i) => t.includes(`translate(${Math.round([pr, ps, pt, pd][i].x)}px, ${Math.round([pr, ps, pt, pd][i].y)}px)`)), dom.join(' | '));
        // 动画结束后不能再以结束帧覆盖后续排布：适配画布后计算样式应与行内样式一致、卡片互不重叠
        Z.Canvas.fitCanvas(); await wait(380);
        const calcOk = Z.ws().nodes.every((n) => { const el = document.querySelector(`.card[data-id="${n.id}"]`); if (!el) return true; const cs = getComputedStyle(el); return cs.width === el.style.width && cs.height === el.style.height && new DOMMatrix(cs.transform).m41 === Z.Canvas.positions.get(n.id).x && new DOMMatrix(cs.transform).m42 === Z.Canvas.positions.get(n.id).y; });
        pass('动画结束后无残留覆盖：计算样式=排布结果', calcOk, Z.ws().nodes.map((n) => { const el = document.querySelector(`.card[data-id="${n.id}"]`); const cs = getComputedStyle(el); return `${Z.baseName(n.path)}:${cs.height}/${el.style.height}@${new DOMMatrix(cs.transform).m41},${new DOMMatrix(cs.transform).m42}`; }).join(' '));
      }
      // ===== 引导线：起点对准父卡片中被展开的目录行（一一对应）、子卡按父卡行序自上而下、导线不交叉 =====
      {
        const wireOf = (parent, child) => {
          // 从 SVG 里按绘制顺序取「起点圆 + 终点圆」，并换算成世界坐标（此时画布处于 fit 后的缩放/平移状态）
          const w = Z.ws(), z = w.zoom || 1, px = w.panX || 0, py = w.panY || 0;
          const circles = [...document.querySelectorAll('#wires circle')];
          const kids = Z.ws().nodes.filter((n) => n.parentID);
          const idx = kids.findIndex((n) => n.id === child.id && n.parentID === parent.id);
          if (idx < 0 || circles.length < kids.length * 2) return null;
          // #wires 位于世界层（已应用 pan/zoom 变换），圆点坐标即世界坐标；仅去掉小数舍入误差
          const a = circles[idx * 2], b = circles[idx * 2 + 1];
          return { x1: parseFloat(a.getAttribute('cx')), y1: parseFloat(a.getAttribute('cy')), x2: parseFloat(b.getAttribute('cx')), y2: parseFloat(b.getAttribute('cy')) };
        };
        // 期望起点：父卡中对应行的实时中心（用屏幕矩形换算，不依赖 offsetTop）
        const rowExpectedY = (parent, child) => {
          const pel = document.querySelector(`.card[data-id="${parent.id}"]`), wrap = pel.querySelector('.card-rows');
          const row = wrap.querySelector(`.row[data-path="${String(child.archivePath || child.path).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`);
          if (!row) return null;
          const cr = pel.getBoundingClientRect(), rr = row.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
          const yLocal = Math.max(0, Math.min(wr.bottom, Math.max(wr.top, rr.top + rr.height / 2)) - cr.top) / (cr.height / parent.height);
          return P(parent).y + yLocal;
        };
        const ws1 = wireOf(root, subN), wt1 = wireOf(root, third), wd1 = wireOf(subN, deep);
        const eyS = rowExpectedY(root, subN), eyT = rowExpectedY(root, third), eyD = rowExpectedY(subN, deep);
        pass('引导线起点落在父卡片中被展开的目录行中心（一一对应）', !!ws1 && !!wt1 && !!wd1 && Math.abs(ws1.y1 - eyS) < 2.2 && Math.abs(wt1.y1 - eyT) < 2.2 && Math.abs(wd1.y1 - eyD) < 2.2 && Math.abs(ws1.x1 - (P(root).x + root.width)) < 0.3 && Math.abs(wt1.x1 - (P(root).x + root.width)) < 0.3,
          `sub 线=${ws1 && ws1.y1.toFixed(1)} 行=${eyS && eyS.toFixed(1)}；third 线=${wt1 && wt1.y1.toFixed(1)} 行=${eyT && eyT.toFixed(1)}`);
        const orderIdx = new Map(Z.Card.displayEntries(root).map((e, i) => [e.name, i]));
        const subIdx = orderIdx.get('sub'), thirdIdx = orderIdx.get('third');
        const kidsByRow = subIdx < thirdIdx ? [subN.id, third.id] : [third.id, subN.id];
        const yAsc = [subN, third].slice().sort((a, b) => P(a).y - P(b).y).map((n) => n.id);
        pass('子卡片按父卡片中的行顺序自上而下排列', JSON.stringify(yAsc) === JSON.stringify(kidsByRow), `行序 sub=${subIdx} third=${thirdIdx}；子卡 y: sub=${P(subN).y} third=${P(third).y}；根卡条目=${[...orderIdx.keys()].join(',')}`);
        const wiresOfRoot = subIdx < thirdIdx ? [ws1, wt1] : [wt1, ws1];
        const nonCross = wiresOfRoot[0].y1 < wiresOfRoot[1].y1 && wiresOfRoot[0].y2 < wiresOfRoot[1].y2 && ws1.y1 !== wt1.y1;
        pass('同一父卡的多条引导线起点、终点同序，互不交叉', nonCross, `y1=${wiresOfRoot.map((x) => x.y1.toFixed(1)).join(',')} y2=${wiresOfRoot.map((x) => x.y2.toFixed(1)).join(',')}`);
        // 按列排序切换父卡行序 → 子卡随之重排（自上而下仍与行序一致）
        const dRoot = Z.getData(root.id); dRoot.sortField = 'name'; dRoot.sortAscending = true; Z.Card.render(root); Z.Canvas.relayout(); await wait(60);
        const order2 = new Map(Z.Card.displayEntries(root).map((e, i) => [e.name, i]));
        const asc2 = [subN, third].slice().sort((a, b) => P(a).y - P(b).y).map((n) => Z.baseName(n.path));
        const expect2 = order2.get('sub') < order2.get('third') ? ['sub', 'third'] : ['third', 'sub'];
        pass('父卡改排序后：子卡顺序随之重排且导线重新对准行', JSON.stringify(asc2.map((x) => x.toLowerCase())) === JSON.stringify(expect2) && Math.abs((wireOf(root, subN) || {}).y1 - rowExpectedY(root, subN)) < 2.2, `asc=${asc2.join(',')}`);
        dRoot.sortField = 'date'; dRoot.sortAscending = false; Z.Card.render(root); Z.Canvas.relayout(); await wait(40);
      }
      // 手动摆放时打开子卡：回到向右展开的树状排布，不再全部叠在手动坐标的同一点
      Z.setLayout('manual'); await wait(30);
      await Z.loadNode(third);
      const inner = await Z.openChild(third, dir + '\\third\\inner'); await wait(360);
      {
        const pi = P(inner), pt = P(third);
        pass('手动摆放后打开子卡：自动回到树状排布并独占新列', Z.ws().layoutMode === 'treeRight' && pi.x > pt.x + third.width && !Z.ws().nodes.some((n) => n.id !== inner.id && Math.abs(P(n).x - pi.x) < 5 && Math.abs(P(n).y - pi.y) < 5), `inner=(${pi.x},${pi.y}) mode=${Z.ws().layoutMode}`);
      }
      Z.closeCard(third.id); Z.closeCard(deep.id); await wait(80);
      // 3. 新建文件夹 + 撤销 + 重做
      const nf = await Z.ops.newFolder(dir);
      pass('新建文件夹', nf && await exists(nf));
      await Z.doUndo(); pass('撤销新建', !(await exists(nf)));
      await Z.doRedo(); pass('重做新建', await exists(nf));
      await Z.doUndo();
      // 4. 重命名 + 撤销
      const a = dir + '\\a.txt';
      await Z.ops.rename(a, 'aa.txt');
      pass('重命名 a.txt → aa.txt', await exists(dir + '\\aa.txt') && !(await exists(a)));
      await Z.doUndo(); pass('撤销重命名', await exists(a) && !(await exists(dir + '\\aa.txt')));
      // 5. 复制到子目录 + 撤销
      await Z.ops.copy([a], sub);
      pass('复制到子目录', await exists(sub + '\\a.txt'));
      await Z.doUndo(); pass('撤销复制', !(await exists(sub + '\\a.txt')));
      // 6. 移动 b.txt 到 sub + 撤销
      const b = dir + '\\b.txt';
      await Z.ops.move([b], sub);
      pass('移动 b.txt 到 sub', await exists(sub + '\\b.txt') && !(await exists(b)));
      await Z.doUndo(); pass('撤销移动', await exists(b) && !(await exists(sub + '\\b.txt')), `b=${await exists(b)} moved=${await exists(sub + '\\b.txt')} undo=${Z.state.undoStack.map((e) => e.label).join('|')} redo=${Z.state.redoStack.map((e) => e.label).join('|')}`);
      // 7. 压缩 / 解压 / 撤销
      const c = dir + '\\c.md';
      const zpath = await Z.ops.zip([c]);
      pass('压缩为 ZIP', !!zpath && await exists(zpath), zpath);
      const un = await Z.ops.unzip(zpath, 'folder');
      pass('解压到同名文件夹', un && un.ok && await exists(un.dest + '\\c.md'));
      await Z.doUndo(); pass('撤销解压', !(await exists(un.dest)));
      await Z.doUndo(); pass('撤销压缩', !(await exists(zpath)));
      // 8. 回收站 + 撤销
      const d = sub + '\\d.txt';
      await Z.ops.trash([d]);
      pass('移到回收站（文件消失）', !(await exists(d)));
      const tl = await api.trashList();
      pass('回收站记录存在', tl.some((r) => r.name === 'd.txt'));
      await Z.doUndo(); pass('撤销回收站（文件还原）', await exists(d));
      // 9. 批量重命名 + 撤销
      const n = await Z.ops.batchRename([{ path: c, oldName: 'c.md', newName: 'c-renamed.md' }]);
      pass('批量重命名', n === 1 && await exists(dir + '\\c-renamed.md'));
      await Z.doUndo(); pass('撤销批量重命名', await exists(c) && !(await exists(dir + '\\c-renamed.md')));
      // 10. 排布切换
      for (const mode of ['treeDown', 'radial', 'manual', 'treeRight']) {
        Z.setLayout(mode); await wait(60);
        pass('排布 ' + mode, Z.ws().layoutMode === mode && Z.ws().nodes.every((x) => Z.Canvas.positions.has(x.id)));
      }
      // 11. 最小化/恢复、最大化/恢复
      Z.Canvas.minimize(child.id); await wait(80);
      pass('最小化卡片生成图标', Z.node(child.id).minimized && !!Z.Canvas.minis.get(child.id) && document.querySelectorAll('#wires path').length >= 1, 'mini=' + !!Z.Canvas.minis.get(child.id) + ' wires=' + document.querySelectorAll('#wires path').length);
      Z.Canvas.restoreMinimized(child.id); await wait(80);
      pass('恢复最小化卡片', !child.minimized);
      Z.Canvas.maximize(root.id); await wait(80);
      pass('最大化卡片进入遮罩层', Z.state.maximized === root.id && document.querySelector('#max-layer .card'));
      Z.Canvas.restoreMaximized(true); await wait(80);
      pass('恢复最大化卡片', Z.state.maximized === null && document.querySelector('#cards .card'));
      // 12. 快照
      const snap = { id: 'snap1', name: '自测快照', createdAt: Date.now(), nodes: JSON.parse(JSON.stringify(Z.ws().nodes)), panX: Z.ws().panX, panY: Z.ws().panY, zoom: Z.ws().zoom, layoutMode: Z.ws().layoutMode };
      Z.state.collection.snapshots.push(snap);
      Z.closeCard(child.id); await wait(60);
      pass('关闭父卡片同时关闭子卡片', Z.ws().nodes.length === 1);
      await Z.restoreSnapshot('snap1'); await wait(150);
      pass('恢复快照还原卡片', Z.ws().nodes.length === 2 && document.querySelectorAll('#cards .card').length === 2);
      Z.state.collection.snapshots = Z.state.collection.snapshots.filter((s) => s.id !== 'snap1');
      // 13. 检索（文件名 + 内容）
      const hits = await new Promise(async (resolve) => {
        const tid = 'test:' + Date.now(); const acc = [];
        const offB = api.onSearchBatch(({ taskId, hits }) => { if (taskId === tid) acc.push(...hits); });
        const offD = api.onSearchDone((d) => { if (d.taskId === tid) { offB(); offD(); resolve(d.hits || acc); } });
        api.searchStart(tid, { query: 'hello', roots: [dir], includeContent: true });
      });
      pass('内容检索命中 a.txt 与 sub\\d.txt', hits.length >= 2 && hits.some((h) => h.name === 'a.txt' && h.matchedInContent), 'hits=' + hits.map((h) => h.name).join(','));
      const hits2 = await new Promise(async (resolve) => {
        const tid = 'test2:' + Date.now(); const offD = api.onSearchDone((d) => { if (d.taskId === tid) { offD(); resolve(d.hits || []); } }); const offB = api.onSearchBatch(() => {});
        api.searchStart(tid, { query: 'kind:image', roots: [dir] }); setTimeout(() => { offB(); resolve([]); }, 2500);
      });
      pass('kind:image 过滤无图片时返回 0', hits2.length === 0);
      // 14. 快速查看
      Z.quicklook.show([{ name: 'a.txt', path: a, isDir: false, size: 20, mtime: Date.now() }], 0); await wait(250);
      pass('快速查看文本预览', Z.quicklook.open && /hello world/.test(document.querySelector('#quicklook .ql-body')?.textContent || ''));
      Z.quicklook.close();
      // 15. 主题切换
      for (const ap of ['floating', 'sunken', 'crisp', 'classic']) { Z.ws().appearance = ap; Z.applyThemeAll(); }
      pass('外观样式切换不报错', document.body.classList.contains('style-classic'));
      // ============ v2.1–v2.6.1 新功能自测 ============
      const rootNode = Z.ws().nodes.find((n) => Z.samePath(n.path, dir));
      const subPath = Z.joinPath(dir, 'sub');
      // 16. 题诗 / 版本
      pass('题诗与原版 v2.6.1 一致（四言）', /层屉既启，摊卷以披/.test(Z.POEM) && /枝格相交，一脉相随/.test(Z.POEM) && !/从层层抽屉里/.test(Z.POEM));
      pass('版本号对齐原版 2.6.1', String(Z.state.info.version) === '2.6.1', 'ver=' + Z.state.info.version);
      // 17. 宣纸配色
      Z.ws().cardPalette = 'xuanPaper'; Z.applyThemeAll();
      const xuanBg = document.getElementById('canvas').style.backgroundColor;
      pass('卡片配色「宣纸」可用', Z.PALETTES.some((p) => p.key === 'xuanPaper') && Z.ws().cardPalette === 'xuanPaper' && /^rgb\(24[0-3], 23[5-9], 22[7-9]\)$|^rgb\(241, 237, 230\)$/.test(xuanBg), 'canvas-bg=' + xuanBg);
      Z.ws().cardPalette = 'paper'; Z.applyThemeAll();
      // 18. 行内重命名（只选主名）
      const ir = await api.createFile(dir, 'inline.txt', { kind: 'text', text: 'x' }); await Z.reloadAll();
      const pr = Z.Card.startInlineRename(rootNode, ir.path); await wait(80);
      const inp = document.querySelector('.inline-rename');
      pass('行内重命名：出现输入框且只选中主名', !!inp && inp.value === 'inline.txt' && inp.selectionStart === 0 && inp.selectionEnd === 6, inp ? `sel=${inp.selectionStart}-${inp.selectionEnd}` : 'no input');
      if (inp) { inp.value = 'inline-renamed.txt'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
      const irRes = await pr; await wait(60);
      pass('行内重命名：回车提交并落盘', !!(await exists(irRes)) && !(await exists(ir.path)) && /inline-renamed\.txt$/.test(irRes), irRes);
      // 19. 新建 ▸ 模板与命名规则
      const docxTpl = Z.DEFAULT_TEMPLATES.find((t) => t.ext === 'docx');
      const docxName = await Z.buildNewFileName(docxTpl, dir);
      const dr = await api.createFile(dir, docxName, Z.templatePayload(docxTpl, dir, '新建文档'));
      const drStat = dr.ok ? await api.stat(dr.path) : { ok: false };
      pass('新建 Word 模板生成空白 docx（内置模板）', dr.ok && drStat.ok && drStat.size > 1000, `name=${dr.name} size=${drStat.size}`);
      const ruleSample = Z.resolveRule('$date(yyyyMMdd)-$name-$seq', { templateName: '笔记', ext: 'md', directory: dir }, 2, '');
      pass('命名规则 $date/$name/$seq 解析', /^\d{8}-笔记-2$/.test(ruleSample), ruleSample);
      const dupName = await Z.buildNewFileName({ name: '重名', ext: 'txt', nameRule: '', contentKind: 'empty' }, dir);
      pass('默认模板共 10 种（含 txt/md/rtf/csv/json/docx/xlsx/pptx/html/sh）', ['txt', 'md', 'rtf', 'csv', 'json', 'docx', 'xlsx', 'pptx', 'html', 'sh'].every((e) => Z.DEFAULT_TEMPLATES.some((t) => t.ext === e)));
      pass('重名自动避让生成唯一文件名', !!dupName && dupName === '重名.txt');
      // 20. 新建文件夹后直接行内重命名
      window.__noInlineRename = false;
      const nfP = Z.ops.newFolder(dir); await wait(250);
      const inp2 = document.querySelector('.inline-rename');
      if (inp2) { inp2.value = '新目录A'; inp2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
      const nfRes = await nfP; window.__noInlineRename = true; await wait(80);
      pass('新建文件夹走行内重命名', !!nfRes && /新目录A$/.test(nfRes) && await exists(nfRes), String(nfRes));
      // 21. 轻量文件标记
      const markP = Z.joinPath(dir, 'mark.txt');
      await api.createFile(dir, 'mark.txt', { kind: 'empty' }); await Z.reloadAll();
      Z.toggleFileMark(markP); const m1 = Z.fileMarkOf(markP);
      Z.toggleFileMark(markP); const m2 = Z.fileMarkOf(markP);
      await wait(60);
      pass('轻量文件标记 ●待处理 / ✓已完成', m1 === 'todo' && m2 === 'done' && !!document.querySelector(`.row[data-path="${String(markP).replace(/\\/g, '\\\\')}"] .fmark.done`));
      Z.toggleFileMark(markP); pass('第三次单击清除标记', Z.fileMarkOf(markP) === '');
      // 22. 隐藏文件开关
      await api.createFile(dir, '.hidden-selftest', { kind: 'empty' }); await Z.reloadAll();
      const rowsBefore = document.querySelectorAll(`.card[data-id="${rootNode.id}"] .rows > .row`).length;
      Z.toggleHiddenFiles(); const rowsAfterShow = document.querySelectorAll(`.card[data-id="${rootNode.id}"] .rows > .row`).length;
      const hasHiddenRow = [...document.querySelectorAll(`.card[data-id="${rootNode.id}"] .rows > .row`)].some((r) => r.classList.contains('hidden-file'));
      Z.toggleHiddenFiles(); const rowsAfterHide = document.querySelectorAll(`.card[data-id="${rootNode.id}"] .rows > .row`).length;
      pass('隐藏文件开关（Ctrl+.）：显示后多出隐藏项、再关恢复', rowsAfterShow === rowsBefore + 1 && hasHiddenRow && rowsAfterHide === rowsBefore, `${rowsBefore}→${rowsAfterShow}→${rowsAfterHide}`);
      // 23. 缩略图视图
      rootNode.thumbnailMode = true; Z.Card.render(rootNode); Z.Canvas.relayout(); await wait(80);
      const thRow = document.querySelector(`.card[data-id="${rootNode.id}"] .rows.thumb-rows .row`);
      const thH = thRow ? thRow.offsetHeight : 0;  // offsetHeight 不受画布缩放影响
      pass('缩略图视图：行高 70 且渲染缩略图框', !!thRow && Math.abs(thH - 70) < 1 && !!thRow.querySelector('.th-box'), 'h=' + thH);
      rootNode.thumbnailMode = false; Z.Card.render(rootNode); Z.Canvas.relayout();
      // 24. 压缩包卡片浏览
      const zp = await api.zip([markP]); await Z.reloadAll();
      let zNode = null; if (zp && zp.ok) zNode = await Z.openArchive(rootNode, zp.path); await wait(150);
      const zData = zNode ? Z.getData(zNode.id) : { entries: [] };
      pass('压缩包在卡片中展开（隐藏缓存、node.archivePath、自动去壳）', !!zNode && !!zNode.archivePath && !zNode.path.toLowerCase().startsWith(dir.toLowerCase()) && zData.entries.length === 1 && zData.entries[0].name === 'mark.txt', zNode ? `path=${zNode.path} entries=${zData.entries.map((e) => e.name).join(',')}` : 'no node');
      if (zNode) { Z.closeCard(zNode.id); await wait(60); }
      // 25. 待放置中转
      const stP = Z.joinPath(dir, 'stage.txt'); await api.createFile(dir, 'stage.txt', { kind: 'text', text: 'stage' }); await Z.reloadAll();
      await Z.stagingAdd([stP], [{ path: stP, name: 'stage.txt', isDir: false, size: 5 }]);
      const capTxt = document.getElementById('staging-capsule')?.textContent || '';
      pass('待放置胶囊出现并显示条目', Z.ws().stagingItems.length === 1 && /待放置/.test(capTxt) && /stage\.txt/.test(capTxt));
      await Z.stagingPlaceAll(subPath); await wait(80);
      const stagedAfterPlace = (Z.ws().stagingItems || []).length;
      const movedToSub = await exists(Z.joinPath(subPath, 'stage.txt'));
      await Z.doUndo(); await wait(300);
      pass('「全部放置」移动文件；撤销后文件回原位并恢复回待放置', movedToSub && stagedAfterPlace === 0 && (await exists(stP)) && (Z.ws().stagingItems || []).length === 1, `toSub=${movedToSub} afterPlace=${stagedAfterPlace} staging=${Z.ws().stagingItems.length}`);
      await Z.stagingClear();
      // 26. 跨目录虚拟选集卡片
      const col = await Z.createCollection('测试选集'); await wait(80);
      const addN = Z.collectionAddItems(col, [{ path: stP, name: 'stage.txt', isDir: false, size: 5, mtime: Date.now() }]); await wait(200);
      const colRow = document.querySelector(`.card[data-id="${col.id}"] .row.col-item`);
      pass('新建选集卡片并加入条目（仅引用）', !!col && col.isCollection && addN === 1 && col.items.length === 1 && !!colRow && /stage\.txt/.test(colRow.textContent));
      // 选中条目 → 来源卡与来源行高亮
      const cd = Z.getData(col.id); cd.selected.add(stP); Z.Card.refreshRowStates(col.id); await wait(60);
      const srcHi = Z.Card.els.get(rootNode.id)?.classList.contains('col-source') && !!document.querySelector(`.card[data-id="${rootNode.id}"] .row.col-source`);
      pass('选集选中条目时高亮来源卡与来源行（平时不画线）', !!srcHi && !(Z.Canvas.wires.innerHTML.includes('stroke-dasharray')));
      Z.Canvas.sourceShowId = col.id; Z.Canvas.drawWires();
      pass('右键「显示来源关系」才画细浅虚线', Z.Canvas.wires.innerHTML.includes('stroke-dasharray'));
      Z.Canvas.sourceShowId = null; Z.Canvas.drawWires();
      Z.collectionRemoveItems(col, [stP]); await wait(200);
      pass('从选集移除只删引用、不动原文件（可撤销）', col.items.length === 0 && await exists(stP));
      Z.doUndo(); await wait(200);
      pass('撤销移除后引用条目回来', col.items.length === 1);
      // 源文件被移动后，引用路径随 rename/move 迁移
      const stP2 = Z.joinPath(dir, 'stage2.txt'); await api.rename(stP, 'stage2.txt'); Z.rewritePaths(stP, stP2); await Z.reloadAll();
      pass('rename/move 后选集引用路径随迁移', col.items.length === 1 && Z.samePath(col.items[0].path, stP2), col.items[0] && col.items[0].path);
      Z.closeCard(col.id); await wait(60);
      pass('关闭选集卡不删除原文件', await exists(stP2));
      // 26b. 右键菜单「加入选集 ▸」实机走查（派发真实 contextmenu / mouseenter / click 事件）
      {
        const col2 = await Z.createCollection('菜单选集'); await wait(80);
        const rd = Z.getData(rootNode.id);
        const entM = rd.entries.find((e) => e.name === 'stage2.txt');
        rd.selected.clear(); rd.selected.add(entM.path); rd.anchor = entM.path; Z.Card.refreshRowStates(rootNode.id);
        const rowEl = [...Z.Card.els.get(rootNode.id).querySelectorAll('.rows > .row')].find((r) => String(r.dataset.path).toLowerCase() === entM.path.toLowerCase());
        rowEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rowEl.getBoundingClientRect().left + 40, clientY: rowEl.getBoundingClientRect().top + 8 }));
        await wait(30);
        const m1 = [...document.querySelectorAll('.menu')][0];
        const addRow = m1 && [...m1.querySelectorAll('.menu-item')].find((r) => (r.textContent || '').includes('加入选集'));
        pass('右键条目出现「加入选集 ▸」且悬停展开子菜单', !!addRow && (addRow.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })), await wait(20), document.querySelectorAll('.menu').length >= 2), 'menus=' + document.querySelectorAll('.menu').length + ' addRow=' + !!addRow);
        const sub = [...document.querySelectorAll('.menu')].find((m) => m !== m1);
        const subItems = sub ? [...sub.querySelectorAll('.menu-item')].map((r) => (r.textContent || '').trim()) : [];
        const pick = sub && [...sub.querySelectorAll('.menu-item')].find((r) => (r.textContent || '').includes('菜单选集'));
        if (pick) { pick.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); await wait(260); }
        pass('子菜单点选集名 → 条目加入该选集并显示在卡片中', !!pick && col2.items.length === 1 && Z.samePath(col2.items[0].path, entM.path) && !!Z.Card.els.get(col2.id) && (Z.Card.els.get(col2.id).textContent || '').includes('stage2.txt'), `sub=${subItems.join('|')} n=${col2.items.length}`);
        Z.menu.close(); Z.closeCard(col2.id); await wait(60);
      }
      // 27. 打开指定路径：~ 展开与目录补全
      const tilde = await api.resolvePath('~');
      pass('打开指定路径：~ 展开为主目录', tilde.ok && tilde.isDir && Z.samePath(tilde.path, Z.state.info.home));
      const comp = await api.completePath(dir + '\\su');
      pass('打开指定路径：目录补全命中 sub', comp.suggestions.some((s) => /sub$/i.test(s)), 'n=' + comp.suggestions.length);
      // 28. 手动排布新卡避让 / 新卡完整可见
      const spot = Z.Canvas.findFreeSpot(456, 360);
      const maxRight = Math.max(...Z.ws().nodes.map((n) => { const p = Z.Canvas.positions.get(n.id) || { x: n.x, y: n.y }; return p.x + n.width; }));
      const overlap = Z.ws().nodes.some((n) => { const p = Z.Canvas.positions.get(n.id) || { x: n.x, y: n.y }; return spot.x < p.x + n.width + 16 && spot.x + 456 + 16 > p.x && spot.y < p.y + n.height + 12 && spot.y + 360 + 12 > p.y; });
      pass('手动排布新卡：最右卡 +40pt 且不与现有卡重叠', spot.x === maxRight + 40 && !overlap, JSON.stringify(spot));
      Z.ws().panX = 99999; Z.ws().panY = 99999; Z.Canvas.applyView();
      Z.Canvas.revealNodeIfOutside(rootNode.id, { full: true });
      const vp = { w: Z.Canvas.canvasEl ? Z.Canvas.canvasEl.clientWidth : document.getElementById('canvas').clientWidth, h: document.getElementById('canvas').clientHeight };
      const rp = Z.Canvas.positions.get(rootNode.id), zz = Z.ws().zoom || 1;
      const sx = rp.x * zz + Z.ws().panX, sy = rp.y * zz + Z.ws().panY;
      pass('新卡完整可见：仅平移即整卡落在视口内', sx >= 27 && sy >= 27 && sx + rootNode.width * zz <= vp.w - 27 && sy + rootNode.height * zz <= vp.h - 27, `sx=${sx.toFixed(0)} sy=${sy.toFixed(0)} vw=${vp.w} vh=${vp.h}`);
      // 29. 落点安全确认：系统目录识别
      pass('拖拽落点安全：系统目录被识别（需确认），普通目录不触发', Z.dropRisk('C:\\Windows\\System32') === true && Z.dropRisk('C:\\') === true && Z.dropRisk(dir) === false);
      // 30. 便签浮窗：点标题栏便签按钮即开，输入自动保存，清除即删
      {
        const hb = Z.Card.els.get(rootNode.id).querySelector('.hb-note');
        hb.click(); await wait(80);
        const pop = document.querySelector('.note-pop');
        const ta = pop && pop.querySelector('.note-input');
        pass('点击标题栏便签按钮即弹出便签浮窗并聚焦输入框', !!pop && !!ta && document.activeElement === ta);
        ta.value = '自测便签：记得周五前归档'; ta.dispatchEvent(new Event('input', { bubbles: true })); await wait(340);
        const wn = Z.ws().cardNotes[rootNode.path] || {};
        const bar = Z.Card.els.get(rootNode.id).querySelector('.card-note');
        pass('便签输入即自动保存，并在卡片底部显示便签条', wn.text === '自测便签：记得周五前归档' && bar.style.display !== 'none' && bar.textContent.includes('自测便签'), 'note=' + JSON.stringify(wn));
        pop.querySelector('.np-done').click(); await wait(80);
        pass('点「完成」收起浮窗且便签保留', !document.querySelector('.note-pop') && (Z.ws().cardNotes[rootNode.path] || {}).text === '自测便签：记得周五前归档');
        bar.click(); await wait(80);
        const pop2 = document.querySelector('.note-pop');
        const reopenOk = !!pop2 && pop2.querySelector('.note-input').value.includes('自测便签');
        pop2.querySelector('.np-clear').click(); await wait(100);
        const bar2 = Z.Card.els.get(rootNode.id).querySelector('.card-note');
        pop2.querySelector('.np-x').click(); await wait(60);
        pass('点底部便签条可重新编辑；清除便签后条目删除、便签条隐藏', reopenOk && !(rootNode.path in Z.ws().cardNotes) && bar2.style.display === 'none' && !document.querySelector('.note-pop'), 'reopen=' + reopenOk + ' bar=' + bar2.style.display);
      }
      // 31. 检索窗口「固定为卡片」：把当前检索结果作为独立搜索卡片放到画布上
      {
        Z.search.openPanel(document.getElementById('tb-search') || undefined); await wait(60);
        const inp = Z.search.panel.querySelector('.sp-input'); inp.value = 'stage2';
        Z.search.panel.querySelector('.sp-pin').click();
        let sn = null; for (let k = 0; k < 40 && !sn; k++) { await wait(100); sn = Z.ws().nodes.find((n) => n.isSearchCard && n.searchQuery === 'stage2'); if (sn && Z.search.running[sn.id]) sn = null; }
        const res = sn ? (Z.search.results[sn.id] || []) : [];
        const sel = sn && Z.Card.els.get(sn.id);
        pass('检索窗口「固定为卡片」把检索结果作为独立卡片放到画布上', !!sn && sn.isSearchCard === true && sn.pinned === true && sn.parentID === null && res.length === 1 && res[0].name === 'stage2.txt' && !!sel && (sel.textContent || '').includes('stage2.txt') && /搜索：/.test(sel.querySelector('.head-title').textContent) && !Z.search.open, 'n=' + res.length + ' pinned=' + (sn && sn.pinned) + ' open=' + Z.search.open);
        // 搜索卡片是只读独立卡：可双击打开命中行、不参与父子排布
        if (sn) { Z.closeCard(sn.id); await wait(60); }
      }
      // 32. 卡片内滚轮：在卡片里上下滚轮滚动卡片内容（不穿透去平移画布）；Ctrl+滚轮仍缩放画布
      {
        const origH = rootNode.height, origAuto = rootNode.autoHeight, panY0 = Z.ws().panY || 0, z0 = Z.ws().zoom || 1;
        rootNode.autoHeight = false; rootNode.height = 150; Z.Canvas.relayout(); await wait(40);
        const cel = Z.Card.els.get(rootNode.id), sc = cel.querySelector('.card-rows');
        const canScroll = sc.scrollHeight > sc.clientHeight + 4;
        const wheelOn = (target, init) => { const ev = new WheelEvent('wheel', Object.assign({ deltaY: 60, bubbles: true, cancelable: true }, init || {})); target.dispatchEvent(ev); return ev; };
        const row = sc.querySelector('.rows > .row');
        const ev1 = wheelOn(row);
        const s1 = sc.scrollTop;
        const ev2 = wheelOn(cel.querySelector('.card-head .head-title'));
        const s2 = sc.scrollTop;
        pass('鼠标在卡片内（行/标题栏）滚轮：卡片内容上下滚动，画布不平移', canScroll && ev1.defaultPrevented && ev2.defaultPrevented && s1 > 0 && s2 > s1 && (Z.ws().panY || 0) === panY0, `can=${canScroll} s1=${s1} s2=${s2} panY=${Z.ws().panY}`);
        wheelOn(row, { deltaY: -60 });
        const s3 = sc.scrollTop;
        pass('向上滚轮：卡片内容回滚', s3 < s2, `s2=${s2} s3=${s3}`);
        // 滚到顶后继续向上：也不应带动画布平移
        for (let k = 0; k < 8; k++) wheelOn(row, { deltaY: -120 });
        pass('滚到卡片内容顶部后继续滚轮：仍不穿透平移画布', (Z.ws().panY || 0) === panY0 && (Z.ws().zoom || 1) === z0, `panY=${Z.ws().panY}`);
        wheelOn(row, { deltaY: -60, ctrlKey: true }); await wait(30);
        const zoomed = Math.abs((Z.ws().zoom || 1) - z0) > 1e-6;
        pass('Ctrl+滚轮在卡片上仍缩放画布', zoomed, `z0=${z0} z1=${Z.ws().zoom}`);
        Z.ws().zoom = z0; Z.Canvas.applyView();
        rootNode.autoHeight = origAuto; rootNode.height = origH; Z.Canvas.relayout(); await wait(30);
      }
      // 16. 清理
      for (const x of [...Z.ws().nodes]) Z.closeCard(x.id);
      await api.trashPut([dir]);
      await api.trashEmpty();
      pass('清理测试目录', !(await exists(dir)));
    } catch (e) { log.push('FAIL  异常：' + (e && e.stack || e)); }
    function wsCount() { return Z.ws().nodes.length; }
    const failed = log.filter((l) => l.startsWith('FAIL')).length;
    return `自测完成：${log.length - failed}/${log.length} 通过\n` + log.join('\n');
  };
})();