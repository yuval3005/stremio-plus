// Entry point for the Android build: runs the streaming server inside the app (Node.js Mobile).
let downloadDir = null;
try {
    // eslint-disable-next-line global-require, import/no-unresolved
    downloadDir = require('path').join(require('bridge').getDataPath(), 'downloads');
} catch (e) { downloadDir = require('path').join(require('os').tmpdir(), 'stremio-plus-downloads'); }
require('./index.js').start({ host: '127.0.0.1', port: 11470, downloadDir }).catch(() => {});
