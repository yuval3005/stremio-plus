// Recommendation logic for the Suggestions tab. Uses Cinemeta (Stremio's public catalog addon):
// genre overlap + rating first, then a re-rank by shared directors / cast for the best candidates.

const BASE = 'https://v3-cinemeta.strem.io';

const getJson = async (path) => {
    const response = await fetch(`${BASE}${path}`);
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    return response.json();
};

const search = async (type, query) => {
    const data = await getJson(`/catalog/${type}/top/search=${encodeURIComponent(query)}.json`);
    return (data.metas || []).slice(0, 6).map((item) => ({ ...item, type }));
};

const getMeta = async (type, id) => {
    const data = await getJson(`/meta/${type}/${id}.json`);
    return data.meta || null;
};

const genresOf = (item) => item.genres || item.genre || [];
const asArray = (value) => Array.isArray(value) ? value : value ? [value] : [];
const yearOf = (item) => {
    const match = /(\d{4})/.exec(item.releaseInfo || item.year || '');
    return match ? parseInt(match[1], 10) : null;
};

// targets: ['movie'] | ['series'] | ['movie', 'series']
const suggest = async (targets, picks, extraGenres) => {
    const pickMetas = (await Promise.all(picks.map((pick) => getMeta(pick.type, pick.id).catch(() => null)))).filter(Boolean);
    if (pickMetas.length === 0 && extraGenres.length === 0) return [];

    // Genre weights: how often each genre shows up among the picks (+ explicitly chosen genres count extra).
    const weights = {};
    pickMetas.forEach((meta) => genresOf(meta).forEach((genre) => { weights[genre] = (weights[genre] || 0) + 1; }));
    extraGenres.forEach((genre) => { weights[genre] = (weights[genre] || 0) + 2; });
    const topGenres = Object.entries(weights).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([genre]) => genre);

    // Candidate pool: a few pages of the top catalog for each strong genre, for each wanted type.
    const jobs = [];
    targets.forEach((type) => topGenres.forEach((genre) => [0, 100, 200].forEach((skip) => jobs.push({ type, genre, skip }))));
    const pages = await Promise.all(jobs.map(({ type, genre, skip }) =>
        getJson(`/catalog/${type}/top/genre=${encodeURIComponent(genre)}${skip ? `&skip=${skip}` : ''}.json`)
            .then((data) => (data.metas || []).map((item, index) => ({ ...item, type, poolIndex: skip + index })))
            .catch(() => [])
    ));
    const pickIds = new Set(picks.map((pick) => pick.id));
    const pool = new Map();
    pages.flat().forEach((item) => {
        if (pickIds.has(item.id)) return;
        const existing = pool.get(item.id);
        if (!existing || item.poolIndex < existing.poolIndex) pool.set(item.id, item);
    });

    const scored = Array.from(pool.values()).map((item) => {
        const overlap = genresOf(item).reduce((sum, genre) => sum + (weights[genre] || 0), 0);
        const rating = parseFloat(item.imdbRating) || 0;
        return { item, score: overlap * 3 + rating * 0.8 };
    }).sort((a, b) => b.score - a.score).slice(0, 36);

    // Re-rank the best ones with directors and cast, which the catalog doesn't include.
    const pickDirectors = new Set(pickMetas.flatMap((meta) => asArray(meta.director)));
    const pickCast = new Set(pickMetas.flatMap((meta) => asArray(meta.cast)));
    const detailed = await Promise.all(scored.map(async ({ item, score }) => {
        const meta = await getMeta(item.type, item.id).catch(() => null);
        const sharedGenres = genresOf(item).filter((genre) => weights[genre]).sort((a, b) => weights[b] - weights[a]);
        const directors = meta ? asArray(meta.director).filter((name) => pickDirectors.has(name)) : [];
        const cast = meta ? asArray(meta.cast).filter((name) => pickCast.has(name)) : [];
        return {
            item,
            score: score + directors.length * 5 + cast.length * 1.5,
            rating: parseFloat(item.imdbRating) || null,
            year: yearOf(item),
            description: meta && meta.description ? meta.description : '',
            reasons: { genres: sharedGenres.slice(0, 3), directors, cast: cast.slice(0, 2) }
        };
    }));
    return detailed.sort((a, b) => b.score - a.score);
};

// Splits ranked results into: 3 top picks, 3 "different angle" alternates, and the rest.
const organize = (ranked) => {
    const top = ranked.slice(0, 3);
    let rest = ranked.slice(3);
    const alternates = [];
    const take = (label, predicate, compare) => {
        const candidates = rest.filter(predicate);
        if (candidates.length === 0) return;
        const best = compare ? candidates.sort(compare)[0] : candidates[0];
        alternates.push({ label, entry: best });
        rest = rest.filter((entry) => entry !== best);
    };
    take('Hidden gem', (e) => (e.rating || 0) >= 7 && e.item.poolIndex >= 60, (a, b) => b.rating - a.rating);
    take('Newer pick', (e) => (e.rating || 0) >= 6.5 && e.year !== null, (a, b) => b.year - a.year);
    take('Classic', (e) => (e.rating || 0) >= 7 && e.year !== null, (a, b) => a.year - b.year);
    while (alternates.length < 3 && rest.length > 0) {
        alternates.push({ label: 'Also good', entry: rest.shift() });
    }
    return { top, alternates, more: rest.slice(0, 18) };
};

module.exports = { search, suggest, organize };
