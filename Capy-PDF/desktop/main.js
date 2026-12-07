// Capy PDF - Electron 主程式
const { app, BrowserWindow, shell, dialog, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

// 改名後沿用舊版（InkDesk PDF）的設定與工具列位置
// 攜帶版：設定、印章、匯入的字型都存在 exe 旁邊的「Capy PDF 資料」資料夾，跟著隨身碟走
const PORTABLE_DIR = process.env.PORTABLE_EXECUTABLE_DIR || '';
if (PORTABLE_DIR) {
  try { const d = path.join(PORTABLE_DIR, 'Capy PDF 資料'); fs.mkdirSync(d, { recursive: true }); app.setPath('userData', d); } catch (e) { }
} else try {
  const appData = app.getPath('appData'), newDir = path.join(appData, 'Capy PDF');
  if (!fs.existsSync(newDir)) {
    for (const old of ['InkDesk PDF', 'inkdesk-pdf']) {
      const od = path.join(appData, old);
      if (fs.existsSync(od)) { fs.cpSync(od, newDir, { recursive: true, errorOnExist: false, force: false }); break; }
    }
  }
  app.setPath('userData', newDir);
} catch (e) { }
let win = null;
let allowClose = false;
// 記住視窗大小、位置與是否最大化
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadState() { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch (e) { return null; } }
function saveState() {
  try {
    if (!win || win.isDestroyed()) return;
    const s = { bounds: win.isMaximized() || win.isFullScreen() ? win.getNormalBounds() : win.getBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() };
    fs.writeFileSync(stateFile(), JSON.stringify(s));
  } catch (e) { }
}
const isMac = process.platform === 'darwin';
// macOS：從 Finder「打開方式」或拖到 Dock 圖示的 PDF
let loaded = false; const pendingFiles = [];
app.on('open-file', (e, f) => { e.preventDefault(); if (win && loaded) { if (win.isMinimized()) win.restore(); win.focus(); sendFiles([f]); } else pendingFiles.push(f); });
function macMenu() {
  const send = c => () => { if (win) win.webContents.send('menu-cmd', c); };
  const both = (native, c) => (_m, w) => { const wc = (w || win).webContents; try { wc[native](); } catch (e) { } wc.send('menu-cmd', c); };
  const sep = { type: 'separator' };
  return Menu.buildFromTemplate([
    { label: 'Capy PDF', submenu: [{ role: 'about', label: '關於 Capy PDF' }, sep, { role: 'hide', label: '隱藏 Capy PDF' }, { role: 'hideOthers', label: '隱藏其他' }, { role: 'unhide', label: '顯示全部' }, sep, { role: 'quit', label: '結束 Capy PDF' }] },
    { label: '檔案', submenu: [{ label: '開啟…', accelerator: 'CmdOrCtrl+O', click: send('open') }, { label: '儲存', accelerator: 'CmdOrCtrl+S', click: send('save') }, { label: '另存新檔…', accelerator: 'Shift+CmdOrCtrl+S', click: send('saveas') }, { label: '儲存專案檔（可繼續編輯）', accelerator: 'CmdOrCtrl+Alt+S', click: send('saveproj') }, { label: '專案另存新檔…', click: send('saveprojas') }, { label: '匯出 PDF／Word…', accelerator: 'CmdOrCtrl+E', click: send('export') }, { label: '匯出圖件（選取的物件）…', click: send('cad:expsel') }, { label: '匯出畫面（框選成 A4／A3 PDF）…', click: send('cad:expview') }, { label: '列印…', accelerator: 'CmdOrCtrl+P', click: send('print') }, sep, { role: 'close', label: '關閉視窗' }] },
    { label: '編輯', submenu: [{ label: '復原', accelerator: 'CmdOrCtrl+Z', click: both('undo', 'undo') }, { label: '重做', accelerator: 'Shift+CmdOrCtrl+Z', click: both('redo', 'redo') }, sep, { label: '剪下', accelerator: 'CmdOrCtrl+X', click: both('cut', 'cut') }, { label: '拷貝', accelerator: 'CmdOrCtrl+C', click: both('copy', 'copy') }, { label: '貼上', accelerator: 'CmdOrCtrl+V', click: both('paste', 'paste') }, { label: '全選', accelerator: 'CmdOrCtrl+A', click: both('selectAll', 'selectall') }, sep, { label: '尋找', accelerator: 'CmdOrCtrl+F', click: send('find') }, { label: '尋找並取代', accelerator: 'Alt+CmdOrCtrl+F', click: send('replace') }] },
    { label: '繪圖編修', submenu: [{ label: '修剪／延伸（TR，按住 Shift 延伸）', click: send('cad:trim') }, { label: '修剪凸出線段（多選）', click: send('cad:trimstub') }, { label: '聯集', click: send('cad:booluni') }, { label: '交集', click: send('cad:boolint') }, { label: '差集', click: send('cad:boolsub') }, { label: '導圓角', click: send('cad:fillet') }, { label: '線段均分節點…', click: send('cad:divide') }, { label: '僅單邊均分…', click: send('cad:divedge') }, { label: '依邊建立正多邊形…', click: send('cad:edgepoly') }, { label: '取消節點', click: send('cad:fpunlink') }, sep, { label: '多樣複製（陣列）…', click: send('cad:array') }, sep, { label: '顯示／隱藏尺規', click: send('cad:ruler') }, { label: '尺板（直尺／三角板／模板）', click: send('cad:board') }, { label: '量角器', click: send('cad:protractor') }, sep, { label: '性質匹配（MA）', click: send('cad:matchprop') }, { label: '複製性質', click: send('cad:mpcopy') }, { label: '套用性質', click: send('cad:mpapply') }] },
    { label: '顯示方式', submenu: [{ label: '放大', accelerator: 'CmdOrCtrl+=', click: send('zoomin') }, { label: '縮小', accelerator: 'CmdOrCtrl+-', click: send('zoomout') }, { label: '實際大小', accelerator: 'CmdOrCtrl+0', click: send('zoom100') }, sep, { role: 'togglefullscreen', label: '進入／結束全螢幕' }] },
    { role: 'windowMenu', label: '視窗' },
    { role: 'help', label: '說明', submenu: [{ label: '快捷鍵一覽', click: send('help') }] }
  ]);
}
const pdfArgs = argv => argv.slice(1).filter(a => /\.(pdf|capypdf|png|jpe?g|webp|bmp|gif|tiff?|heic|heif|dxf|svg)$/i.test(a) && fs.existsSync(a));

function sendFiles(files) {
  for (const f of files) {
    try { win.webContents.send('open-file', { name: path.basename(f), data: fs.readFileSync(f), path: f }); }
    catch (e) { console.error('無法讀取', f, e); }
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // 已開啟時再用 Capy 開 PDF：在原視窗開新分頁
  app.on('second-instance', (_e, argv) => {
    if (!win || win.isDestroyed()) return;
    if (!win.isVisible()) win.show();
    if (win.isMinimized()) win.restore();
    win.focus();
    sendFiles(pdfArgs(argv));
  });

  // 開啟／儲存／另存新檔（給網頁端呼叫）
  ipcMain.handle('open-pdf', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: '所有支援的檔案', extensions: ['pdf', 'capypdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'heic', 'heif', 'dxf', 'svg'] }, { name: 'PDF 文件', extensions: ['pdf'] }, { name: '圖片（PNG、JPG、TIFF、HEIC…）', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'heic', 'heif'] }, { name: 'AutoCAD DXF', extensions: ['dxf'] }, { name: 'SVG 向量圖', extensions: ['svg'] }, { name: 'Capy PDF 專案檔（可繼續編輯）', extensions: ['capypdf'] }] });
    if (r.canceled) return [];
    return r.filePaths.map(p => ({ name: path.basename(p), data: fs.readFileSync(p), path: p }));
  });
  ipcMain.on('set-theme', (_e, dark) => { try { if (win && process.platform !== 'darwin' && win.setTitleBarOverlay) win.setTitleBarOverlay(dark ? { color: '#1c1c20', symbolColor: '#d4d4d8' } : { color: '#f8f8fa', symbolColor: '#3f3f46' }); } catch (e) { } });
  ipcMain.handle('read-font', async (_e, n) => { if (!/^seal\d+\.woff$/.test(String(n))) return null; try { return fs.readFileSync(path.join(__dirname, 'app', 'fonts', n)); } catch (e) { return null; } });
  // 用作業系統內建解碼器把 HEIC／特殊 TIFF 轉成 PNG（Windows：WIC；macOS：sips）
  // 網路圖片搜尋：用隱藏的 Chromium 視窗開啟 Bing 圖片搜尋並讀取結果（真實瀏覽器，不會被當成機器人擋下）
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
  const scrapeIn = async (url, js, ms) => {
    const w = new BrowserWindow({ show: false, width: 1366, height: 1000, webPreferences: { images: false, backgroundThrottling: false, sandbox: true } });
    const kill = setTimeout(() => { try { w.destroy(); } catch (e) {} }, ms || 25000);
    try { await w.loadURL(url, { userAgent: UA }); return await w.webContents.executeJavaScript(js, true); }
    finally { clearTimeout(kill); try { w.destroy(); } catch (e) {} }
  };
  ipcMain.handle('img-search', async (_e, q, page) => {
    const first = 1 + (Math.max(0, page | 0) * 60);
    const bingJS = `new Promise(res=>{let n=0;const get=()=>[...document.querySelectorAll('a.iusc')].map(x=>{try{const m=JSON.parse(x.getAttribute('m')||'{}');return{full:m.murl,thumb:m.turl,title:m.t||'',page:m.purl||'',w:+(m.w||0),h:+(m.h||0)}}catch(e){return null}}).filter(x=>x&&x.full);let last=-1,st=0;const go=()=>{const r=get();if(r.length===last&&r.length>0)st++;else st=0;last=r.length;if(r.length>=80||st>=3||n++>30){res(r);return}window.scrollBy(0,2500);setTimeout(go,300)};setTimeout(go,400)})`;
    try {
      const r = await scrapeIn('https://www.bing.com/images/search?q=' + encodeURIComponent(q) + '&first=' + first + '&form=HDRSC2&setlang=zh-hant', bingJS);
      if (r && r.length) return { src: 'Bing', items: r };
    } catch (e) {}
    const ddgJS = `new Promise(res=>{let n=0;const go=()=>{const t=[...document.querySelectorAll('img[src*="external-content.duckduckgo.com/iu/"]')];if(t.length>=60||n++>30){res(t.map(im=>{const u=new URL(im.src,location.href).searchParams.get('u');return u?{full:u,thumb:im.src,title:im.alt||'',page:''}:null}).filter(Boolean));return}window.scrollBy(0,2500);setTimeout(go,300)};setTimeout(go,800)})`;
    try {
      const r = await scrapeIn('https://duckduckgo.com/?q=' + encodeURIComponent(q) + '&iax=images&ia=images', ddgJS);
      if (r && r.length) return { src: 'DuckDuckGo', items: r };
    } catch (e) {}
    return { src: '', items: [] };
  });
  ipcMain.handle('fetch-url', async (_e, u) => {
    const { net } = require('electron');
    if (!/^https?:\/\//i.test(String(u))) throw new Error('網址格式不正確');
    let ref = ''; try { ref = new URL(u).origin + '/'; } catch (e) {}
    const r = await net.fetch(u, { headers: { 'User-Agent': UA, 'Referer': ref, 'Accept': 'image/avif,image/webp,image/png,image/*,*/*;q=0.8' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 40 * 1024 * 1024) throw new Error('檔案太大');
    return { type: r.headers.get('content-type') || '', data: buf };
  });
  ipcMain.handle('convert-image', async (_e, data, ext) => {
    const os = require('os'), { execFile } = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-'));
    const inp = path.join(tmp, 'in.' + (String(ext).replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'img')), out = path.join(tmp, 'out');
    const run = (cmd, args) => new Promise(res => execFile(cmd, args, { timeout: 90000, windowsHide: true }, err => res(!err)));
    try {
      fs.writeFileSync(inp, Buffer.from(data));
      if (process.platform === 'win32') {
        const q = s => s.replace(/'/g, "''");
        const ps = `Add-Type -AssemblyName PresentationCore;$d=[System.Windows.Media.Imaging.BitmapDecoder]::Create([Uri]'${q(inp)}',[System.Windows.Media.Imaging.BitmapCreateOptions]::PreservePixelFormat,[System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad);$i=0;foreach($f in $d.Frames){$e=New-Object System.Windows.Media.Imaging.PngBitmapEncoder;$e.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($f));$s=[IO.File]::Create('${q(out)}'+$i+'.png');$e.Save($s);$s.Close();$i++}`;
        await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', ps]);
      } else if (process.platform === 'darwin') {
        await run('/usr/bin/sips', ['-s', 'format', 'png', inp, '--out', out + '0.png']);
      } else return [];
      return fs.readdirSync(tmp).filter(f => /^out\d+\.png$/.test(f)).sort((a, b) => parseInt(a.slice(3)) - parseInt(b.slice(3))).map(f => fs.readFileSync(path.join(tmp, f)));
    } catch (e) { return []; } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { } }
  });
  // ===== 螢幕截圖：範圍／視窗／全螢幕＋倒數 =====
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  ipcMain.handle('cap-sources', async () => {
    const { desktopCapturer } = require('electron');
    const ss = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 360, height: 220 } });
    let me = ''; try { me = win.getMediaSourceId(); } catch (e) { }
    return ss.filter(x => x.id !== me && x.name).map(x => ({ id: x.id, name: x.name, type: x.id.startsWith('screen') ? 'screen' : 'window', thumb: x.thumbnail.toDataURL() }));
  });
  function capCountdown(n, disp) {
    return new Promise(res => {
      const S = 150, b = disp.workArea;
      const cw = new BrowserWindow({ width: S, height: S, x: Math.round(b.x + (b.width - S) / 2), y: Math.round(b.y + (b.height - S) / 2), frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, focusable: false, resizable: false, movable: false, hasShadow: false, show: false, webPreferences: { sandbox: true } });
      cw.setAlwaysOnTop(true, 'screen-saver'); cw.setIgnoreMouseEvents(true);
      const html = `<html><body style="margin:0;background:transparent;overflow:hidden"><div id=n style="width:140px;height:140px;margin:5px;border-radius:50%;background:rgba(20,20,24,.85);color:#fff;font:700 72px/140px Arial,sans-serif;text-align:center">${n}</div><script>let k=${n};setInterval(()=>{k--;if(k>0)document.getElementById('n').textContent=k},1000)</script></body></html>`;
      cw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      cw.once('ready-to-show', () => cw.showInactive());
      setTimeout(() => { try { cw.destroy(); } catch (e) { } setTimeout(res, 180); }, n * 1000);
    });
  }
  function capRegion(img, disp) {
    return new Promise(res => {
      const os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-cap-'));
      fs.writeFileSync(path.join(dir, 'cap.png'), img.toPNG());
      fs.writeFileSync(path.join(dir, 'pick.html'), `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;cursor:crosshair;user-select:none;background:#000}img{position:fixed;inset:0;width:100vw;height:100vh}#dim{position:fixed;inset:0;background:rgba(0,0,0,.35)}#sel{position:fixed;display:none;border:2px solid #2ea8ff;box-shadow:0 0 0 9999px rgba(0,0,0,.35);background:transparent}#dim.on{display:none}#hint{position:fixed;top:16px;left:50%;transform:translateX(-50%);background:rgba(20,20,24,.88);color:#fff;font:13px "Microsoft JhengHei",Arial,sans-serif;padding:7px 16px;border-radius:8px}#sz{position:fixed;display:none;background:rgba(20,20,24,.88);color:#fff;font:12px Arial;padding:2px 6px;border-radius:4px}</style></head><body><img src="cap.png" draggable="false"><div id="dim"></div><div id="sel"></div><div id="sz"></div><div id="hint">拖曳框選要擷取的範圍　·　Esc 或右鍵取消</div><script>
let s=null;const sel=document.getElementById('sel'),dim=document.getElementById('dim'),sz=document.getElementById('sz');
addEventListener('keydown',e=>{if(e.key==='Escape')document.title='SEL:cancel'});addEventListener('contextmenu',e=>{e.preventDefault();document.title='SEL:cancel'});
addEventListener('mousedown',e=>{if(e.button!==0)return;s={x:e.clientX,y:e.clientY}});
addEventListener('mousemove',e=>{if(!s)return;const x=Math.min(s.x,e.clientX),y=Math.min(s.y,e.clientY),w=Math.abs(e.clientX-s.x),h=Math.abs(e.clientY-s.y);dim.classList.add('on');Object.assign(sel.style,{display:'block',left:x+'px',top:y+'px',width:w+'px',height:h+'px'});Object.assign(sz.style,{display:'block',left:x+'px',top:Math.max(0,y-22)+'px'});sz.textContent=Math.round(w*devicePixelRatio)+' × '+Math.round(h*devicePixelRatio)});
addEventListener('mouseup',e=>{if(!s)return;const x=Math.min(s.x,e.clientX),y=Math.min(s.y,e.clientY),w=Math.abs(e.clientX-s.x),h=Math.abs(e.clientY-s.y);s=null;if(w<4||h<4){sel.style.display='none';sz.style.display='none';dim.classList.remove('on');return}document.title='SEL:'+[x/innerWidth,y/innerHeight,w/innerWidth,h/innerHeight].join(',')});
</script></body></html>`);
      const b = disp.bounds;
      const pw = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, enableLargerThanScreen: true, hasShadow: false, show: false, backgroundColor: '#000000', webPreferences: { sandbox: true } });
      pw.setAlwaysOnTop(true, 'screen-saver');
      if (isMac) { try { pw.setSimpleFullScreen(true); } catch (e) { } }
      let done = false;
      const fin = r => { if (done) return; done = true; try { pw.destroy(); } catch (e) { } try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { } res(r); };
      pw.on('page-title-updated', (e, t) => { e.preventDefault(); if (!t.startsWith('SEL:')) return; if (t === 'SEL:cancel') return fin(null); const [fx, fy, fw, fh] = t.slice(4).split(',').map(Number), sz = img.getSize(); fin({ x: Math.round(fx * sz.width), y: Math.round(fy * sz.height), width: Math.max(1, Math.round(fw * sz.width)), height: Math.max(1, Math.round(fh * sz.height)) }); });
      pw.on('closed', () => fin(null));
      pw.loadFile(path.join(dir, 'pick.html'));
      pw.once('ready-to-show', () => { pw.setBounds(b); pw.show(); pw.focus(); });
    });
  }
  ipcMain.handle('screen-cap', async (_e, o) => {
    const { desktopCapturer, screen } = require('electron');
    o = o || {}; const delay = Math.max(0, Math.min(10, +o.delay || 0));
    const wasMax = win.isMaximized(), wasFull = win.isFullScreen();
    win.hide(); await sleep(350);
    let disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (delay > 0) { await capCountdown(delay, disp); disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); }
    let img = null;
    const lim = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
    try {
      const all = screen.getAllDisplays(); let mw = 0, mh = 0; for (const d of all) { mw = Math.max(mw, Math.round(d.size.width * d.scaleFactor)); mh = Math.max(mh, Math.round(d.size.height * d.scaleFactor)); }
      if (o.mode === 'window') {
        const ss = (await lim(desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: mw, height: mh } }), 15000)) || [];
        const s = ss.find(x => x.id === o.id) || ss.find(x => o.id && x.id.split(':')[1] === String(o.id).split(':')[1]); img = s && s.thumbnail;
      } else {
        const sz = { width: Math.round(disp.size.width * disp.scaleFactor), height: Math.round(disp.size.height * disp.scaleFactor) };
        const ss = (await lim(desktopCapturer.getSources({ types: ['screen'], thumbnailSize: sz }), 15000)) || [];
        const s = ss.find(x => String(x.display_id) === String(disp.id)) || ss[0]; img = s && s.thumbnail;
        if (o.mode === 'region' && img && !img.isEmpty()) { const r = await lim(capRegion(img, disp), 180000); img = r ? img.crop(r) : null; }
      }
    } catch (e) { img = null; } finally {
      win.show(); if (wasFull) win.setFullScreen(true); else if (wasMax) win.maximize(); win.focus();
    }
    return img && !img.isEmpty() ? img.toPNG() : null;
  });
  ipcMain.handle('save-pdf', async (_e, p, data) => { fs.writeFileSync(p, Buffer.from(data)); return true; });
  ipcMain.handle('save-as', async (_e, name, data) => {
    const ext = String(name).split('.').pop().toLowerCase();
    const F = ext === 'docx' ? { name: 'Word 文件', extensions: ['docx'] } : ext === 'dxf' ? { name: 'DXF 圖面', extensions: ['dxf'] } : ext === 'png' ? { name: 'PNG 圖片', extensions: ['png'] } : (ext === 'jpg' || ext === 'jpeg') ? { name: 'JPG 圖片', extensions: ['jpg'] } : ext === 'capypdf' ? { name: 'Capy PDF 專案檔（可繼續編輯）', extensions: ['capypdf'] } : { name: 'PDF 文件', extensions: ['pdf'] };
    const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [F] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(data));
    return r.filePath;
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(isMac ? macMenu() : null);
    const st = loadState();
    const { screen } = require('electron');
    let b = st && st.bounds;
    if (b) { const vis = screen.getAllDisplays().some(d => { const a = d.workArea; return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y < a.y + a.height - 60 && b.y + b.height > a.y + 20; }); if (!vis) b = null; }
    win = new BrowserWindow({
      width: b ? b.width : 1400, height: b ? b.height : 900, x: b ? b.x : undefined, y: b ? b.y : undefined, minWidth: 900, minHeight: 600,
      backgroundColor: '#18181b', title: 'Capy PDF V9.4' + (PORTABLE_DIR ? ' 攜帶版' : ''),
      icon: path.join(__dirname, 'build', 'icon.png'),
      autoHideMenuBar: true, show: false,
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 13 } } : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#1c1c20', symbolColor: '#d4d4d8', height: 40 } }),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
    });
    let shown = false; const showWin = () => { if (shown || !win || win.isDestroyed()) return; shown = true; if (!st || st.maximized) win.maximize(); if (st && st.fullscreen) win.setFullScreen(true); win.show(); win.focus(); };
    win.once('ready-to-show', showWin); setTimeout(showWin, 4000); win.webContents.once('did-finish-load', () => setTimeout(showWin, 300));
    let stT = 0; const queueState = () => { clearTimeout(stT); stT = setTimeout(saveState, 500); };
    win.on('resize', queueState); win.on('move', queueState); win.on('maximize', queueState); win.on('unmaximize', queueState);

    // 關閉視窗：先交給程式畫面詢問（可選擇儲存）
    let ackT = 0;
    win.on('close', e => {
      saveState();
      if (allowClose) return;
      e.preventDefault();
      win.webContents.send('close-request');
      clearTimeout(ackT);
      ackT = setTimeout(() => {   // 畫面沒有回應時的備援
        const c = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['關閉', '取消'], defaultId: 1, cancelId: 1, title: 'Capy PDF V9.4' + (PORTABLE_DIR ? ' 攜帶版' : ''), message: '程式沒有回應，確定要關閉嗎？未儲存的變更會遺失。' });
        if (c === 0) { allowClose = true; win.close(); }
      }, 2500);
    });
    ipcMain.on('close-ack', () => clearTimeout(ackT));
    ipcMain.on('close-ok', () => { clearTimeout(ackT); allowClose = true; saveState(); if (win && !win.isDestroyed()) win.close(); });
    win.loadFile(path.join(__dirname, 'app', 'index.html'));

    // 從檔案總管「開啟檔案」或拖到捷徑上的 PDF
    win.webContents.once('did-finish-load', () => { loaded = true; sendFiles(isMac ? pendingFiles.splice(0) : pdfArgs(process.argv)); });

    // 外部連結用預設瀏覽器開
    win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });

    // 有未匯出的標註時，關閉前詢問
    win.webContents.on('will-prevent-unload', e => {
      if (allowClose) { e.preventDefault(); return; }
      const c = dialog.showMessageBoxSync(win, {
        type: 'warning', buttons: ['不儲存並關閉', '取消'], defaultId: 1, cancelId: 1,
        title: 'Capy PDF V9.4' + (PORTABLE_DIR ? ' 攜帶版' : ''), message: '有文件的標註還沒匯出成 PDF，確定要關閉嗎？'
      });
      if (c === 0) e.preventDefault();
    });

    // 開發時可按 F12 開除錯工具
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
    });
  });

  app.on('window-all-closed', () => app.quit());
}
