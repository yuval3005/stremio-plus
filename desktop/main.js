// Stremio Plus desktop shell (Electron). Serves the built web app on a fixed local port
// (fixed so your login/settings, stored per-origin, survive restarts) and opens it in a window.
// Torrent playback/downloads need a Stremio streaming server: the one from your installed
// Stremio (http://127.0.0.1:11470), or your own server - set it in Settings > Streaming.
const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const { spawn } = require('child_process');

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

// Starts the streaming server from the Stremio you already have installed, in the background
// (no Stremio window), unless one is already running. Stopped again when Stremio Plus closes.
let serverProcess = null;
const serverRunning = () => new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:11470/settings', (res) => { res.resume(); resolve(true); });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => { req.destroy(); resolve(false); });
});
const startInstalledStremio = async () => {
    if (process.platform !== 'win32') return;
    const local = process.env.LOCALAPPDATA || '';
    const programs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
    const folders = [
        path.join(local, 'Programs', 'LNV', 'Stremio-4'),
        path.join(local, 'Programs', 'Stremio'),
        ...programs.flatMap((dir) => [path.join(dir, 'Stremio'), path.join(dir, 'LNV', 'Stremio-4')])
    ];
    for (const folder of folders) {
        const runtime = path.join(folder, 'stremio-runtime.exe');
        const script = path.join(folder, 'server.js');
        if (fs.existsSync(runtime) && fs.existsSync(script)) {
            serverProcess = spawn(runtime, [script], { cwd: folder, windowsHide: true, stdio: 'ignore' });
            serverProcess.on('error', () => { serverProcess = null; });
            return;
        }
    }
    const services = [path.join(local, 'Programs', 'StremioService', 'stremio-service.exe'), ...programs.map((dir) => path.join(dir, 'Stremio Service', 'stremio-service.exe'))];
    const service = services.find((file) => fs.existsSync(file));
    if (service) {
        serverProcess = spawn(service, [], { windowsHide: true, stdio: 'ignore', detached: true });
        serverProcess.on('error', () => { serverProcess = null; });
    }
};
// Preferred: the open-source streaming server built into this app. Fallback: the installed Stremio's.
let ownServer = null;
const startStremioServer = async () => {
    if (await serverRunning()) return;
    try {
        ownServer = await require('./torrent-server.js').start({ port: 11470 });
    } catch (error) {
        await startInstalledStremio();
    }
};
app.on('quit', () => {
    if (ownServer) ownServer.close(); if (serverProcess) { try { serverProcess.kill(); } catch (e) { /* already closed */ } } });

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.whenReady().then(async () => {
        startStremioServer().catch(() => {});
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
