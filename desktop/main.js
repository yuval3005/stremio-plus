// Stremio Plus desktop shell (Electron). Serves the built web app on a fixed local port
// (fixed so your login/settings, stored per-origin, survive restarts) and opens it in a window.
// Torrent playback/downloads need a Stremio streaming server: the one from your installed
// Stremio (http://127.0.0.1:11470), or your own server - set it in Settings > Streaming.
const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');

const PORT = 47832;
const BUILD_DIR = path.join(__dirname, '..', 'build');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

const serve = () => new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
        const urlPath = decodeURIComponent(req.url.split('?')[0]);
        let file = path.join(BUILD_DIR, urlPath);
        if (!file.startsWith(BUILD_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            file = path.join(BUILD_DIR, 'index.html');
        }
        res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
        fs.createReadStream(file).pipe(res);
    });
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve());
});

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.whenReady().then(async () => {
        await serve();
        const win = new BrowserWindow({
            width: 1400,
            height: 900,
            title: 'Stremio Plus',
            icon: path.join(BUILD_DIR, 'images', 'icon_512x512.png'),
            backgroundColor: '#0c0b11',
            autoHideMenuBar: true,
        });
        win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
        win.loadURL(`http://127.0.0.1:${PORT}/`);
    });
    app.on('window-all-closed', () => app.quit());
}
