const { app, BrowserWindow, Menu, clipboard, ipcMain, net, shell } = require('electron');
const path = require('path');
const ALLOWED = ['query1.finance.yahoo.com', 'news.google.com', 'ac.stock.naver.com'];
const open = url => { if (/^https:\/\//.test(url)) shell.openExternal(url); };

ipcMain.on('get', async (event, id, address) => {
  let ok = false, body;
  try {
    const url = new URL(address);
    if (url.protocol !== 'https:' || !ALLOWED.includes(url.hostname)) throw new Error('허용되지 않은 주소');
    const res = await net.fetch(url.href, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    body = await res.text();
    ok = true;
  } catch (e) { body = String(e.message || e); }
  if (!event.sender.isDestroyed()) {
    event.sender.executeJavaScript(`onHttp(${JSON.stringify(String(id))},${ok},${JSON.stringify(body)})`);
  }
});
ipcMain.on('open', (e, url) => open(url));
ipcMain.on('copy', (e, text) => clipboard.writeText(String(text)));

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu', label: '편집' }, { role: 'viewMenu', label: '보기' }]));
  const win = new BrowserWindow({ width: 520, height: 860, title: '내 주식 노트',
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  // 앱 창 안에서는 다른 페이지를 열지 않는다
  win.webContents.setWindowOpenHandler(({ url }) => { open(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); open(url); } });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
