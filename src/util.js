// 通用工具函数与图标库（渲染进程全局：window.Z）
(function () {
  const Z = (window.Z = window.Z || {});

  Z.uid = () => 'n' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  Z.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  Z.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  Z.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  Z.baseName = (p) => { p = String(p || '').replace(/[\\/]+$/, ''); const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')); return i >= 0 ? p.slice(i + 1) : p; };
  Z.dirName = (p) => { p = String(p || '').replace(/[\\/]+$/, ''); const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')); return i > 0 ? p.slice(0, i) : (i === 0 ? p.slice(0, 1) : p); };
  Z.joinPath = (dir, name) => (dir.endsWith('\\') || dir.endsWith('/') ? dir + name : dir + '\\' + name);
  Z.extOf = (name) => { const i = String(name).lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : ''; };
  Z.samePath = (a, b) => String(a).replace(/[\\/]+$/, '').toLowerCase() === String(b).replace(/[\\/]+$/, '').toLowerCase();
  Z.isSubPath = (child, parent) => { const c = String(child).toLowerCase(), p = String(parent).toLowerCase().replace(/[\\/]+$/, ''); return c === p || c.startsWith(p + '\\') || c.startsWith(p + '/'); };
  Z.isRoot = (p) => /^[a-zA-Z]:[\\/]?$/.test(p);

  Z.fmtSize = (n) => {
    if (n === null || n === undefined) return '—';
    if (n < 1024) return n + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1024, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i];
  };
  Z.fmtDate = (ms) => {
    if (!ms) return '—';
    const d = new Date(ms), p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  Z.fmtTime = (ms) => { const d = new Date(ms), p = (x) => String(x).padStart(2, '0'); return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

  // 文件筛选类别
  Z.FILTER_KINDS = [
    { key: 'all', label: '全部' }, { key: 'folders', label: '文件夹' }, { key: 'images', label: '图片' },
    { key: 'documents', label: '文档' }, { key: 'media', label: '音视频' }, { key: 'archives', label: '压缩包' },
    { key: 'code', label: '代码' }, { key: 'other', label: '其他' },
  ];
  const EXT_SETS = {
    images: ['jpg', 'jpeg', 'png', 'gif', 'heic', 'heif', 'webp', 'tif', 'tiff', 'bmp', 'svg', 'ico', 'avif', 'psd', 'ai', 'eps'],
    documents: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'rtf', 'pages', 'numbers', 'keynote', 'csv', 'epub', 'odt', 'ods', 'odp', 'tex', 'log', 'wps', 'et', 'dps'],
    media: ['mp4', 'mov', 'm4v', 'mkv', 'avi', 'webm', 'flv', 'wmv', 'mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'aiff', 'aif', 'opus', 'mid', 'midi', 'wma'],
    archives: ['zip', '7z', 'rar', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'dmg', 'iso', 'pkg', 'deb', 'apk', 'cab'],
    code: ['swift', 'm', 'mm', 'h', 'c', 'cpp', 'cc', 'hpp', 'java', 'kt', 'py', 'js', 'jsx', 'ts', 'tsx', 'html', 'htm', 'css', 'scss', 'less', 'json', 'jsonc', 'xml', 'plist', 'yaml', 'yml', 'toml', 'ini', 'conf', 'sh', 'zsh', 'bash', 'sql', 'go', 'rb', 'php', 'rs', 'vue', 'svelte', 'gradle', 'dockerfile', 'makefile', 'ipynb', 'r', 'lua', 'scala', 'dart', 'cs', 'bat', 'ps1'],
  };
  Z.filterMatches = (entry, kind) => {
    if (kind === 'all' || !kind) return true;
    if (kind === 'folders') return entry.isDir;
    if (entry.isDir) return false;
    if (kind === 'other') return !Object.values(EXT_SETS).some((arr) => arr.includes(Z.extOf(entry.name)));
    return (EXT_SETS[kind] || []).includes(Z.extOf(entry.name));
  };

  // 文件类型（决定图标与“打开方式”）
  const TYPE_MAP = {
    image: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'tif', 'tiff', 'heic', 'heif', 'avif', 'psd'],
    video: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'flv', 'm4v', 'mpg', 'mpeg', 'ts', '3gp'],
    audio: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'wma', 'ape', 'opus', 'mid', 'midi'],
    pdf: ['pdf'],
    word: ['doc', 'docx', 'rtf', 'odt', 'wps'],
    sheet: ['xls', 'xlsx', 'csv', 'ods', 'et'],
    ppt: ['ppt', 'pptx', 'odp', 'dps'],
    text: ['txt', 'md', 'log', 'ini', 'cfg', 'conf', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'xml', 'csv'],
    code: ['js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'kt', 'html', 'htm', 'css', 'scss', 'less', 'sh', 'bat', 'ps1', 'sql', 'vue', 'svelte', 'lua', 'dart', 'm', 'mm'],
    archive: ['zip', '7z', 'rar', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'iso', 'cab'],
    exe: ['exe', 'msi', 'lnk', 'bat', 'cmd', 'com', 'appref-ms'],
    font: ['ttf', 'otf', 'woff', 'woff2', 'ttc'],
  };
  Z.fileType = (name, isDir) => {
    if (isDir) return 'folder';
    const ext = Z.extOf(name);
    for (const [k, arr] of Object.entries(TYPE_MAP)) if (arr.includes(ext)) {
      if (k === 'code' && ext === 'bat') return 'exe';
      return k;
    }
    return 'file';
  };
  Z.isTextLike = (name) => ['text', 'code'].includes(Z.fileType(name, false)) || ['md', 'json', 'csv', 'log', 'ini'].includes(Z.extOf(name));

  /* ---------------------------------- 图标 ---------------------------------- */
  const P = {
    folderOpen: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H5.5a2 2 0 0 0-1.9 1.4L3 13.5V7z"/><path d="M3 13.5 5.1 9.4A2 2 0 0 1 6.9 8H21a1 1 0 0 1 .95 1.3l-2 6A2 2 0 0 1 18 16.6H5.2A2 2 0 0 1 3.3 14z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    layout: '<rect x="3" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="4" width="7" height="6" rx="1.5"/><rect x="3" y="14" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/>',
    tidy: '<path d="M4 6h10M4 12h7M4 18h5"/><path d="M17 4v4M15 6h4"/><rect x="13" y="12" width="8" height="8" rx="1.5"/>',
    undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h10a5 5 0 0 1 5 5v1"/>',
    redo: '<path d="m15 7 5 5-5 5"/><path d="M20 12H10a5 5 0 0 0-5 5v1"/>',
    camera: '<path d="M4 8a2 2 0 0 1 2-2h2l1.2-2h5.6L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
    select: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M10 10h4v4h-4z" stroke-dasharray="2 2"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    winMin: '<path d="M5 12h14"/>',
    winMax: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
    winRestore: '<rect x="4" y="8" width="12" height="12" rx="1"/><path d="M8 8V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3"/>',
    chevronRight: '<path d="m9 6 6 6-6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/>',
    pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 5v3h3M4 13a8 8 0 0 0 14.9 3M20 19v-3h-3"/>',
    home: '<path d="m3 11 9-7 9 7"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/>',
    desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    documents: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
    pictures: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5-8 8"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
    disk: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 14h16"/><circle cx="8" cy="16.5" r=".8"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
    star: '<path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>',
    workspace: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    app: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9z"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    cut: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M8 8l12 12M8 16 20 4"/>',
    paste: '<path d="M9 4h6v3H9z"/><path d="M7 6H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2"/><path d="M8 12h8M8 16h5"/>',
    rename: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    zip: '<path d="M5 4h14v16H5z"/><path d="M11 4v3M13 7v3M11 10v3M13 13v3M11 17h2"/>',
    unzip: '<path d="M5 4h14v16H5z"/><path d="M11 4v3M13 7v3M11 10v2"/><path d="m10 16 2 2 2-2M12 14v4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    restore: '<path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5"/><path d="M4 4v4.5h4.5"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    chevronLeft: '<path d="m15 6-6 6 6 6"/>',
    circle: '<circle cx="12" cy="12" r="8"/>',
    command: '<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
    bookmark: '<path d="M6 4h12v16l-6-4-6 4z"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v6M9 14h6"/>',
    sortAsc: '<path d="M7 5v14M4 8l3-3 3 3M14 7h6M14 12h5M14 17h3"/>',
    sortDesc: '<path d="M7 19V5M4 16l3 3 3-3M14 7h3M14 12h5M14 17h6"/>',
    thumb: '<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    tray: '<path d="M3 13h5l1.5 2h5L16 13h5"/><path d="M5 5h14l2 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5z"/>',
    collection: '<rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>',
    markTodo: '<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>',
    markDone: '<path d="m5 12 5 5 9-10"/>',
    path: '<path d="M4 6h6l2 2h8v10H4z"/><path d="M8 14h8"/>',
    filePlus: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M12 11v6M9 14h6"/>',
    eyeOff: '<path d="M3 3l18 18M10.6 6.2A9 9 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-2.7 3.4M6.4 7.4A16 16 0 0 0 2.5 12S6 18 12 18a8.6 8.6 0 0 0 3.6-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    statusbar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15.5h18M6.5 17.7h4M14 17.7h3.5"/>',
    checkSquare: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
    chevronUp: '<path d="m6 15 6-6 6 6"/>',
    sidebarRight: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  };
  Z.icon = (name, size = 18, stroke = 1.7) => {
    const p = P[name] || P.circle;
    return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  };

  // 彩色文件类型图标
  const TYPE_COLOR = {
    folder: '#e3a43b', image: '#3fa66b', video: '#8a63d2', audio: '#d95f8a', pdf: '#d94848', word: '#3b7dd8',
    sheet: '#2f9e6b', ppt: '#e07a35', text: '#7d8794', code: '#4c7fd6', archive: '#b07a3f', exe: '#2f9aa8',
    font: '#9a6bc9', file: '#8b95a3',
  };
  const TYPE_LABEL = { pdf: 'PDF', word: 'W', sheet: 'X', ppt: 'P', archive: 'ZIP', exe: 'EXE', font: 'Aa', text: 'TXT', code: '<>', file: '' };
  Z.TYPE_COLOR = TYPE_COLOR;
  Z.fileIcon = (name, isDir, open) => {
    const t = Z.fileType(name, isDir);
    if (t === 'folder' && open) return Z.icon('folderOpen', 18, 1.6);
    const c = TYPE_COLOR[t] || TYPE_COLOR.file;
    if (t === 'folder') return `<svg class="ic fic" width="18" height="18" viewBox="0 0 24 24" fill="${c}" stroke="${c}" stroke-width="1.2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill-opacity=".9"/></svg>`;
    const label = TYPE_LABEL[t] || '';
    return `<svg class="ic fic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="M6 3h8l4 4v14H6z" fill="${c}" fill-opacity=".12"/><path d="M14 3v4h4"/>${label ? `<text x="12" y="17.6" text-anchor="middle" font-size="${label.length > 2 ? 6 : label.length > 1 ? 7 : 8.4}" font-family="Segoe UI, sans-serif" font-weight="700" fill="${c}" stroke="none">${label.replace('<', '&lt;')}</text>` : ''}</svg>`;
  };

  // 分支色板（莫兰迪 16 色，晴蓝起始）
  Z.PALETTE = [
    ['晴蓝', '#4587d1'], ['青瓷', '#59a899'], ['陶土橙', '#cf7d45'], ['藕荷', '#a680b8'],
    ['苔绿', '#78a36e'], ['绛红', '#c9616b'], ['赭石', '#ba9659'], ['靛青', '#526bb3'],
    ['玫瑰', '#d9859e'], ['湖绿', '#4f9e8a'], ['琥珀', '#dea34a'], ['丁香', '#8f87c7'],
    ['石青', '#4099bd'], ['橄榄', '#8f9e5e'], ['栗棕', '#9c7057'], ['雾蓝', '#75b0e0'],
  ];
  Z.paletteColor = (i) => Z.PALETTE[((i % 16) + 16) % 16][1];
  Z.paletteName = (i) => Z.PALETTE[((i % 16) + 16) % 16][0];
  Z.hexToRgba = (hex, a) => { const h = hex.replace('#', ''); const v = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16); return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`; };
})();