// Shows "Update available" when a newer build is published on GitHub. One click installs it.
const React = require('react');

const RELEASE_API = 'https://api.github.com/repos/yuval3005/stremio-plus/releases/tags/latest';
const RELEASE_PAGE = 'https://github.com/yuval3005/stremio-plus/releases/latest';
const DOWNLOAD = 'https://github.com/yuval3005/stremio-plus/releases/latest/download/';

const barStyle = {
    position: 'fixed', left: '50%', bottom: '1.5rem', transform: 'translateX(-50%)', zIndex: 100000,
    display: 'flex', alignItems: 'center', gap: '0.8rem', padding: '0.7rem 1rem', maxWidth: '92vw',
    background: '#1b1a26', color: '#fff', border: '1px solid #7b5bf5', borderRadius: '0.8rem',
    boxShadow: '0 0.5rem 2rem rgba(0,0,0,0.5)', fontSize: '1rem',
};
const buttonStyle = (primary) => ({
    border: 'none', borderRadius: '0.5rem', padding: '0.5rem 0.9rem', cursor: 'pointer', fontSize: '1rem',
    background: primary ? '#7b5bf5' : 'transparent', color: '#fff',
});

const PlusUpdateBanner = () => {
    const [update, setUpdate] = React.useState(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState(false);

    React.useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const mine = await (await fetch('/build-info.json', { cache: 'no-store' })).json();
                if (!mine || !mine.build) return;
                const release = await (await fetch(RELEASE_API)).json();
                const match = /build[ :]+(\d+)/i.exec(release.body || '');
                if (!match || cancelled) return;
                const latest = parseInt(match[1], 10);
                if (latest > mine.build && sessionStorage.getItem('plusUpdateDismissed') !== String(latest)) setUpdate({ latest });
            } catch (e) { /* offline or no build info (dev build) */ }
        })();
        return () => { cancelled = true; };
    }, []);

    const install = React.useCallback(async () => {
        const desktop = window.stremioPlusDesktop;
        if (desktop && desktop.installUpdate) {
            setBusy(true);
            const result = await desktop.installUpdate().catch(() => ({ ok: false }));
            if (!result || !result.ok) { setBusy(false); setError(true); }
            return;
        }
        const capacitor = window.Capacitor;
        const url = capacitor && capacitor.isNativePlatform && capacitor.isNativePlatform() ? DOWNLOAD + 'Stremio-Plus-Android.apk' : RELEASE_PAGE;
        try {
            const app = capacitor && (capacitor.Plugins && capacitor.Plugins.App ? capacitor.Plugins.App : capacitor.registerPlugin('App'));
            if (app && app.openUrl) { await app.openUrl({ url }); return; }
        } catch (e) { /* fall through */ }
        window.open(url, '_blank');
    }, []);

    const later = React.useCallback(() => {
        try { sessionStorage.setItem('plusUpdateDismissed', String(update.latest)); } catch (e) { /* ignore */ }
        setUpdate(null);
    }, [update]);

    if (!update) return null;
    return React.createElement('div', { style: barStyle },
        React.createElement('span', null, busy ? 'Downloading the update… the installer will open when it is ready.' : (error ? 'The update could not be downloaded. Try again?' : 'A new version of Stremio Plus is available.')),
        !busy && React.createElement('button', { style: buttonStyle(true), onClick: install }, 'Update'),
        !busy && React.createElement('button', { style: buttonStyle(false), onClick: later }, 'Later'));
};

module.exports = PlusUpdateBanner;
