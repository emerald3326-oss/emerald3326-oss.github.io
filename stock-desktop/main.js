const { app, BrowserWindow, Menu, clipboard, ipcMain, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');
// 기본 브랜치에 반영하면 GitHub Pages 에 게시되고, 앱은 다음 실행 때 그 화면을 받아 쓴다.
const REMOTE = 'https://emerald3326-oss.github.io/stock-android/assets/index.html';

// 최신 화면 → 지난번에 받은 화면 → 설치할 때 들어 있던 화면
async function page() {
  const saved = path.join(app.getPath('userData'), 'index.html');
  try {
    const res = await net.fetch(REMOTE, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const html = res.ok ? await res.text() : '';
    if (html.includes('<meta name="app" content="my-stock-note">') && html.trim().endsWith('</html>')) fs.writeFileSync(saved, html);
  } catch (e) { /* 인터넷이 없으면 저장된 화면 사용 */ }
  return fs.existsSync(saved) ? saved : path.join(__dirname, 'index.html');
}
const ALLOWED = ['query1.finance.yahoo.com', 'news.google.com', 'ac.stock.naver.com', 'polling.finance.naver.com'];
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

app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu', label: '편집' }, { role: 'viewMenu', label: '보기' }]));
  const win = new BrowserWindow({ width: 520, height: 860, title: '내 주식 노트',
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  // 앱 창 안에서는 다른 페이지를 열지 않는다
  win.webContents.setWindowOpenHandler(({ url }) => { open(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); open(url); } });
  win.loadFile(await page());
});
app.on('window-all-closed', () => app.quit());
