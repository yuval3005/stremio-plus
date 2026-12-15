// On-the-fly conversion (Stremio "hlsv2" protocol) so files with sound or video the player can't handle still play.
// Uses ffmpeg/ffprobe from STREMIO_PLUS_FFMPEG_DIR. Without them the endpoints answer 404 and the player falls back.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SEG = 6; // seconds per segment
const sessions = new Map();
const probeCache = new Map();

const ffBin = (name) => {
    const dir = process.env.STREMIO_PLUS_FFMPEG_DIR;
    if (!dir) return null;
    const file = path.join(dir, process.platform === 'win32' ? `${name}.exe` : name);
    return fs.existsSync(file) ? file : null;
};
const available = () => ffBin('ffmpeg') !== null && ffBin('ffprobe') !== null;
const isHttp = (value) => typeof value === 'string' && /^https?:\/\//i.test(value);
const rate = (value) => { const [a, b] = String(value || '').split('/').map(Number); return a > 0 && b > 0 ? a / b : 0; };

const runProbe = (mediaURL) => new Promise((resolve, reject) => {
    if (probeCache.has(mediaURL)) { resolve(probeCache.get(mediaURL)); return; }
    execFile(ffBin('ffprobe'), ['-v', 'error', '-protocol_whitelist', 'http,https,tcp,tls,crypto', '-print_format', 'json', '-show_format', '-show_streams', '-analyzeduration', '15000000', '-probesize', '30000000', mediaURL],
        { timeout: 120000, maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
            if (error) { reject(error); return; }
            try {
                const data = JSON.parse(stdout);
                const kinds = ['audio', 'video', 'subtitle', 'attachment'];
                const probe = {
                    format: { name: String(data.format?.format_name ?? ''), duration: parseFloat(data.format?.duration) || 0 },
                    streams: (data.streams || []).map((s) => ({
                        id: s.index,
                        track: kinds.includes(s.codec_type) ? s.codec_type : 'data',
                        codec: s.codec_name,
                        channels: s.channels,
                        width: s.width,
                        height: s.height,
                        frameRate: rate(s.avg_frame_rate),
                        language: s.tags?.language,
                        title: s.tags?.title,
                        mimeType: s.tags?.mimetype,
                        filename: s.tags?.filename,
                    })),
                };
                probeCache.set(mediaURL, probe);
                resolve(probe);
            } catch (e) { reject(e); }
        });
});

const killSession = (session) => {
    if (session.proc) { try { session.proc.kill('SIGKILL'); } catch (e) { /* gone */ } session.proc = null; }
};
const dropSession = (id) => {
    const session = sessions.get(id);
    if (!session) return;
    killSession(session);
    sessions.delete(id);
    fs.rm(session.dir, { recursive: true, force: true }, () => {});
};

const startAt = (session, n) => {
    killSession(session);
    session.startSeg = n;
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'http,https,tcp,tls,crypto'];
    if (n > 0) args.push('-ss', String(n * SEG));
    args.push('-i', session.mediaURL, '-map', '0:v:0', '-map', '0:a:0?',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-threads', '0',
        '-vf', "scale='min(1920,iw)':-2", '-force_key_frames', `expr:gte(t,n_forced*${SEG})`, '-sc_threshold', '0',
        '-c:a', 'aac', '-b:a', '192k', '-ac', String(session.channels),
        '-muxdelay', '0', '-muxpreload', '0');
    if (n > 0) args.push('-output_ts_offset', String(n * SEG));
    args.push('-f', 'hls', '-hls_time', String(SEG), '-hls_list_size', '0', '-hls_segment_type', 'mpegts', '-start_number', String(n),
        '-hls_flags', 'temp_file+independent_segments', '-hls_segment_filename', path.join(session.dir, 'seg-%d.ts'), path.join(session.dir, `ff-${n}.m3u8`));
    const proc = spawn(ffBin('ffmpeg'), args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    session.proc = proc;
    proc.stderr.on('data', (chunk) => { session.lastError = String(chunk).slice(-400); });
    proc.on('close', () => { if (session.proc === proc) session.proc = null; });
    proc.on('error', (error) => { session.lastError = String(error.message); if (session.proc === proc) session.proc = null; });
};

const nextExpected = (session) => {
    let n = session.startSeg;
    while (fs.existsSync(path.join(session.dir, `seg-${n}.ts`))) n += 1;
    return n;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ensureSegment = async (session, n) => {
    const file = path.join(session.dir, `seg-${n}.ts`);
    if (fs.existsSync(file)) return file;
    let restarts = 0;
    const deadline = Date.now() + 150000;
    while (Date.now() < deadline) {
        if (fs.existsSync(file)) return file;
        const reachable = session.proc && n >= session.startSeg && n <= nextExpected(session) + 3;
        if (!reachable) {
            if (restarts >= 2) break;
            restarts += 1;
            startAt(session, n);
        }
        await sleep(250);
    }
    throw new Error(session.lastError || 'conversion timed out');
};

const handle = async (req, res, parts, url, helpers) => {
    const { cors, json, cacheDir } = helpers;
    const fail = (status, text) => { cors(res); res.statusCode = status; res.end(text); };
    if (!available()) { fail(404, 'ffmpeg not bundled'); return; }
    if (parts[1] === 'probe') {
        const mediaURL = url.searchParams.get('mediaURL');
        if (!isHttp(mediaURL)) { fail(400, 'bad mediaURL'); return; }
        try { json(res, await runProbe(mediaURL)); } catch (e) { fail(500, String(e.message || e)); }
        return;
    }
    const id = parts[1];
    const what = parts[2];
    if (!/^[a-z0-9]{8,64}$/i.test(id || '')) { fail(404, 'bad id'); return; }
    if (what === 'master.m3u8') {
        const mediaURL = url.searchParams.get('mediaURL');
        if (!isHttp(mediaURL)) { fail(400, 'bad mediaURL'); return; }
        let probe;
        try { probe = await runProbe(mediaURL); } catch (e) { fail(500, String(e.message || e)); return; }
        if (!(probe.format.duration > 0)) { fail(500, 'unknown duration'); return; }
        const audio = probe.streams.find((s) => s.track === 'audio');
        const maxChannels = parseInt(url.searchParams.get('maxAudioChannels'), 10) || 2;
        dropSession(id);
        while (sessions.size >= 2) dropSession(sessions.keys().next().value);
        const dir = path.join(cacheDir, 'hls', `${id}-${crypto.randomBytes(3).toString('hex')}`);
        fs.mkdirSync(dir, { recursive: true });
        sessions.set(id, { id, mediaURL, dir, duration: probe.format.duration, channels: Math.max(1, Math.min(audio?.channels || 2, maxChannels)), proc: null, startSeg: 0, touched: Date.now(), hasAudio: Boolean(audio) });
        cors(res);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(`#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=8000000,CODECS="avc1.640028${audio ? ',mp4a.40.2' : ''}"\nstream.m3u8\n`);
        return;
    }
    const session = sessions.get(id);
    if (!session) { fail(404, 'unknown session'); return; }
    session.touched = Date.now();
    if (what === 'stream.m3u8') {
        const count = Math.ceil(session.duration / SEG);
        let out = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:${SEG}\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n`;
        for (let i = 0; i < count; i += 1) {
            const length = i === count - 1 ? session.duration - SEG * (count - 1) : SEG;
            out += `#EXTINF:${Math.max(length, 0.1).toFixed(3)},\nseg-${i}.ts\n`;
        }
        out += '#EXT-X-ENDLIST\n';
        cors(res);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(out);
        return;
    }
    const match = /^seg-(\d+)\.ts$/.exec(what || '');
    if (!match) { fail(404, 'not found'); return; }
    try {
        const file = await ensureSegment(session, parseInt(match[1], 10));
        cors(res);
        res.setHeader('Content-Type', 'video/mp2t');
        res.setHeader('Content-Length', fs.statSync(file).size);
        fs.createReadStream(file).pipe(res);
    } catch (e) {
        fail(500, String(e.message || e));
    }
};

const idleTimer = setInterval(() => {
    sessions.forEach((session, id) => { if (Date.now() - session.touched > 15 * 60 * 1000) dropSession(id); });
}, 60000);
idleTimer.unref();

const shutdown = () => { [...sessions.keys()].forEach(dropSession); };

module.exports = { handle, shutdown, available };
