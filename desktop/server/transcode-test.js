// Self-test for the conversion endpoints: makes a video with AC3 sound (the usual "no sound" case),
// asks the engine to convert it, and checks that the result is H.264 + AAC with consistent segments.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const bundle = path.resolve(process.argv[2]);
const binDir = path.resolve(process.argv[3]);
process.env.STREMIO_PLUS_FFMPEG_DIR = binDir;
const exe = (n) => path.join(binDir, process.platform === 'win32' ? `${n}.exe` : n);
const { start } = require(bundle);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-test-'));
const media = path.join(work, 'test.mkv');
execFileSync(exe('ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=40:size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=40',
    '-c:v', 'libx264', '-g', '240', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', '-ac', '6', '-y', media]);

const fileServer = http.createServer((req, res) => {
    const total = fs.statSync(media).size;
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const startByte = m ? parseInt(m[1], 10) : 0;
    const endByte = m && m[2] ? parseInt(m[2], 10) : total - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/x-matroska', 'Accept-Ranges': 'bytes', 'Content-Length': endByte - startByte + 1, ...(m ? { 'Content-Range': `bytes ${startByte}-${endByte}/${total}` } : {}) });
    fs.createReadStream(media, { start: startByte, end: endByte }).pipe(res);
});

const get = (url) => new Promise((resolve, reject) => {
    http.get(url, { headers: { 'x-stremio-plus': '1' } }, (res) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks), type: res.headers['content-type'] })); }).on('error', reject);
});
const check = (condition, message) => { console.log(condition ? 'ok  ' : 'FAIL', message); if (!condition) process.exitCode = 1; };

(async () => {
    await new Promise((resolve) => fileServer.listen(0, '127.0.0.1', resolve));
    const mediaURL = `http://127.0.0.1:${fileServer.address().port}/test.mkv`;
    const server = await start({ port: 11498, cacheDir: path.join(work, 'cache'), downloadDir: path.join(work, 'dl') });
    const base = 'http://127.0.0.1:11498';
    const probe = JSON.parse((await get(`${base}/hlsv2/probe?mediaURL=${encodeURIComponent(mediaURL)}`)).body.toString());
    const audio = probe.streams.find((s) => s.track === 'audio');
    check(audio && audio.codec === 'ac3' && audio.channels === 6, `probe sees AC3 5.1 sound (${audio && audio.codec}, ${audio && audio.channels})`);
    check(probe.format.duration > 39, `probe duration ${probe.format.duration}`);
    const master = await get(`${base}/hlsv2/abcdef123456/master.m3u8?mediaURL=${encodeURIComponent(mediaURL)}&maxAudioChannels=2`);
    check(master.status === 200 && /stream\.m3u8/.test(master.body.toString()), 'master playlist');
    const list = (await get(`${base}/hlsv2/abcdef123456/stream.m3u8`)).body.toString();
    const count = (list.match(/#EXTINF/g) || []).length;
    check(count === 7, `playlist has ${count} segments (expect 7 for 40 s)`);
    for (const n of [0, 1, 5]) {
        const seg = await get(`${base}/hlsv2/abcdef123456/seg-${n}.ts`);
        check(seg.status === 200 && seg.body.length > 1000, `segment ${n} served (${seg.body.length} bytes)`);
        const file = path.join(work, `s${n}.ts`);
        fs.writeFileSync(file, seg.body);
        const info = JSON.parse(execFileSync(exe('ffprobe'), ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]).toString());
        const codecs = info.streams.map((s) => s.codec_name).sort().join('+');
        check(codecs === 'aac+h264', `segment ${n} is ${codecs}`);
        const start = parseFloat(info.format.start_time);
        console.log(`     segment ${n}: starts at ${start.toFixed(2)} s, lasts ${parseFloat(info.format.duration).toFixed(2)} s`);
        check(Math.abs(start - n * 6) < 1, `segment ${n} starts near ${n * 6} s`);
    }
    // Download manager (Android uses it): save the file through the engine, then play it back with a range request.
    const added = JSON.parse((await get(`${base}/plus/downloads/add?url=${encodeURIComponent(mediaURL)}&name=${encodeURIComponent('Test Movie.mkv')}`)).body.toString());
    check(added.ok === true, 'download accepted');
    let entry = null;
    for (let i = 0; i < 40 && !(entry && entry.state === 'completed'); i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        entry = JSON.parse((await get(`${base}/plus/downloads`)).body.toString())[0];
    }
    check(entry && entry.state === 'completed' && entry.size > 1000, `download finished (${entry && entry.state}, ${entry && entry.size} bytes)`);
    const piece = await new Promise((resolve, reject) => http.get(`${base}/plus/file/${entry.id}`, { headers: { Range: 'bytes=0-99' } }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, length: Buffer.concat(c).length })); }).on('error', reject));
    check(piece.status === 206 && piece.length === 100, `saved file plays with range requests (${piece.status}, ${piece.length} bytes)`);
    const foreign = await new Promise((resolve, reject) => http.get(`${base}/plus/downloads`, { headers: { Origin: 'https://evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    check(foreign === 403, `a web page from another site is refused (${foreign})`);
    const noHeader = await new Promise((resolve, reject) => http.get(`${base}/plus/downloads/remove?id=${entry.id}`, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    check(noHeader === 403, `changes without the app header are refused (${noHeader})`);
    await get(`${base}/plus/downloads/remove?id=${entry.id}&deleteFile=1`);
    check(JSON.parse((await get(`${base}/plus/downloads`)).body.toString()).length === 0, 'download removed from the list');
    server.close();
    fileServer.close();
    process.exit(process.exitCode || 0);
})().catch((error) => { console.error('TEST FAILED:', error.message); process.exit(1); });
