// One interface for "saved downloads" that works in every app:
//  - Windows / Linux desktop apps: the Electron bridge (window.stremioPlusDesktop)
//  - Android app: the built-in engine's /plus/downloads endpoints
const ENGINE = 'http://127.0.0.1:11470';
const PLUS_HEADER = { 'x-stremio-plus': '1' };

const isAndroidApp = () => {
    try {
        const capacitor = window.Capacitor;
        return Boolean(capacitor && capacitor.isNativePlatform && capacitor.isNativePlatform());
    } catch (e) {
        return false;
    }
};

const androidBridge = () => {
    const listeners = new Set();
    let last = '';
    let timer = null;
    const fetchList = () => fetch(`${ENGINE}/plus/downloads`).then((response) => response.json());
    const poll = () => fetchList().then((data) => {
        const key = JSON.stringify(data);
        if (key !== last) { last = key; listeners.forEach((callback) => callback(data)); }
    }).catch(() => {});
    return {
        kind: 'android',
        canShow: false,
        canChooseFolder: false,
        list: fetchList,
        onUpdate: (callback) => {
            listeners.add(callback);
            if (!timer) timer = setInterval(poll, 2000);
            return () => {
                listeners.delete(callback);
                if (listeners.size === 0 && timer) { clearInterval(timer); timer = null; }
            };
        },
        remove: (id, deleteFile) => fetch(`${ENGINE}/plus/downloads/remove?id=${encodeURIComponent(id)}&deleteFile=${deleteFile ? 1 : 0}`, { headers: PLUS_HEADER }).then(() => poll()),
        show: () => Promise.resolve(),
        getFolder: () => Promise.resolve('inside the app (Stremio Plus > Downloaded)'),
        chooseFolder: () => Promise.resolve(null),
        localUrl: (id) => `${ENGINE}/plus/file/${id}`,
        add: ({ infoHash, fileIdx, url, name }) => {
            const query = new URLSearchParams();
            if (infoHash) { query.set('infoHash', infoHash); query.set('idx', String(typeof fileIdx === 'number' ? fileIdx : -1)); }
            if (url) query.set('url', url);
            if (name) query.set('name', name);
            return fetch(`${ENGINE}/plus/downloads/add?${query.toString()}`, { headers: PLUS_HEADER }).then((response) => response.json()).then((data) => Boolean(data && data.ok));
        },
    };
};

let cached = null;
const getBridge = () => {
    if (cached) return cached;
    const desktop = window.stremioPlusDesktop;
    if (desktop && desktop.list) cached = { canShow: true, canChooseFolder: true, ...desktop };
    else if (isAndroidApp()) cached = androidBridge();
    return cached;
};

module.exports = { getBridge, isAndroidApp };
