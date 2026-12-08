// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useCore } = require('stremio/core');
const { useModelState } = require('stremio/common');
const hebrewTitles = require('stremio/common/hebrewTitles');

const useSearch = (queryParams) => {
    const core = useCore();
    // TODO: refactor this to be in stremio-core-web
    // React.useEffect(() => {
    //     let timerId = setTimeout(emitSearchEvent, 500);
    //     function emitSearchEvent() {
    //         timerId = null;
    //         const state = core.transport.getState('search');
    //         if (state.selected !== null) {
    //             const [, query] = state.selected.extra.find(([name]) => name === 'search');
    //             const responses = state.catalogs.filter((catalog) => catalog.content?.type === 'Ready');
    //             core.transport.analytics({
    //                 event: 'Search',
    //                 args: {
    //                     query,
    //                     responsesCount: responses.length
    //                 }
    //             });
    //         }
    //     }
    //     return () => {
    //         if (timerId !== null) {
    //             clearTimeout(timerId);
    //             emitSearchEvent();
    //         }
    //     };
    // }, [queryParams.get('search')]);
    // Hebrew searches are first turned into the English title via TMDB, then searched as usual.
    const rawQuery = queryParams.get('search') ?? queryParams.get('query');
    const needsResolve = typeof rawQuery === 'string' && hebrewTitles.hasHebrewChars(rawQuery) && hebrewTitles.getKey().length > 0;
    const [resolved, setResolved] = React.useState({ raw: null, value: null });
    React.useEffect(() => {
        if (!needsResolve) return undefined;
        let cancelled = false;
        hebrewTitles.resolveEnglishQuery(rawQuery)
            .then((english) => { if (!cancelled) setResolved({ raw: rawQuery, value: english || rawQuery }); })
            .catch(() => { if (!cancelled) setResolved({ raw: rawQuery, value: rawQuery }); });
        return () => { cancelled = true; };
    }, [needsResolve, rawQuery]);
    const action = React.useMemo(() => {
        const query = needsResolve ? (resolved.raw === rawQuery ? resolved.value : null) : rawQuery;
        if (query?.length > 0) {
            return {
                action: 'Load',
                args: {
                    model: 'CatalogsWithExtra',
                    args: {
                        extra: [
                            ['search', query]
                        ]
                    }
                }
            };
        } else {
            return {
                action: 'Unload'
            };
        }
    }, [needsResolve, rawQuery, resolved]);
    const loadRange = React.useCallback((range) => {
        core.transport.dispatch({
            action: 'CatalogsWithExtra',
            args: {
                action: 'LoadRange',
                args: range
            }
        }, 'search');
    }, []);
    const search = useModelState({ model: 'search', action });
    return [search, loadRange];
};

module.exports = useSearch;
