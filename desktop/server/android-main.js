// Entry point for the Android build: runs the streaming server inside the app (Node.js Mobile).
require('./index.js').start({ host: '127.0.0.1', port: 11470 }).catch(() => {});
