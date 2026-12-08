// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const classnames = require('classnames');
const useTranslate = require('stremio/common/useTranslate');
const { default: useVisibleCatalogs } = require('stremio/common/useVisibleCatalogs');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { withCoreSuspender, useProfile } = require('stremio/common');
const { Image, MainNavBars, MetaItem, MetaRow } = require('stremio/components');
const useSearch = require('./useSearch');
const hebrewTitles = require('stremio/common/hebrewTitles');
const styles = require('./styles');
const { useSearchParams } = require('react-router-dom');

const Search = () => {
    const [queryParams] = useSearchParams();
    const t = useTranslate();
    const [search, loadSearchRows] = useSearch(queryParams);
    const rawQuery = queryParams.get('search') ?? queryParams.get('query');
    // Hebrew searches also get TMDB's own full list of matches (movies + series), shown first.
    const [tmdbResults, setTmdbResults] = React.useState(null);
    React.useEffect(() => {
        if (typeof rawQuery !== 'string' || !hebrewTitles.hasHebrewChars(rawQuery) || hebrewTitles.getKey().length === 0) {
            setTmdbResults(null);
            return undefined;
        }
        let cancelled = false;
        Promise.all([
            hebrewTitles.searchHebrew('movie', rawQuery, 14).catch(() => []),
            hebrewTitles.searchHebrew('series', rawQuery, 14).catch(() => [])
        ]).then(([movie, series]) => { if (!cancelled) setTmdbResults({ movie, series }); });
        return () => { cancelled = true; };
    }, [rawQuery]);
    // Row titles: "Movie · Cinemeta" instead of "Popular - Movie" (search covers everything, not just popular)
    const rowTitle = (catalog) => catalog.addon && catalog.type ? `${t.stringWithPrefix(catalog.type, 'TYPE_')} · ${catalog.addon.manifest.name}` : undefined;
    const query = React.useMemo(() => {
        return search.selected !== null ?
            search.selected.extra.reduceRight((query, [name, value]) => {
                if (name === 'search') {
                    return value;
                }

                return query;
            }, null)
            :
            null;
    }, [search.selected]);
    const { catalogRows, scrollContainerRef, onScroll } = useVisibleCatalogs({
        catalogs: search.catalogs,
        loadRange: loadSearchRows,
    });
    // Hebrew titles for the result posters (when the interface is Hebrew and a TMDB key is saved)
    const profile = useProfile();
    const hebrewUi = hebrewTitles.isHebrew(profile.settings.interfaceLanguage);
    const readyItems = React.useMemo(() => catalogRows.flatMap(({ catalog }) => catalog.content?.type === 'Ready' ? catalog.content.content : []), [catalogRows]);
    const heTitles = hebrewTitles.useHebrewTitles(readyItems, hebrewUi);
    const withHebrew = (catalog) => Object.keys(heTitles).length === 0 ? catalog : {
        ...catalog,
        content: {
            ...catalog.content,
            content: catalog.content.content.map((item) => heTitles[item.id] ? { ...item, name: heTitles[item.id] } : item)
        }
    };
    return (
        <MainNavBars className={styles['search-container']} route={'search'} query={query}>
            <div ref={scrollContainerRef} className={styles['search-content']} onScroll={onScroll}>
                {
                    tmdbResults !== null ?
                        [['movie', 'Movies'], ['series', 'Series']].filter(([type]) => tmdbResults[type].length > 0).map(([type, heading]) => (
                            <div key={type} className={styles['tmdb-section']}>
                                <div className={styles['tmdb-title']}>{heading} · TMDB</div>
                                <div className={styles['tmdb-grid']}>
                                    {tmdbResults[type].map((item) => (
                                        <div key={item.id} className={styles['tmdb-item']}>
                                            <MetaItem
                                                type={type}
                                                name={item.name}
                                                poster={item.poster}
                                                posterShape={'poster'}
                                                href={`#/detail/${type}/${item.id}`}
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))
                        :
                        null
                }
                {
                    query === null ?
                        <div className={classnames(styles['search-hints-wrapper'])}>
                            <div className={classnames(styles['search-hints-title-container'], 'animation-fade-in')}>
                                <div className={styles['search-hints-title']}>{t.string('SEARCH_ANYTHING')}</div>
                            </div>
                            <div className={classnames(styles['search-hints-container'], 'animation-fade-in')}>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'trailer'} />
                                    <div className={styles['label']}>{t.string('SEARCH_CATEGORIES')}</div>
                                </div>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'actors'} />
                                    <div className={styles['label']}>{t.string('SEARCH_PERSONS')}</div>
                                </div>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'link'} />
                                    <div className={styles['label']}>{t.string('SEARCH_PROTOCOLS')}</div>
                                </div>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'imdb-outline'} />
                                    <div className={styles['label']}>{t.string('SEARCH_TYPES')}</div>
                                </div>
                            </div>
                        </div>
                        :
                        search.catalogs.length === 0 ?
                            <div className={styles['message-container']}>
                                <Image
                                    className={styles['image']}
                                    src={require('/assets/images/empty.png')}
                                    alt={' '}
                                />
                                <div className={styles['message-label']}>{ t.string('STREMIO_TV_SEARCH_NO_ADDONS') }</div>
                            </div>
                            :
                            catalogRows.map(({ catalog, index }) => {
                                switch (catalog.content?.type) {
                                    case 'Ready': {
                                        return (
                                            <MetaRow
                                                key={index}
                                                className={classnames(styles['search-row'], styles[`search-row-${catalog.content.content[0].posterShape}`], 'animation-fade-in')}
                                                title={rowTitle(catalog)}
                                                catalog={withHebrew(catalog)}
                                                itemComponent={MetaItem}
                                            />
                                        );
                                    }
                                    case 'Err': {
                                        if (catalog.content.content !== 'EmptyContent') {
                                            return (
                                                <MetaRow
                                                    key={index}
                                                    className={classnames(styles['search-row'], 'animation-fade-in')}
                                                    catalog={catalog}
                                                    message={catalog.content.content}
                                                />
                                            );
                                        }
                                        return null;
                                    }
                                    default: {
                                        return (
                                            <MetaRow.Placeholder
                                                key={index}
                                                className={classnames(styles['search-row'], styles['search-row-poster'], 'animation-fade-in')}
                                                catalog={catalog}
                                                title={t.catalogTitle(catalog)}
                                            />
                                        );
                                    }
                                }
                            })
                }
            </div>
        </MainNavBars>
    );
};

const SearchFallback = () => {
    const [queryParams] = useSearchParams();
    return <MainNavBars className={styles['search-container']} route={'search'} query={queryParams.get('search') ?? queryParams.get('query')} />;
};

module.exports = withCoreSuspender(Search, SearchFallback);
