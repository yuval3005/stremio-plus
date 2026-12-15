// Download manager inside the streaming engine (used by the Android app; the Windows/Linux apps have their own in Electron).
// Endpoints (all under /plus/):
//   GET  /plus/downloads                    list
//   GET  /plus/downloads/add?infoHash=..&idx=..&name=..   or   ?url=..&name=..
//   GET  /plus/downloads/remove?id=..&deleteFile=1
//   GET  /plus/file/<id>                    play a finished download (range supported)
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo', '.mov': 'video/quicktime', '.ts': 'video/mp2t', '.mp3': 'audio/mpeg', '.flac': 'audio/flac' };
const VIDEO = /\.(mp4|m4v|mkv|webm|avi|mov|ts|wmv|flv)$/i;

module.exports = ({ client, dir, trackers, cors, json }) => {
    fs.mkdirSync(dir, { recursive: true });
    const listFile = path.join(dir, 'downloads.json');
    let list = [];
    try { list = JSON.parse(fs.readFileSync(listFile, 'utf8')); } catch (e) { list = []; }
    list.forEach((entry) => { if (entry.state === 'progressing') entry.state = 'interrupted'; });
    const active = new Map(); // id -> cancel()
    const save = () => { try { fs.writeFileSync(listFile, JSON.stringify(list)); } catch (e) { /* ignore */ } };
    const find = (id) => list.find((entry) => entry.id === id);
    const safeName = (name) => String(name || 'download').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 150);
    const uniquePath = (name) => {
        const ext = path.extname(name);
        const base = path.basename(name, ext);
        let candidate = path.join(dir, name);
        for (let i = 1; fs.existsSync(candidate); i += 1) candidate = path.join(dir, `${base} (${i})${ext}`);
        return candidate;
    };

    const addTorrent = (entry, infoHash, idx, extraTrackers) => {
        const magnet = `magnet:?xt=urn:btih:${infoHash}${[...new Set([...extraTrackers, ...trackers()])].map((t) => `&tr=${encodeURIComponent(t)}`).join('')}`;
        const begin = () => {
            const torrent = client.add(magnet, { path: dir });
            torrent.__download = true;
            let timer = null;
            const stop = (state) => {
                clearInterval(timer);
                active.delete(entry.id);
                entry.state = state;
                save();
                try { torrent.destroy({ destroyStore: false }); } catch (e) { /* gone */ }
            };
            active.set(entry.id, () => { stop('cancelled'); });
            torrent.once('error', () => stop('interrupted'));
            torrent.once('ready', () => {
                const videos = torrent.files.filter((file) => VIDEO.test(file.name));
                const pool = videos.length > 0 ? videos : torrent.files;
                const file = (Number.isInteger(idx) && idx >= 0 && torrent.files[idx]) || pool.reduce((best, f) => (!best || f.length > best.length ? f : best), null);
                if (!file) { stop('interrupted'); return; }
                try { torrent.deselect(0, torrent.pieces.length - 1, 0); } catch (e) { /* ignore */ }
                file.select();
                entry.name = safeName(file.name);
                entry.size = file.length;
                entry.path = path.join(dir, file.path);
                save();
                timer = setInterval(() => {
                    entry.received = Math.min(file.downloaded, file.length);
                    if (file.progress >= 1 || entry.received >= file.length) {
                        entry.received = file.length;
                        stop('completed');
                    }
                }, 1500);
            });
        };
        const dup = client.torrents.find((torrent) => torrent.infoHash === infoHash);
        if (dup) dup.destroy({ destroyStore: false }, begin); else begin();
    };

    const addUrl = (entry, url, redirects = 0) => {
        const lib = url.startsWith('https') ? https : http;
        const request = lib.get(url, { headers: { 'User-Agent': 'StremioPlus' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
                res.resume();
                addUrl(entry, new URL(res.headers.location, url).toString(), redirects + 1);
                return;
            }
            if (res.statusCode !== 200) { res.resume(); entry.state = 'interrupted'; save(); return; }
            entry.size = parseInt(res.headers['content-length'], 10) || 0;
            if (!entry.path) entry.path = uniquePath(entry.name);
            const out = fs.createWriteStream(entry.path);
            active.set(entry.id, () => { request.destroy(); out.destroy(); entry.state = 'cancelled'; active.delete(entry.id); save(); });
            res.on('data', (chunk) => { entry.received += chunk.length; });
            res.pipe(out);
            out.on('finish', () => { active.delete(entry.id); entry.state = 'completed'; save(); });
            res.on('error', () => { active.delete(entry.id); entry.state = 'interrupted'; save(); });
        });
        request.on('error', () => { active.delete(entry.id); entry.state = 'interrupted'; save(); });
    };

    const serveFile = (req, res, entry) => {
        if (!entry || entry.state !== 'completed' || !fs.existsSync(entry.path)) { cors(res); res.statusCode = 404; res.end('Not found'); return; }
        const total = fs.statSync(entry.path).size;
        const match = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
        let start = 0;
        let end = total - 1;
        if (match) {
            if (match[1] !== '') { start = parseInt(match[1], 10); if (match[2] !== '') end = Math.min(parseInt(match[2], 10), total - 1); } else if (match[2] !== '') start = Math.max(total - parseInt(match[2], 10), 0);
            if (start > end || start >= total) { cors(res); res.statusCode = 416; res.setHeader('Content-Range', `bytes */${total}`); res.end(); return; }
        }
        cors(res);
        res.statusCode = match ? 206 : 200;
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', MIME[path.extname(entry.path).toLowerCase()] || 'application/octet-stream');
        if (match) res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', end - start + 1);
        if (req.method === 'HEAD') { res.end(); return; }
        const stream = fs.createReadStream(entry.path, { start, end });
        res.on('close', () => stream.destroy());
        stream.on('error', () => res.destroy());
        stream.pipe(res);
    };

    // Only the app itself may use these endpoints: other web pages open on the same device must not be able to
    // list, start or delete downloads. (Browsers add an Origin header to cross-site requests; changes also need a custom header.)
    const ALLOWED_ORIGINS = ['http://127.0.0.1:47832', 'http://localhost', 'https://localhost', 'capacitor://localhost', 'http://127.0.0.1:11470', 'http://127.0.0.1:8080', 'http://127.0.0.1:47831'];
    const handle = (req, res, parts, url) => {
        const origin = req.headers.origin;
        if (origin && !ALLOWED_ORIGINS.includes(origin)) { res.statusCode = 403; res.end('Forbidden'); return; }
        if (parts[1] === 'downloads' && (parts[2] === 'add' || parts[2] === 'remove') && req.headers['x-stremio-plus'] !== '1') { res.statusCode = 403; res.end('Forbidden'); return; }
        if (parts[1] === 'file') { serveFile(req, res, find(parts[2])); return; }
        if (parts[1] !== 'downloads') { cors(res); res.statusCode = 404; res.end('Not found'); return; }
        const q = url.searchParams;
        if (parts[2] === 'add') {
            const id = crypto.randomBytes(6).toString('hex');
            const infoHash = (q.get('infoHash') || '').toLowerCase();
            const source = q.get('url');
            const entry = { id, name: safeName(q.get('name') || (source ? path.basename(new URL(source).pathname) : infoHash)), path: '', size: 0, received: 0, state: 'progressing', startedAt: Date.now() };
            if (/^[0-9a-f]{40}$/.test(infoHash)) {
                list.push(entry);
                save();
                addTorrent(entry, infoHash, parseInt(q.get('idx'), 10), q.getAll('tr'));
            } else if (source && /^https?:\/\//i.test(source)) {
                list.push(entry);
                save();
                addUrl(entry, source);
            } else {
                json(res, { ok: false }, 400);
                return;
            }
            json(res, { ok: true, id });
            return;
        }
        if (parts[2] === 'remove') {
            const entry = find(q.get('id'));
            if (entry) {
                const cancel = active.get(entry.id);
                if (cancel) cancel();
                list = list.filter((item) => item.id !== entry.id);
                save();
                if (q.get('deleteFile') === '1' && entry.path) fs.rm(entry.path, { force: true }, () => {});
            }
            json(res, { ok: true });
            return;
        }
        json(res, list);
    };

    return { handle, folder: dir };
};
