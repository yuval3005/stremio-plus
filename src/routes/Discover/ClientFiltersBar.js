const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const Popup = require('stremio/components/Popup');
const { MultiselectMenu } = require('stremio/components');
const { default: Label } = require('stremio/components/MultiselectMenu/Label');
const styles = require('./ClientFiltersBar.less');

const RATINGS = [0, 5, 6, 7, 7.5, 8, 8.5];
const FIRST_YEAR = 1950;

// Genre picker: same pill/Popup look as Stremio's own dropdowns, but you can tick several genres.
const GenrePicker = ({ className, filters, genres, onChange }) => {
    const [open, setOpen] = React.useState(false);
    const close = React.useCallback(() => setOpen(false), []);
    const toggle = React.useCallback(() => setOpen((value) => !value), []);
    const toggleGenre = (genre) => onChange({
        ...filters,
        genres: filters.genres.includes(genre) ? filters.genres.filter((g) => g !== genre) : [...filters.genres, genre]
    });
    const text = filters.genres.length === 0 ? 'Genre' : `Genre (${filters.genres.length})`;
    const renderLabel = React.useCallback(({ ref, className: popupClassName }) => (
        <div ref={ref} className={classnames(styles['pill'], { [styles['active']]: open || filters.genres.length > 0 }, className, popupClassName)}>
            <Label text={text} open={open} onClick={toggle} />
        </div>
    ), [className, open, text, toggle, filters.genres.length]);
    const renderMenu = React.useCallback(() => (
        <div className={styles['genre-menu']}>
            <div className={styles['mode']}>
                <button className={classnames({ [styles['on']]: filters.genreMode === 'all' })} onClick={() => onChange({ ...filters, genreMode: 'all' })}>Has all</button>
                <button className={classnames({ [styles['on']]: filters.genreMode === 'any' })} onClick={() => onChange({ ...filters, genreMode: 'any' })}>Has any</button>
            </div>
            <div className={styles['chips']}>
                {genres.map((genre) => (
                    <button
                        key={genre}
                        className={classnames(styles['chip'], { [styles['selected']]: filters.genres.includes(genre) })}
                        onClick={() => toggleGenre(genre)}
                    >
                        {genre}
                    </button>
                ))}
            </div>
        </div>
    ), [filters, genres, onChange]);
    return (
        <Popup
            open={open}
            portal={true}
            menuClassName={styles['genre-popup']}
            onCloseRequest={close}
            renderLabel={renderLabel}
            renderMenu={renderMenu}
        />
    );
};

GenrePicker.propTypes = {
    className: PropTypes.string,
    filters: PropTypes.object.isRequired,
    genres: PropTypes.array.isRequired,
    onChange: PropTypes.func.isRequired
};

// Year/rating use Stremio's own MultiselectMenu so they look identical to Type / Catalog.
const ClientFiltersBar = ({ filters, genres, onChange }) => {
    const className = styles['row-item'];
    const yearOptions = React.useMemo(() => {
        const list = [];
        for (let year = new Date().getFullYear() + 1; year >= FIRST_YEAR; year--) list.push({ label: String(year), value: String(year) });
        return list;
    }, []);
    const yearFromOptions = React.useMemo(() => [{ label: 'Any year', value: '' }, ...yearOptions], [yearOptions]);
    const yearToOptions = yearFromOptions;
    const ratingOptions = React.useMemo(() => RATINGS.map((value) => ({ label: value === 0 ? 'Any rating' : `${value}+`, value })), []);
    return (
        <React.Fragment>
            <GenrePicker className={className} filters={filters} genres={genres} onChange={onChange} />
            <MultiselectMenu
                className={className}
                title={filters.yearFrom === '' ? 'Year from' : `From ${filters.yearFrom}`}
                options={yearFromOptions}
                value={filters.yearFrom}
                portal={true}
                onSelect={(value) => onChange({ ...filters, yearFrom: value })}
            />
            <MultiselectMenu
                className={className}
                title={filters.yearTo === '' ? 'Year to' : `To ${filters.yearTo}`}
                options={yearToOptions}
                value={filters.yearTo}
                portal={true}
                onSelect={(value) => onChange({ ...filters, yearTo: value })}
            />
            <MultiselectMenu
                className={className}
                title={filters.minRating === 0 ? 'Rating' : `Rating ${filters.minRating}+`}
                options={ratingOptions}
                value={filters.minRating}
                portal={true}
                onSelect={(value) => onChange({ ...filters, minRating: Number(value) })}
            />
            <button
                className={classnames(styles['toggle'], { [styles['toggle-on']]: filters.hideWatched })}
                onClick={() => onChange({ ...filters, hideWatched: !filters.hideWatched })}
                title={'Hide titles you already marked as watched'}
            >
                Not watched yet
            </button>
        </React.Fragment>
    );
};

ClientFiltersBar.propTypes = {
    className: PropTypes.string,
    filters: PropTypes.object.isRequired,
    genres: PropTypes.array.isRequired,
    onChange: PropTypes.func.isRequired
};

// Green pills under the dropdowns showing what is currently applied.
const ActiveFilters = ({ filters, shown, total, onChange, onClear }) => {
    const pills = [
        ...filters.genres.map((genre) => ({ key: `g:${genre}`, label: genre, remove: () => onChange({ ...filters, genres: filters.genres.filter((g) => g !== genre) }) })),
        ...(filters.yearFrom !== '' ? [{ key: 'yf', label: `From ${filters.yearFrom}`, remove: () => onChange({ ...filters, yearFrom: '' }) }] : []),
        ...(filters.yearTo !== '' ? [{ key: 'yt', label: `To ${filters.yearTo}`, remove: () => onChange({ ...filters, yearTo: '' }) }] : []),
        ...(filters.hideWatched ? [{ key: 'hw', label: 'Not watched yet', remove: () => onChange({ ...filters, hideWatched: false }) }] : []),
        ...(filters.minRating > 0 ? [{ key: 'r', label: `Rating ${filters.minRating}+`, remove: () => onChange({ ...filters, minRating: 0 }) }] : [])
    ];
    if (pills.length === 0) return null;
    return (
        <div className={styles['active-filters']}>
            {pills.map(({ key, label, remove }) => (
                <button key={key} className={styles['active-pill']} onClick={remove} title={'Remove filter'}>
                    {label} <span aria-hidden={'true'}>×</span>
                </button>
            ))}
            <span className={styles['count']}>{shown} of {total} loaded</span>
            <button className={styles['clear']} onClick={onClear}>Clear all</button>
        </div>
    );
};

ActiveFilters.propTypes = {
    filters: PropTypes.object.isRequired,
    shown: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
    onChange: PropTypes.func.isRequired,
    onClear: PropTypes.func.isRequired
};

module.exports = ClientFiltersBar;
module.exports.ActiveFilters = ActiveFilters;
