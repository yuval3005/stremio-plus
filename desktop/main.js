// Stremio Plus desktop shell (Electron). Serves the built web app on a fixed local port
// (fixed so your login/settings, stored per-origin, survive restarts) and opens it in a window.
// Torrent playback/downloads need a Stremio streaming server: the one from your installed
// Stremio (http://127.0.0.1:11470), or your own server - set it in Settings > Streaming.
const { app, BrowserWindow, shell, dialog, ipcMain, net } = require('electron');
const crypto = require('crypto');
const path = require('path');
const http = require('http');
const fs = require('fs');
const { spawn } = require('child_process');

if (process.platform === 'linux') {
    app.commandLine.appendSwitch('no-sandbox'); // AppImage can't use the setuid sandbox
    // A blank window is common on Linux (Wayland / some GPU drivers): draw in software unless asked otherwise.
    if (!process.env.STREMIO_PLUS_GPU) app.disableHardwareAcceleration();
}

if (app.isPackaged) process.env.STREMIO_PLUS_FFMPEG_DIR = path.join(process.resourcesPath, 'bin');

const PORT = 47832;
const BUILD_DIR = path.join(__dirname, '..', 'build');
const MIME = {
    '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.mov': 'video/quicktime', '.webm': 'video/webm', '.ts': 'video/mp2t', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

// ---- Downloads: saved to a folder you choose, listed in Library > Downloaded ----
let config = {};
let downloads = [];
const activeItems = new Map();
const dataFile = (name) => path.join(app.getPath('userData'), name);
const loadJson = (name, fallback) => { try { return JSON.parse(fs.readFileSync(dataFile(name), 'utf8')); } catch (e) { return fallback; } };
const saveJson = (name, value) => { try { fs.writeFileSync(dataFile(name), JSON.stringify(value)); } catch (e) { /* ignore */ } };

const serveLocalFile = (req, res, id) => {
    const entry = downloads.find((item) => item.id === id);
    if (!entry || !fs.existsSync(entry.path)) { res.statusCode = 404; res.end('Not found'); return; }
    const total = fs.statSync(entry.path).size;
    let start = 0;
    let end = total - 1;
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    res.setHeader('Content-Type', MIME[path.extname(entry.path).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    if (range) {
        if (range[1] !== '') { start = parseInt(range[1], 10); if (range[2] !== '') end = Math.min(parseInt(range[2], 10), total - 1); }
        else if (range[2] !== '') start = Math.max(total - parseInt(range[2], 10), 0);
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    }
    res.setHeader('Content-Length', Math.max(end - start + 1, 0));
    fs.createReadStream(entry.path, { start, end }).pipe(res);
};

const setupDownloads = (win) => {
    config = loadJson('config.json', {});
    downloads = loadJson('downloads.json', []).map((item) => (item.state === 'progressing' || item.state === 'paused' ? { ...item, state: 'interrupted' } : item));
    let timer = null;
    const push = () => { if (!win.isDestroyed()) win.webContents.send('downloads:update', downloads); };
    const schedule = () => {
        if (timer) return;
        timer = setTimeout(() => { timer = null; saveJson('downloads.json', downloads); push(); }, 500);
    };
    win.webContents.session.on('will-download', (event, item) => {
        if (!config.downloadDir || !fs.existsSync(config.downloadDir)) {
            const chosen = dialog.showOpenDialogSync(win, { title: 'Choose a folder for your downloads', properties: ['openDirectory', 'createDirectory'] });
            if (!chosen || chosen.length === 0) { item.cancel(); return; }
            config.downloadDir = chosen[0];
            saveJson('config.json', config);
        }
        let name = item.getFilename();
        try { name = decodeURIComponent(name); } catch (e) { /* keep */ }
        name = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'download';
        const ext = path.extname(name);
        const base = name.slice(0, name.length - ext.length);
        let target = path.join(config.downloadDir, name);
        for (let n = 2; fs.existsSync(target); n += 1) target = path.join(config.downloadDir, `${base} (${n})${ext}`);
        item.setSavePath(target);
        const entry = { id: crypto.randomUUID(), name: path.basename(target), path: target, size: item.getTotalBytes(), received: 0, state: 'progressing', startedAt: Date.now() };
        downloads.unshift(entry);
        activeItems.set(entry.id, item);
        item.on('updated', (e, state) => {
            entry.received = item.getReceivedBytes();
            entry.size = item.getTotalBytes() || entry.size;
            entry.state = state === 'interrupted' ? 'interrupted' : 'progressing';
            schedule();
        });
        item.once('done', (e, state) => {
            entry.received = item.getReceivedBytes();
            entry.state = state;
            activeItems.delete(entry.id);
            saveJson('downloads.json', downloads);
            push();
        });
        push();
    });
    ipcMain.handle('downloads:list', () => downloads);
    ipcMain.handle('downloads:show', (e, id) => { const entry = downloads.find((item) => item.id === id); if (entry) shell.showItemInFolder(entry.path); });
    ipcMain.handle('downloads:getFolder', () => config.downloadDir || null);
    ipcMain.handle('downloads:chooseFolder', async () => {
        const chosen = await dialog.showOpenDialog(win, { title: 'Choose a folder for your downloads', properties: ['openDirectory', 'createDirectory'] });
        if (!chosen.canceled && chosen.filePaths[0]) { config.downloadDir = chosen.filePaths[0]; saveJson('config.json', config); }
        return config.downloadDir || null;
    });
    ipcMain.handle('downloads:remove', (e, id, deleteFile) => {
        const entry = downloads.find((item) => item.id === id);
        if (!entry) return;
        const active = activeItems.get(id);
        if (active) { active.cancel(); activeItems.delete(id); }
        downloads = downloads.filter((item) => item.id !== id);
        saveJson('downloads.json', downloads);
        if (deleteFile) fs.rm(entry.path, { force: true }, () => {});
        push();
    });
};

const serve = () => new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
        let urlPath;
        try { urlPath = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.statusCode = 400; res.end('Bad request'); return; }
        if (urlPath.startsWith('/local/')) {
            serveLocalFile(req, res, urlPath.slice('/local/'.length));
            return;
        }
        let file = path.join(BUILD_DIR, urlPath);
        if (!file.startsWith(BUILD_DIR + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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
    if (process.platform !== 'win32') return false;
    const local = process.env.LOCALAPPDATA || '';
    const programs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
    const lnv = path.join(local, 'Programs', 'LNV');
    let lnvFolders = [];
    try { lnvFolders = fs.readdirSync(lnv).map((name) => path.join(lnv, name)); } catch (e) { /* not there */ }
    const folders = [
        ...lnvFolders,
        path.join(local, 'Programs', 'Stremio'),
        ...programs.flatMap((dir) => [path.join(dir, 'Stremio'), path.join(dir, 'LNV', 'Stremio-4'), path.join(dir, 'LNV', 'Stremio-5')])
    ];
    for (const folder of folders) {
        const runtime = path.join(folder, 'stremio-runtime.exe');
        const script = path.join(folder, 'server.js');
        if (fs.existsSync(runtime) && fs.existsSync(script)) {
            // NO_CORS is what the real Stremio app sets: without it the server refuses requests from other web addresses.
            serverProcess = spawn(runtime, [script], { cwd: folder, windowsHide: true, stdio: 'ignore', env: { ...process.env, NO_CORS: '1' } });
            serverProcess.on('error', () => { serverProcess = null; });
            return true;
        }
    }
    const services = [path.join(local, 'Programs', 'StremioService', 'stremio-service.exe'), ...programs.map((dir) => path.join(dir, 'Stremio Service', 'stremio-service.exe'))];
    const service = services.find((file) => fs.existsSync(file));
    if (service) {
        serverProcess = spawn(service, [], { windowsHide: true, stdio: 'ignore', detached: true });
        serverProcess.on('error', () => { serverProcess = null; });
        return true;
    }
    return false;
};
// Two engines, switchable in Settings > Streaming: the built-in open-source one (default)
// or the one from the Stremio you have installed.
let ownServer = null;
let mainWindow = null;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const startBuiltIn = async () => {
    ownServer = await require('./torrent-server.js').start({ port: 11470 });
};
const stopEngines = async () => {
    if (ownServer) { ownServer.close(); ownServer = null; }
    if (serverProcess) { try { serverProcess.kill(); } catch (e) { /* already closed */ } serverProcess = null; }
    await wait(800);
};
const applyEngine = async (mode) => {
    await stopEngines();
    if (mode === 'installed') {
        if (await serverRunning()) return { ok: true };
        if (!(await startInstalledStremio())) return { ok: false, message: 'Stremio is not installed on this PC.' };
        for (let i = 0; i < 60; i += 1) { await wait(500); if (await serverRunning()) return { ok: true }; }
        return { ok: false, message: 'Stremio is installed but its streaming engine did not start.' };
    }
    if (await serverRunning()) return { ok: false, message: 'Another streaming engine is already running (maybe the Stremio app). Close it first.' };
    try { await startBuiltIn(); return { ok: true }; } catch (e) { return { ok: false, message: 'The built-in engine could not start.' }; }
};
const startStremioServer = async () => {
    if (await serverRunning()) return;
    if (config.engine === 'installed' && await startInstalledStremio()) {
        for (let i = 0; i < 60; i += 1) { await wait(500); if (await serverRunning()) return; }
        await stopEngines(); // the installed engine never came up: use the built-in one instead
    }
    try { await startBuiltIn(); } catch (e) { await startInstalledStremio(); }
};

// One-click update: download the newest installer from GitHub, start it and close the app.
// (Linux: opens the download page, since each distro uses a different package.)
const RELEASE_DOWNLOAD = 'https://github.com/yuval3005/stremio-plus/releases/latest/download/';
ipcMain.handle('update:install', async () => {
    try {
        if (process.platform !== 'win32') {
            await shell.openExternal('https://github.com/yuval3005/stremio-plus/releases/latest');
            return { ok: true };
        }
        const response = await net.fetch(`${RELEASE_DOWNLOAD}Stremio-Plus-Windows-Installer.exe`);
        if (!response.ok) return { ok: false };
        const file = path.join(app.getPath('temp'), 'Stremio-Plus-Update.exe');
        fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
        spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
        setTimeout(() => app.quit(), 800);
        return { ok: true };
    } catch (e) {
        return { ok: false };
    }
});
ipcMain.handle('engine:get', () => ({ mode: config.engine === 'installed' ? 'installed' : 'builtin', supported: process.platform === 'win32' }));
ipcMain.handle('engine:set', async (e, mode) => {
    const next = mode === 'installed' ? 'installed' : 'builtin';
    const result = await applyEngine(next);
    if (result.ok) {
        config.engine = next; saveJson('config.json', config);
        setTimeout(() => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload(); }, 600);
    }
    else await applyEngine(config.engine === 'installed' ? 'installed' : 'builtin');
    return { ...result, mode: config.engine === 'installed' ? 'installed' : 'builtin' };
});
app.on('quit', () => {
    if (ownServer) ownServer.close(); if (serverProcess) { try { serverProcess.kill(); } catch (e) { /* already closed */ } } });

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.whenReady().then(async () => {
        config = loadJson('config.json', {});
        await startStremioServer().catch(() => {});
        await serve();
        const win = new BrowserWindow({
            width: 1400,
            height: 900,
            title: 'Stremio Plus',
            icon: path.join(BUILD_DIR, 'images', 'icon_512x512.png'),
            backgroundColor: '#0c0b11',
            autoHideMenuBar: true,
            webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
        });
        mainWindow = win;
        setupDownloads(win);
        const logFile = path.join(app.getPath('userData'), 'log.txt');
        const log = (line) => { try { fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); } catch (e) { /* ignore */ } };
        log(`start ${app.getVersion()} on ${process.platform}`);
        win.webContents.on('did-fail-load', (e, code, description, url) => log(`did-fail-load ${code} ${description} ${url}`));
        win.webContents.on('render-process-gone', (e, details) => log(`render-process-gone ${details.reason}`));
        win.webContents.on('console-message', (e, level, message, line, source) => { if (level >= 2) log(`console ${message} (${source}:${line})`); });
        // Only ever hand normal web links to the system browser, and never let the app window navigate away from itself.
        win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
        win.webContents.on('will-navigate', (event, url) => {
            if (!url.startsWith(`http://127.0.0.1:${PORT}/`)) { event.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
        });
        win.loadURL(`http://127.0.0.1:${PORT}/`);
    });
    app.on('window-all-closed', () => app.quit());
}
