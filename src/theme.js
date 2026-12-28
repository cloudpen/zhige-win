// 主题、配色与外观：把 枝格 的四套外观 / 七套卡片配色 / 画布背景计算为 CSS 变量
(function () {
  const Z = (window.Z = window.Z || {});
  const rgb = (r, g, b, a = 1) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const hex2rgb = (hex) => { const v = parseInt(hex.replace('#', ''), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => x / 255); };

  Z.APPEARANCES = [
    { key: 'classic', label: '经典' }, { key: 'floating', label: '悬浮' }, { key: 'sunken', label: '嵌合' }, { key: 'crisp', label: '清爽' },
  ];
  Z.THEMES = [{ key: 'system', label: '跟随系统' }, { key: 'light', label: '浅色' }, { key: 'dark', label: '深色' }];
  Z.PALETTES = [
    { key: 'paper', label: '雅白' }, { key: 'xuanPaper', label: '宣纸' }, { key: 'mist', label: '雾蓝' }, { key: 'celadon', label: '青瓷' }, { key: 'mauve', label: '藕荷' },
    { key: 'sandstone', label: '砂岩' }, { key: 'slate', label: '岩灰' }, { key: 'ink', label: '墨玉' },
  ];
  // 浅色 / 深色：(tint, cardMix, headerMix, canvasMix)
  const TINTS = {
    paper: null,
    mist: { light: ['#b8d1eb', 0.58, 0.72, 0.18], dark: ['#294563', 0.52, 0.62, 0.16] },
    celadon: { light: ['#c7e3d1', 0.55, 0.68, 0.16], dark: ['#294f3d', 0.50, 0.60, 0.14] },
    mauve: { light: ['#e6cce0', 0.52, 0.66, 0.16], dark: ['#4f364d', 0.48, 0.58, 0.14] },
    sandstone: { light: ['#f0d9b8', 0.55, 0.68, 0.18], dark: ['#57422e', 0.48, 0.58, 0.14] },
    slate: { light: ['#d1d6db', 0.60, 0.72, 0.20], dark: ['#363b42', 0.50, 0.60, 0.15] },
    ink: { light: ['#21262b', 0.96, 0.96, 0.06], dark: ['#172424', 0.92, 0.92, 0.10] },
  };
  Z.CANVAS_BACKGROUNDS = [
    { key: 'theme', label: '跟随主题' }, { key: 'paper', label: '宣纸', color: '#f1ede6' }, { key: 'mist', label: '雾蓝', color: '#dde4e9' },
    { key: 'celadon', label: '青瓷', color: '#dde6e0' }, { key: 'sand', label: '砂岩', color: '#e8dfd1' }, { key: 'ink', label: '墨玉', color: '#262a2e' },
    { key: 'charcoal', label: '玄灰', color: '#1c1e22' }, { key: 'custom', label: '自定义…' },
  ];
  Z.PATTERNS = [{ key: 'dots', label: '点阵' }, { key: 'grid', label: '网格' }, { key: 'crosses', label: '十字' }];

  const WHITE = [1, 1, 1];
  function base(isDark, crisp) {
    if (crisp && isDark) return {
      canvas: [0.095, 0.105, 0.120], sidebar: [0.112, 0.122, 0.140], card: [0.125, 0.135, 0.152], cardHeader: [0.125, 0.135, 0.152],
      separator: ['rgba(255,255,255,.08)'], primary: [0.93, 0.94, 0.96], secondary: [0.58, 0.61, 0.66], dot: 'rgba(255,255,255,.08)',
      rowSelected: 'rgba(64,115,179,.36)', rowStripe: 'rgba(255,255,255,.035)', rowHover: 'rgba(255,255,255,.05)', sidebarSelected: 'rgba(64,115,179,.32)',
      branchRowAlpha: 0.22, connectionAlpha: 0.78, sep: 'rgba(255,255,255,.08)',
    };
    if (crisp) return {
      canvas: WHITE, sidebar: [0.958, 0.964, 0.974], card: WHITE, cardHeader: WHITE, primary: [0.14, 0.16, 0.19], secondary: [0.44, 0.47, 0.52],
      dot: 'rgba(0,0,0,.07)', rowSelected: 'rgba(77,140,224,.18)', rowStripe: [0.960, 0.968, 0.980], rowHover: 'rgba(0,0,0,.03)', sidebarSelected: 'rgba(77,140,224,.16)',
      branchRowAlpha: 0.16, connectionAlpha: 0.78, sep: 'rgba(0,0,0,.07)',
    };
    if (isDark) return {
      canvas: [0.115, 0.120, 0.130], sidebar: [0.125, 0.130, 0.140], card: [0.135, 0.140, 0.150], cardHeader: [0.155, 0.160, 0.172], primary: [0.92, 0.92, 0.91], secondary: [0.60, 0.61, 0.63],
      dot: 'rgba(255,255,255,.11)', rowSelected: [0.16, 0.29, 0.44], rowStripe: 'rgba(255,255,255,.045)', rowHover: 'rgba(255,255,255,.05)', sidebarSelected: [0.16, 0.29, 0.44],
      branchRowAlpha: 0.28, connectionAlpha: 0.90, sep: 'rgba(255,255,255,.09)',
    };
    return {
      canvas: WHITE, sidebar: [0.973, 0.976, 0.980], card: WHITE, cardHeader: WHITE, primary: [0.13, 0.14, 0.16], secondary: [0.43, 0.45, 0.49],
      dot: 'rgba(0,0,0,.09)', rowSelected: 'rgba(77,140,224,.18)', rowStripe: [0.964, 0.970, 0.978], rowHover: 'rgba(0,0,0,.03)', sidebarSelected: 'rgba(77,140,224,.16)',
      branchRowAlpha: 0.20, connectionAlpha: 0.90, sep: 'rgba(0,0,0,.08)',
    };
  }
  const col = (c) => (typeof c === 'string' ? c : rgb(c[0], c[1], c[2]));
  const hexOf = (c) => (typeof c === 'string' && c.startsWith('#') ? c : '#' + c.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join(''));

  Z.systemDark = () => window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;

  /** 根据工作区外观设置计算配色，并写入根元素 CSS 变量 */
  Z.applyTheme = (ws) => {
    const isDark = ws.theme === 'dark' || (ws.theme === 'system' && Z.systemDark());
    const palette = ws.cardPalette || 'paper';
    const inkOnLight = palette === 'ink' && !isDark;
    const baseIsDark = inkOnLight ? true : isDark;
    const crisp = ws.appearance === 'crisp';
    const b = base(baseIsDark, crisp);
    let canvasC, sidebarC, cardC, headerC;
    const t = TINTS[palette];
    if (palette === 'xuanPaper') {
      // 宣纸配色：复刻旧版「宣纸原色」的暖米纸质感（与原版 xuanPaperColors 一致）
      if (baseIsDark) { canvasC = [0.118, 0.110, 0.100]; sidebarC = [0.140, 0.132, 0.120]; cardC = [0.168, 0.157, 0.142]; headerC = [0.188, 0.176, 0.158]; }
      else { canvasC = [0.945, 0.929, 0.902]; sidebarC = [0.973, 0.965, 0.948]; cardC = [0.985, 0.980, 0.965]; headerC = [0.960, 0.950, 0.930]; }
    } else if (t) {
      const tint = hex2rgb(t[baseIsDark ? 'dark' : 'light'][0]);
      const [, cardMix, headerMix, canvasMix] = t[baseIsDark ? 'dark' : 'light'];
      canvasC = palette === 'ink' && !isDark ? mix(WHITE, tint, canvasMix) : mix(b.canvas, tint, canvasMix);
      sidebarC = b.sidebar; cardC = mix(b.card, tint, cardMix); headerC = mix(b.cardHeader, tint, headerMix);
    } else { canvasC = b.canvas; sidebarC = b.sidebar; cardC = b.card; headerC = b.cardHeader; }

    // 画布背景方案
    let canvasFinal = canvasC, canvasIsHex = false;
    const bg = Z.CANVAS_BACKGROUNDS.find((x) => x.key === ws.canvasBackground);
    if (bg && bg.key === 'custom' && ws.customCanvasColor) { canvasFinal = ws.customCanvasColor; canvasIsHex = true; }
    else if (bg && bg.color) { canvasFinal = bg.color; canvasIsHex = true; }

    const root = document.documentElement.style;
    root.setProperty('--canvas', col(canvasFinal));
    root.setProperty('--sidebar', col(sidebarC));
    root.setProperty('--card', col(cardC));
    root.setProperty('--card-header', col(headerC));
    root.setProperty('--sep', b.sep);
    root.setProperty('--fg', col(b.primary));
    root.setProperty('--fg2', col(b.secondary));
    root.setProperty('--dot', b.dot);
    root.setProperty('--row-sel', col(b.rowSelected));
    root.setProperty('--row-stripe', col(b.rowStripe));
    root.setProperty('--row-hover', col(b.rowHover));
    root.setProperty('--sb-sel', col(b.sidebarSelected));
    root.setProperty('--branch-row-alpha', String(b.branchRowAlpha));
    root.setProperty('--conn-alpha', String(b.connectionAlpha));
    root.setProperty('--card-alpha', String(crisp ? 1 : 0.94));
    root.setProperty('--sb-glass', isDark ? 'rgba(32,34,38,.72)' : 'rgba(246,247,250,.72)');
    root.setProperty('--shadow', crisp ? '0 1px 3px rgba(0,0,0,.06)' : (isDark ? '0 6px 22px rgba(0,0,0,.35)' : '0 6px 20px rgba(20,30,50,.10)'));
    root.setProperty('--win', isDark ? '#16181c' : '#eef0f4');
    root.setProperty('--line', isDark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)');
    root.setProperty('--menu-bg', isDark ? '#23262c' : '#ffffff');
    root.setProperty('--input-bg', isDark ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.04)');
    root.setProperty('--hover', isDark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.05)');
    root.setProperty('--accent', '#4587d1');
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    document.body.classList.toggle('style-crisp', crisp);
    document.body.classList.toggle('style-floating', ws.appearance === 'floating');
    document.body.classList.toggle('style-sunken', ws.appearance === 'sunken');
    document.body.classList.toggle('style-classic', !ws.appearance || ws.appearance === 'classic');
    // 字号
    const fs = Z.state?.collection?.fontSize || 11;
    root.setProperty('--fs', (12.5 * fs / 11).toFixed(2) + 'px');
    // 画布底纹
    const dotSize = 26;
    let img = 'none';
    if (ws.pattern === 'dots') img = `radial-gradient(circle at 1.5px 1.5px, var(--dot) 1.3px, transparent 1.6px)`;
    else if (ws.pattern === 'grid') img = `linear-gradient(to right, var(--dot) 1px, transparent 1px), linear-gradient(to bottom, var(--dot) 1px, transparent 1px)`;
    else if (ws.pattern === 'crosses') img = `linear-gradient(var(--dot) 1px, transparent 1px), linear-gradient(90deg, var(--dot) 1px, transparent 1px)`;
    const cv = document.getElementById('canvas');
    if (cv) {
      cv.style.backgroundImage = ws.pattern === 'crosses'
        ? `linear-gradient(var(--dot) 1px, transparent 1px), linear-gradient(90deg, var(--dot) 1px, transparent 1px)`
        : img;
      cv.style.backgroundSize = ws.pattern === 'dots' ? `${dotSize}px ${dotSize}px` : ws.pattern === 'grid' ? `${dotSize}px ${dotSize}px, ${dotSize}px ${dotSize}px` : '26px 26px';
      cv.style.backgroundPosition = '0 0';
      cv.style.backgroundColor = col(canvasFinal);
      swatchCanvas = canvasIsHex ? (canvasFinal.length === 7 ? canvasFinal : null) : hexOf(canvasC);
    }
    return { isDark, canvas: col(canvasFinal), canvasHex: canvasIsHex ? canvasFinal : hexOf(canvasC), branchRowAlpha: b.branchRowAlpha, connectionAlpha: b.connectionAlpha };
  };
  let swatchCanvas = null;
  Z.currentCanvasHex = () => swatchCanvas;
})();