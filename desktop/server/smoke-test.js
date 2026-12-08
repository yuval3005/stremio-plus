// Starts the built-in server and streams the first bytes of a public test torrent (Sintel).
const http = require('http');
const { start } = require(require("path").resolve(process.argv[2]));
const get = (url, headers = {}) => new Promise((resolve, reject) => {
    http.get(url, { headers }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => { chunks.push(chunk); if (Buffer.concat(chunks).length >= 1024) res.destroy(); });
        res.on('close', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', reject);
    }).on('error', reject);
});
(async () => {
    const server = await start({ port: 11499 });
    const settings = await get('http://127.0.0.1:11499/settings');
    console.log('settings', settings.status, JSON.parse(settings.body.toString() || '{}').values ? 'ok' : 'bad');
    if (settings.status !== 200) throw new Error('settings failed');
    const video = await get('http://127.0.0.1:11499/08ada5a7a6183aae1e09d831df6748d566095a10/-1', { Range: 'bytes=0-1023' });
    console.log('stream', video.status, video.headers['content-range'], video.body.length, 'bytes');
    if (video.status !== 206 || video.body.length < 1024) throw new Error('stream failed');
    server.close();
    process.exit(0);
})().catch((error) => { console.error('SMOKE TEST FAILED:', error.message); process.exit(1); });
