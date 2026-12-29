// 화면(index.html)은 안드로이드 앱과 같은 것을 쓰므로 같은 이름의 window.Android 를 제공한다.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('Android', {
  get: (id, url) => ipcRenderer.send('get', id, url),
  open: url => ipcRenderer.send('open', url),
  copy: text => ipcRenderer.send('copy', text)
});
