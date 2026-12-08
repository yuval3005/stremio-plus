const React = require('react');
const classnames = require('classnames');
const { MainNavBars } = require('stremio/components');
const hebrewTitles = require('stremio/common/hebrewTitles');
const { ALL_GENRES } = require('../Discover/clientFilters');
const { search, suggest, organize } = require('./suggest');
const styles = require('./Suggestions.less');

const MAX_PICKS = 5;
const SEEN_KEY = 'stremio-plus-seen';
const loadSeen = () => {
    try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch (e) { return []; }
};
const saveSeen = (ids) => {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(ids)); } catch (e) { /* storage unavailable */ }
};

// Shows the Hebrew title when enabled and known (falls back to the original name).
const Name = ({ item }) => <React.Fragment>{hebrewTitles.useHebrewTitle(item.id, item.name)}</React.Fragment>;
const hrefOf = (item) => `#/detail/${item.type}/${item.id}`;
const typeLabel = (type) => type === 'movie' ? 'Movie' : 'Series';

const Reasons = ({ reasons, rating }) => (
    <div className={styles['reasons']}>
        {reasons.genres.length > 0 ? <span className={styles['reason']}>{reasons.genres.join(' · ')}</span> : null}
        {reasons.directors.map((name) => <span key={name} className={styles['reason']}>Director: {name}</span>)}
        {reasons.cast.map((name) => <span key={name} className={styles['reason']}>Cast: {name}</span>)}
        {rating ? <span className={styles['reason-rating']}>IMDb {rating.toFixed(1)}</span> : null}
    </div>
);

const TopCard = ({ entry, rank, onSeen }) => {
    const { item, year, description, reasons, rating } = entry;
    return (
        <div className={styles['top-card']}>
            <a className={styles['top-poster']} href={hrefOf(item)} style={{ backgroundImage: `url(${item.poster})` }}>
                <span className={styles['rank']}>{rank === 1 ? 'Top pick' : `#${rank}`}</span>
            </a>
            <div className={styles['top-info']}>
                <a className={styles['top-title']} href={hrefOf(item)}><Name item={item} /></a>
                <div className={styles['meta']}>{typeLabel(item.type)}{year ? ` · ${year}` : ''}</div>
                <Reasons reasons={reasons} rating={rating} />
                {description ? <p className={styles['description']}>{description}</p> : null}
                <div className={styles['actions']}>
                    <a className={styles['open']} href={hrefOf(item)}>Open</a>
                    <button className={styles['seen']} onClick={() => onSeen(item.id)}>Seen it</button>
                </div>
            </div>
        </div>
    );
};

const SmallCard = ({ entry, label, onSeen }) => {
    const { item, year, reasons, rating } = entry;
    return (
        <div className={styles['small-card']}>
            <a className={styles['small-poster']} href={hrefOf(item)} style={{ backgroundImage: `url(${item.poster})` }} />
            <div className={styles['small-info']}>
                {label ? <span className={styles['label']}>{label}</span> : null}
                <a className={styles['small-title']} href={hrefOf(item)}><Name item={item} /></a>
                <div className={styles['meta']}>{typeLabel(item.type)}{year ? ` · ${year}` : ''}{rating ? ` · IMDb ${rating.toFixed(1)}` : ''}</div>
                <div className={styles['reasons']}>
                    {reasons.genres.slice(0, 2).map((genre) => <span key={genre} className={styles['reason']}>{genre}</span>)}
                </div>
                <button className={styles['seen']} onClick={() => onSeen(item.id)}>Seen it</button>
            </div>
        </div>
    );
};

const FoundItem = ({ item, onAdd }) => (
    <button className={styles['found-item']} onClick={() => onAdd(item)}>
        <span className={styles['found-poster']} style={{ backgroundImage: `url(${item.poster})` }} />
        <span><Name item={item} />{item.releaseInfo ? ` (${item.releaseInfo})` : ''}</span>
    </button>
);

const PickChip = ({ item, onRemove }) => (
    <button className={styles['pick']} onClick={() => onRemove(item.id)} title={'Remove'}>
        <Name item={item} /> ×
    </button>
);

const Suggestions = () => {
    const [want, setWant] = React.useState('both'); // what to recommend: movie | series | both
    const [query, setQuery] = React.useState('');
    const [found, setFound] = React.useState({ movie: [], series: [] });
    const [picks, setPicks] = React.useState([]);
    const [genres, setGenres] = React.useState([]);
    const [ranked, setRanked] = React.useState(null);
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState(null);
    const [showMore, setShowMore] = React.useState(false);
    const [seen, setSeen] = React.useState(loadSeen);

    const markSeen = (id) => {
        const next = Array.from(new Set([...seen, id]));
        setSeen(next);
        saveSeen(next);
    };
    const clearSeen = () => {
        setSeen([]);
        saveSeen([]);
    };

    // Search movies AND series at once (Hebrew titles too, when a TMDB key is saved)
    React.useEffect(() => {
        const text = query.trim();
        if (text.length < 2) {
            setFound({ movie: [], series: [] });
            return undefined;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            const useHebrew = hebrewTitles.hasHebrewChars(text) && hebrewTitles.getKey();
            const run = (type) => (useHebrew ? hebrewTitles.searchHebrew(type, text) : search(type, text)).catch(() => []);
            Promise.all([run('movie'), run('series')]).then(([movie, series]) => {
                if (!cancelled) setFound({ movie, series });
            });
        }, 350);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [query]);

    // New suggestions whenever picks / genres / wanted type change
    React.useEffect(() => {
        if (picks.length === 0 && genres.length === 0) {
            setRanked(null);
            return undefined;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        setShowMore(false);
        const targets = want === 'both' ? ['movie', 'series'] : [want];
        suggest(targets, picks, genres)
            .then((list) => { if (!cancelled) { setRanked(list); setLoading(false); } })
            .catch((e) => { if (!cancelled) { setError(e.message); setLoading(false); } });
        return () => { cancelled = true; };
    }, [picks, genres, want]);

    const addPick = (item) => {
        if (picks.length >= MAX_PICKS || picks.some((pick) => pick.id === item.id)) return;
        setPicks([...picks, item]);
        setQuery('');
        setFound({ movie: [], series: [] });
    };
    const removePick = (id) => setPicks(picks.filter((pick) => pick.id !== id));
    const toggleGenre = (genre) => setGenres(genres.includes(genre) ? genres.filter((g) => g !== genre) : [...genres, genre]);

    const visible = React.useMemo(() => (ranked || []).filter(({ item }) => !seen.includes(item.id)), [ranked, seen]);
    const sections = React.useMemo(() => organize(visible), [visible]);
    const surprise = () => {
        if (visible.length === 0) return;
        const entry = visible[Math.floor(Math.random() * visible.length)];
        window.location.hash = hrefOf(entry.item).slice(1);
    };

    const foundGroups = [['Movies', found.movie], ['Series', found.series]].filter(([, list]) => list.length > 0);

    return (
        <MainNavBars className={styles['suggestions-container']} route={'suggestions'}>
            <div className={styles['content']}>
                <h1 className={styles['title']}>Suggestions</h1>
                <p className={styles['subtitle']}>Tell us up to {MAX_PICKS} movies or series you love. We pick the best matches for you, no endless lists.</p>

                <div className={styles['row']}>
                    <span className={styles['row-label']}>Find me</span>
                    {[['both', 'Both'], ['movie', 'Movies'], ['series', 'Series']].map(([value, label]) => (
                        <button key={value} className={want === value ? styles['pill-on'] : styles['pill']} onClick={() => setWant(value)}>{label}</button>
                    ))}
                    <input
                        className={styles['search']}
                        placeholder={'Search a movie or series you like...'}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>

                {foundGroups.length > 0 ?
                    <div className={styles['found']}>
                        {foundGroups.map(([heading, list]) => (
                            <React.Fragment key={heading}>
                                <div className={styles['found-heading']}>{heading}</div>
                                {list.map((item) => <FoundItem key={`${item.type}:${item.id}`} item={item} onAdd={addPick} />)}
                            </React.Fragment>
                        ))}
                    </div>
                    :
                    null}

                {picks.length > 0 ?
                    <div className={styles['row']}>
                        <span className={styles['row-label']}>Your picks</span>
                        {picks.map((pick) => <PickChip key={pick.id} item={pick} onRemove={removePick} />)}
                    </div>
                    :
                    null}

                <div className={styles['row']}>
                    <span className={styles['row-label']}>Mood</span>
                    {ALL_GENRES.map((genre) => (
                        <button key={genre} className={genres.includes(genre) ? styles['pill-on'] : styles['pill']} onClick={() => toggleGenre(genre)}>{genre}</button>
                    ))}
                </div>

                {loading ? <div className={styles['message']}>Finding your best matches...</div> : null}
                {error ? <div className={styles['message']}>Could not load suggestions: {error}</div> : null}
                {ranked !== null && !loading && visible.length === 0 ? <div className={styles['message']}>Nothing found. Try other titles or moods.</div> : null}

                {ranked !== null && !loading && visible.length > 0 ?
                    <React.Fragment>
                        <div className={styles['section-head']}>
                            <h2>Your top picks</h2>
                            <button className={styles['pill']} onClick={surprise}>Surprise me</button>
                        </div>
                        <div className={styles['top-grid']}>
                            {sections.top.map((entry, index) => <TopCard key={entry.item.id} entry={entry} rank={index + 1} onSeen={markSeen} />)}
                        </div>

                        {sections.alternates.length > 0 ?
                            <React.Fragment>
                                <div className={styles['section-head']}><h2>Different angles</h2></div>
                                <div className={styles['small-grid']}>
                                    {sections.alternates.map(({ label, entry }) => <SmallCard key={entry.item.id} entry={entry} label={label} onSeen={markSeen} />)}
                                </div>
                            </React.Fragment>
                            :
                            null}

                        {sections.more.length > 0 ?
                            <div className={styles['more']}>
                                <button className={classnames(styles['pill'])} onClick={() => setShowMore(!showMore)}>
                                    {showMore ? 'Hide extra suggestions' : `Show ${sections.more.length} more`}
                                </button>
                                {showMore ?
                                    <div className={styles['small-grid']}>
                                        {sections.more.map((entry) => <SmallCard key={entry.item.id} entry={entry} onSeen={markSeen} />)}
                                    </div>
                                    :
                                    null}
                            </div>
                            :
                            null}
                    </React.Fragment>
                    :
                    null}

                {seen.length > 0 ? <div className={styles['seen-note']}>{seen.length} hidden as seen. <button className={styles['link']} onClick={clearSeen}>Show them again</button></div> : null}
            </div>
        </MainNavBars>
    );
};

module.exports = Suggestions;
