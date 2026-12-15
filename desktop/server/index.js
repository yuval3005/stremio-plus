// Built-in streaming server for Stremio Plus (open source, based on WebTorrent).
// Speaks the small part of the Stremio streaming-server protocol the app needs:
//   GET /settings, /heartbeat, /network-info, /device-info, /casting, /stats.json
//   GET /<infoHash>/<fileIdx>   (HTTP range streaming, also used by the Download button)
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const WebTorrent = require('webtorrent');
const transcode = require('./transcode');
const makeDownloads = require('./downloads');

const DEFAULT_TRACKERS = [
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://open.stealth.si:80/announce',
    'udp://tracker.torrent.eu.org:451/announce',
    'udp://exodus.desync.com:6969/announce',
    'udp://open.demonii.com:1337/announce',
    'udp://explodie.org:6969/announce',
    'udp://tracker.moeking.me:6969/announce',
    'udp://tracker.tiny-vps.com:6969/announce',
    'udp://tracker.dler.org:6969/announce',
    'udp://opentracker.i2p.rocks:6969/announce',
    'udp://tracker1.bt.moack.co.kr:80/announce',
    'udp://tracker.theoks.net:6969/announce',
    'udp://p4p.arenabg.com:1337/announce',
    'udp://tracker.0x7c0.com:6969/announce',
    'udp://www.torrent.eu.org:451/announce',
    'udp://retracker.lanta-net.ru:2710/announce',
    'udp://tracker.openbittorrent.com:6969/announce',
    'https://tracker.tamersunion.org:443/announce'
];
let extraTrackers = [];
// Refresh a community list of working trackers in the background (cached on disk, silent on failure).
const refreshTrackers = (cacheFile) => {
    try { extraTrackers = fs.readFileSync(cacheFile, 'utf8').split('\n').map((t) => t.trim()).filter(Boolean); } catch (e) { /* none yet */ }
    require('https').get('https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_best.txt', (res) => {
        if (res.statusCode !== 200) { res.resume(); return; }
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
            const list = body.split('\n').map((t) => t.trim()).filter((t) => /^(udp|http|https):\/\//.test(t)).slice(0, 40);
            if (list.length > 0) { extraTrackers = list; try { fs.writeFileSync(cacheFile, list.join('\n')); } catch (e) { /* ignore */ } }
        });
    }).on('error', () => {}).setTimeout(8000, function onTimeout() { this.destroy(); });
};
const MIME = {
    '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm',
    '.avi': 'video/x-msvideo', '.mov': 'video/quicktime', '.ts': 'video/mp2t', '.mp3': 'audio/mpeg',
    '.flac': 'audio/flac', '.srt': 'application/x-subrip', '.vtt': 'text/vtt'
};
const VIDEO = /\.(mp4|m4v|mkv|webm|avi|mov|ts|wmv|flv)$/i;
const MAX_TORRENTS = 3;

const start = ({ port = 11470, host = '127.0.0.1', cacheDir = path.join(os.tmpdir(), 'stremio-plus-cache'), downloadDir = null } = {}) => new Promise((resolve, reject) => {
    const client = new WebTorrent({ maxConns: 200 });
    refreshTrackers(path.join(os.tmpdir(), 'stremio-plus-trackers.txt'));
    client.on('error', () => {});
    const baseUrl = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`;
    const order = [];
    let downloads = null;

    const cors = (res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
    };
    const json = (res, data, status = 200) => {
        cors(res);
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(data));
    };

    const settings = () => ({
        options: [],
        values: {
            serverVersion: '4.20.8', baseUrl, appPath: cacheDir, cacheRoot: cacheDir, cacheSize: 2147483648,
            remoteHttps: '', localAddonEnabled: false, transcodeHorsepower: 0.75, transcodeMaxBitRate: 0,
            transcodeConcurrency: 1, transcodeTrackConcurrency: 1, transcodeHardwareAccel: false,
            transcodeProfile: null, transcodeMaxWidth: 1920, allTranscodeProfiles: [], proxyStreamsEnabled: false,
            btMaxConnections: 100, btHandshakeTimeout: 20000, btRequestTimeout: 4000,
            btDownloadSpeedSoftLimit: 2621440, btDownloadSpeedHardLimit: 4194304, btMinPeersForStable: 5
        },
        baseUrl,
        networkInfo: { availableInterfaces: ['127.0.0.1'] }
    });

    const getTorrent = (infoHash, trackers) => new Promise((resolveTorrent, rejectTorrent) => {
        const existing = client.torrents.find((torrent) => torrent.infoHash === infoHash);
        const finish = (torrent) => {
            const index = order.indexOf(infoHash);
            if (index !== -1) order.splice(index, 1);
            order.push(infoHash);
            while (order.length > MAX_TORRENTS) {
                const old = client.torrents.find((torrent) => torrent.infoHash === order[0]);
                order.shift();
                if (old && !old.__download) old.destroy({ destroyStore: true });
            }
            resolveTorrent(torrent);
        };
        const ready = (torrent) => (torrent.ready ? finish(torrent) : torrent.once('ready', () => finish(torrent)));
        if (existing) return ready(existing);
        const magnet = `magnet:?xt=urn:btih:${infoHash}${[...new Set([...trackers, ...DEFAULT_TRACKERS, ...extraTrackers])].map((t) => `&tr=${encodeURIComponent(t)}`).join('')}`;
        const timer = setTimeout(() => rejectTorrent(new Error('No peers found')), 120000);
        const torrent = client.add(magnet, { path: cacheDir });
        torrent.once('error', (error) => { clearTimeout(timer); rejectTorrent(error); });
        torrent.once('ready', () => { clearTimeout(timer); finish(torrent); });
        return undefined;
    });

    const pickFile = (torrent, idx) => {
        if (Number.isInteger(idx) && idx >= 0 && torrent.files[idx]) return torrent.files[idx];
        const videos = torrent.files.filter((file) => VIDEO.test(file.name));
        return (videos.length > 0 ? videos : torrent.files).reduce((best, file) => (!best || file.length > best.length ? file : best), null);
    };

    const stats = (torrent) => ({
        infoHash: torrent.infoHash, name: torrent.name, peers: torrent.numPeers, unchoked: torrent.numPeers,
        downloaded: torrent.downloaded, downloadSpeed: torrent.downloadSpeed, uploaded: torrent.uploaded,
        files: torrent.files.map((file) => ({ name: file.name, path: file.path, length: file.length }))
    });

    const stream = async (req, res, infoHash, idx, query) => {
        const trackers = query.getAll('tr').map((tracker) => tracker.replace(/^tracker:/, ''));
        let torrent;
        try {
            torrent = await getTorrent(infoHash, trackers);
        } catch (error) {
            cors(res);
            res.statusCode = 504;
            res.end(String(error.message || error));
            return;
        }
        const file = pickFile(torrent, idx);
        if (!file) { cors(res); res.statusCode = 404; res.end('No file'); return; }
        // Don't download the rest of a season pack: only the file being watched, read-ahead first.
        if (torrent.__selected !== file.path) {
            torrent.__selected = file.path;
            try { torrent.deselect(0, torrent.pieces.length - 1, 0); } catch (e) { /* ignore */ }
            file.select();
        }
        const total = file.length;
        let startByte = 0;
        let endByte = total - 1;
        const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
        cors(res);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', MIME[path.extname(file.name).toLowerCase()] || 'application/octet-stream');
        res.setHeader('transferMode.dlna.org', 'Streaming');
        if (query.has('download')) res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.name)}"`);
        if (range) {
            if (range[1] !== '') {
                startByte = parseInt(range[1], 10);
                if (range[2] !== '') endByte = Math.min(parseInt(range[2], 10), total - 1);
            } else if (range[2] !== '') {
                startByte = Math.max(total - parseInt(range[2], 10), 0);
            }
            if (startByte > endByte || startByte >= total) {
                res.statusCode = 416;
                res.setHeader('Content-Range', `bytes */${total}`);
                res.end();
                return;
            }
            res.statusCode = 206;
            res.setHeader('Content-Range', `bytes ${startByte}-${endByte}/${total}`);
        }
        res.setHeader('Content-Length', endByte - startByte + 1);
        if (req.method === 'HEAD') { res.end(); return; }
        const source = file.createReadStream({ start: startByte, end: endByte });
        const close = () => source.destroy();
        res.on('close', close);
        source.on('error', () => res.destroy());
        source.pipe(res);
    };

    const server = http.createServer((req, res) => {
        const url = new URL(req.url, baseUrl);
        const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
        if (req.method === 'OPTIONS') { cors(res); res.statusCode = 204; res.end(); return; }
        const [first, second, third] = parts;
        if (first === 'plus' && downloads) { downloads.handle(req, res, parts, url); return undefined; }
        if (first === 'hlsv2') { transcode.handle(req, res, parts, url, { cors, json, cacheDir }).catch(() => res.destroy()); return undefined; }
        if (first === 'settings') return json(res, settings());
        if (first === 'heartbeat') return json(res, { success: true });
        if (first === 'network-info') return json(res, { availableInterfaces: ['127.0.0.1'] });
        if (first === 'device-info') return json(res, { availableHardwareAccelerations: [] });
        if (first === 'casting') return json(res, []);
        if (first === 'hwaccel-profiler') return json(res, { successful: [] });
        if (first === 'stats.json') return json(res, Object.fromEntries(client.torrents.map((torrent) => [torrent.infoHash, stats(torrent)])));
        if (/^[0-9a-f]{40}$/i.test(first || '')) {
            const infoHash = first.toLowerCase();
            if (second === 'create') {
                // Warm-up: start finding peers and fetching the file list right away, so playback starts faster.
                getTorrent(infoHash, url.searchParams.getAll('tr').map((t) => t.replace(/^tracker:/, '')))
                    .then((torrent) => { if (!torrent.__selected) { try { torrent.deselect(0, torrent.pieces.length - 1, 0); } catch (e) { /* ignore */ } } })
                    .catch(() => {});
                return json(res, { infoHash });
            }
            if (second === 'stats.json' || third === 'stats.json') {
                const torrent = client.torrents.find((item) => item.infoHash === infoHash);
                return json(res, torrent ? stats(torrent) : {});
            }
            const idx = second === undefined ? -1 : parseInt(second, 10);
            stream(req, res, infoHash, idx, url.searchParams).catch(() => res.destroy());
            return undefined;
        }
        cors(res);
        res.statusCode = 404;
        res.end('Not found');
        return undefined;
    });
    if (downloadDir) downloads = makeDownloads({ client, dir: downloadDir, trackers: () => [...DEFAULT_TRACKERS, ...extraTrackers], cors, json });
    server.on('error', reject);
    server.listen(port, host, () => resolve({
        port,
        close: () => { transcode.shutdown(); client.destroy(); server.close(); fs.rm(cacheDir, { recursive: true, force: true }, () => {}); }
    }));
});

module.exports = { start };

if (require.main === module) {
    start({ host: process.env.HOST || '0.0.0.0', port: Number(process.env.PORT) || 11470 })
        .then(({ port }) => console.log(`Stremio Plus streaming server running on port ${port}`))
        .catch((error) => { console.error(error.message); process.exit(1); });
}
