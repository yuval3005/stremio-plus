// Client-side filters for Discover. The addon only lets you pick the extras it
// declares (often just "genre", sometimes nothing), so we also filter the items
// that were already loaded by genre, year and rating.

const getGenres = (metaItem) => (metaItem.links || [])
    .filter(({ category }) => category === 'Genres')
    .map(({ name }) => name);

const getYear = (metaItem) => {
    if (metaItem.released instanceof Date && !isNaN(metaItem.released.getTime())) {
        return metaItem.released.getFullYear();
    }
    const match = /(\d{4})/.exec(metaItem.releaseInfo || '');
    return match ? parseInt(match[1], 10) : null;
};

const getRating = (metaItem) => {
    const link = (metaItem.links || []).find(({ category }) => category === 'imdb');
    const value = link ? parseFloat(link.name) : NaN;
    return isNaN(value) ? null : value;
};

const ALL_GENRES = ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Music', 'Musical', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western'];

// genreMode: 'all' = must have every selected genre (Action + Comedy), 'any' = at least one.
const DEFAULT_CLIENT_FILTERS = { genres: [], genreMode: 'all', yearFrom: '', yearTo: '', minRating: 0, hideWatched: false };

const isActive = (filters) => filters.genres.length > 0 || filters.yearFrom !== '' || filters.yearTo !== '' || filters.minRating > 0 || filters.hideWatched;

// Items with unknown year/rating are kept unless that exact filter is on, so a
// missing field never silently hides things when the filter is off.
const applyClientFilters = (items, filters) => {
    const yearFrom = filters.yearFrom === '' ? null : parseInt(filters.yearFrom, 10);
    const yearTo = filters.yearTo === '' ? null : parseInt(filters.yearTo, 10);
    const result = items
        .map((metaItem, index) => ({ metaItem, index }))
        .filter(({ metaItem }) => {
            if (filters.hideWatched && metaItem.watched) return false;
            if (filters.genres.length > 0) {
                const own = getGenres(metaItem);
                const matches = filters.genreMode === 'any' ?
                    filters.genres.some((genre) => own.includes(genre))
                    :
                    filters.genres.every((genre) => own.includes(genre));
                if (!matches) return false;
            }
            if (yearFrom !== null || yearTo !== null) {
                const year = getYear(metaItem);
                if (year === null) return false;
                if (yearFrom !== null && year < yearFrom) return false;
                if (yearTo !== null && year > yearTo) return false;
            }
            if (filters.minRating > 0) {
                const rating = getRating(metaItem);
                if (rating === null || rating < filters.minRating) return false;
            }
            return true;
        });
    return result;
};

const collectGenres = (items) => Array.from(new Set([...ALL_GENRES, ...items.flatMap(getGenres)])).sort();

module.exports = { ALL_GENRES, DEFAULT_CLIENT_FILTERS, isActive, applyClientFilters, collectGenres };
