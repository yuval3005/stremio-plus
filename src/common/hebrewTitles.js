// Hebrew titles via TMDB (free API key). Used when the interface language is Hebrew.
// Everything is cached in localStorage so each title is only looked up once.
const React = require('react');

const KEY_STORAGE = 'stremio-plus-tmdb-key';
const CACHE_STORAGE = 'stremio-plus-he-titles';
const HEBREW_CODES = ['heb', 'he', 'he-IL'];

const read = (name, fallback) => {
    try { return JSON.parse(localStorage.getItem(name)) ?? fallback; } catch (e) { return fallback; }
};
const write = (name, value) => {
    try { localStorage.setItem(name, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
};

const isHebrew = (code) => HEBREW_CODES.includes(code);
const hasHebrewChars = (text) => /[\u0590-\u05FF]/.test(text);
const BUILT_IN_KEY = require('./tmdbKey');
const getKey = () => read(KEY_STORAGE, '') || BUILT_IN_KEY;
const setKey = (key) => write(KEY_STORAGE, key.trim());

const queue = [];
let cache = null;
const getCache = () => {
    if (cache === null) cache = read(CACHE_STORAGE, {});
    return cache;
};

const tmdb = async (path, params = {}) => {
    const key = getKey();
    const url = new URL(`https://api.themoviedb.org/3${path}`);
    const headers = {};
    // TMDB has two credentials: the short "API Key" (v3) and the long "Read Access Token" (v4). Accept both.
    if (key.length > 60) {
        headers.Authorization = `Bearer ${key}`;
    } else {
        url.searchParams.set('api_key', key);
    }
    url.searchParams.set('language', 'he-IL');
    Object.entries(params).forEach(([name, value]) => url.searchParams.set(name, value));
    const response = await fetch(url.toString(), { headers });
    if (response.status === 401 || response.status === 403) {
        // key rejected: forget it so the prompt comes back
        setKey('');
        queue.length = 0;
        window.dispatchEvent(new Event('stremio-plus-key-invalid'));
    }
    if (!response.ok) {
        console.warn('[Stremio Plus] TMDB request failed:', response.status, path);
        throw new Error(`TMDB ${response.status}`);
    }
    return response.json();
};

let cacheWriteTimer = null;
const scheduleCacheWrite = () => {
    if (cacheWriteTimer !== null) return;
    cacheWriteTimer = setTimeout(() => {
        cacheWriteTimer = null;
        write(CACHE_STORAGE, getCache());
    }, 1000);
};

// imdb id -> Hebrew title (or null if TMDB has none / no match)
const lookupHebrewTitle = async (imdbId) => {
    const store = getCache();
    if (imdbId in store) return store[imdbId];
    const data = await tmdb(`/find/${imdbId}`, { external_source: 'imdb_id' });
    const hit = (data.movie_results && data.movie_results[0]) || (data.tv_results && data.tv_results[0]) || null;
    const title = hit ? (hit.title || hit.name || null) : null;
    store[imdbId] = title;
    scheduleCacheWrite();
    return title;
};

// Search TMDB (works with Hebrew text) and return Stremio-style items keyed by IMDb id.
const searchHebrew = async (type, query, limit = 6) => {
    const kind = type === 'movie' ? 'movie' : 'tv';
    const data = await tmdb(`/search/${kind}`, { query });
    const results = (data.results || []).slice(0, limit);
    const items = await Promise.all(results.map(async (result) => {
        const ids = await tmdb(`/${kind}/${result.id}/external_ids`).catch(() => null);
        if (!ids || !ids.imdb_id) return null;
        const year = (result.release_date || result.first_air_date || '').slice(0, 4);
        return {
            id: ids.imdb_id,
            type,
            name: result.title || result.name,
            poster: result.poster_path ? `https://image.tmdb.org/t/p/w342${result.poster_path}` : null,
            releaseInfo: year
        };
    }));
    return items.filter(Boolean);
};

// Hebrew text typed in search -> the English title Stremio's catalogs understand.
// (TMDB matches Hebrew titles, including the ones that aren't plain translations.)
const resolveEnglishQuery = async (text) => {
    const data = await tmdb('/search/multi', { query: text, language: 'en-US' });
    const hit = (data.results || []).find((result) => result.media_type === 'movie' || result.media_type === 'tv');
    return hit ? (hit.title || hit.name || hit.original_title || hit.original_name || null) : null;
};

// Autocomplete for the search box: Hebrew titles that match what's being typed.
const suggestHebrew = async (text) => {
    const data = await tmdb('/search/multi', { query: text });
    const seen = new Set();
    return (data.results || [])
        .filter((result) => result.media_type === 'movie' || result.media_type === 'tv')
        .map((result) => ({
            title: result.title || result.name || '',
            year: (result.release_date || result.first_air_date || '').slice(0, 4)
        }))
        .filter(({ title }) => title.length > 0 && !seen.has(title) && seen.add(title))
        .slice(0, 8);
};

// React hook: map of imdbId -> Hebrew title for the given items (fills in as lookups finish).
const useHebrewTitles = (items, enabled) => {
    const [titles, setTitles] = React.useState({});
    React.useEffect(() => {
        if (!enabled || !getKey() || !items) return undefined;
        let cancelled = false;
        const store = getCache();
        const known = {};
        const missing = [];
        items.forEach((item) => {
            if (typeof item.id !== 'string' || !item.id.startsWith('tt')) return;
            if (item.id in store) {
                if (store[item.id]) known[item.id] = store[item.id];
            } else {
                missing.push(item.id);
            }
        });
        setTitles((current) => {
            const fresh = Object.keys(known).filter((id) => current[id] !== known[id]);
            return fresh.length === 0 ? current : { ...current, ...known };
        });
        const queue = missing.slice(0, 120);
        const worker = async () => {
            while (queue.length > 0 && !cancelled) {
                const id = queue.shift();
                try {
                    const title = await lookupHebrewTitle(id);
                    if (title && !cancelled) setTitles((current) => ({ ...current, [id]: title }));
                } catch (e) {
                    return; // bad key / network: stop quietly
                }
            }
        };
        Promise.all([worker(), worker(), worker(), worker()]);
        return () => { cancelled = true; };
    }, [items, enabled]);
    return titles;
};

// ---- Single-title hook used by posters everywhere (MetaItem, title page) ----
// Each poster subscribes only to its own id, so a finished lookup re-renders just that poster.
const listeners = new Map();
let enabled = false;
let active = 0;
const pending = new Set();
const notify = (id) => {
    const set = listeners.get(id);
    if (set) set.forEach((listener) => listener());
};
const notifyAll = () => listeners.forEach((set) => set.forEach((listener) => listener()));

const setEnabled = (value) => {
    if (enabled !== value) {
        enabled = value;
        notifyAll();
    }
};

const pump = () => {
    while (active < 4 && queue.length > 0) {
        const id = queue.shift();
        active += 1;
        lookupHebrewTitle(id)
            .then(() => notify(id))
            .catch(() => {})
            .finally(() => {
                active -= 1;
                pending.delete(id);
                pump();
            });
    }
};

const request = (id) => {
    if (!enabled || getKey().length === 0 || id in getCache() || pending.has(id)) return;
    pending.add(id);
    queue.push(id);
    pump();
};

const useHebrewTitle = (imdbId, name) => {
    const [, force] = React.useReducer((count) => count + 1, 0);
    React.useEffect(() => {
        if (typeof imdbId !== 'string') return undefined;
        if (!listeners.has(imdbId)) listeners.set(imdbId, new Set());
        listeners.get(imdbId).add(force);
        return () => {
            const set = listeners.get(imdbId);
            if (set) {
                set.delete(force);
                if (set.size === 0) listeners.delete(imdbId);
            }
        };
    }, [imdbId]);
    React.useEffect(() => {
        if (typeof imdbId === 'string' && imdbId.startsWith('tt')) request(imdbId);
    }, [imdbId, enabled]);
    const title = enabled && typeof imdbId === 'string' ? getCache()[imdbId] : null;
    return title || name;
};

module.exports = {
    setEnabled,
    useHebrewTitle, isHebrew, hasHebrewChars, getKey, setKey, searchHebrew, suggestHebrew, resolveEnglishQuery, useHebrewTitles };
