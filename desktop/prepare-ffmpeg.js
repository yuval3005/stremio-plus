// Puts the ffmpeg/ffprobe programs for one CPU type (x64 or arm64) next to the app.
// x64 comes straight from the ffmpeg-static / ffprobe-static packages. arm64 is downloaded
// from the same ffmpeg-static project's releases, because the packages only ship the build machine's type.
const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const arch = process.argv[2] || 'x64';
const out = path.join(__dirname, `bin-${arch}`);
fs.mkdirSync(out, { recursive: true });
const win = process.platform === 'win32';
const target = (name) => path.join(out, win ? `${name}.exe` : name);
const finish = (name) => { fs.chmodSync(target(name), 0o755); console.log('ready', name, fs.statSync(target(name)).size); };

const download = (url, redirects = 0) => new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'stremio-plus-build' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 8) {
            res.resume();
            resolve(download(res.headers.location, redirects + 1));
            return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error(`${url} -> HTTP ${res.statusCode}`)); return; }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
});

(async () => {
    if (arch === process.arch) {
        fs.copyFileSync(require('ffmpeg-static'), target('ffmpeg'));
        fs.copyFileSync(require('ffprobe-static').path, target('ffprobe'));
    } else if (arch === 'arm64' && process.platform === 'linux') {
        const tag = require('ffmpeg-static/package.json')['ffmpeg-static']['binary-release-tag'];
        const gz = await download(`https://github.com/eugeneware/ffmpeg-static/releases/download/${tag}/ffmpeg-linux-arm64.gz`);
        fs.writeFileSync(target('ffmpeg'), zlib.gunzipSync(gz));
        const probeDir = path.join(path.dirname(require.resolve('ffprobe-static')), 'bin', 'linux', 'arm64', 'ffprobe');
        fs.copyFileSync(probeDir, target('ffprobe'));
    } else {
        throw new Error(`no ffmpeg for ${arch} on ${process.platform}`);
    }
    finish('ffmpeg');
    finish('ffprobe');
})().catch((error) => { console.error(error.message); process.exit(1); });
