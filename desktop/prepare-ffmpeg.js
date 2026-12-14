// Copies the ffmpeg/ffprobe binaries (from the ffmpeg-static / ffprobe-static packages) next to the app.
const fs = require('fs');
const path = require('path');

const arch = process.argv[2] || 'x64';
const out = path.join(__dirname, `bin-${arch}`);
fs.mkdirSync(out, { recursive: true });
const win = process.platform === 'win32';
const copy = (from, name) => {
    const target = path.join(out, win ? `${name}.exe` : name);
    fs.copyFileSync(from, target);
    fs.chmodSync(target, 0o755);
    console.log('copied', name, fs.statSync(target).size);
};
copy(require('ffmpeg-static'), 'ffmpeg');
copy(require('ffprobe-static').path, 'ffprobe');
