import { useCallback, useMemo, useState } from 'react';
import { DEFAULT_FILTERS, bestPickScore, compareBy, getStreamInfo, passesFilters } from './streamInfo';
import type { StreamFilters } from './streamInfo';
import type { StreamGroup } from './useStreamsByAddon';

const STORAGE_KEY = 'stream-filters';

const load = (): StreamFilters => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? { ...DEFAULT_FILTERS, ...JSON.parse(raw) } : DEFAULT_FILTERS;
    } catch {
        return DEFAULT_FILTERS;
    }
};

const save = (filters: StreamFilters) => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
    } catch {
        // storage can be unavailable; filters just won't persist
    }
};

const useStreamFilters = (groups: StreamGroup[]) => {
    const [filters, setFiltersState] = useState<StreamFilters>(load);

    const setFilters = useCallback((next: StreamFilters) => {
        setFiltersState(next);
        save(next);
    }, []);

    // "Show all" turns filtering off for this visit only (not saved), keeping the sort.
    const resetFilters = useCallback(() => {
        setFiltersState((current) => ({ minSeeders: 0, hideServiceRips: false, resolutions: [], sort: current.sort }));
    }, []);

    return useMemo(() => {
        let hiddenCount = 0;
        let total = 0;
        let hasTorrents = false;
        let bestStream: StreamGroup['streams'][number] | null = null;
        let bestScore = -Infinity;
        const sorter = compareBy(filters.sort);
        const filtered = groups
            .map((group) => {
                const items = group.streams.map((stream) => ({ stream, info: getStreamInfo(stream) }));
                hasTorrents = hasTorrents || items.some(({ info }) => info.isTorrent);
                const kept = items.filter(({ info }) => passesFilters(info, filters));
                hiddenCount += items.length - kept.length;
                if (filters.sort !== 'default') {
                    kept.sort((a, b) => sorter(a.info, b.info));
                }
                total += kept.length;
                kept.forEach(({ stream, info }) => {
                    const score = bestPickScore(info);
                    if (score !== null && score > bestScore) {
                        bestScore = score;
                        bestStream = stream;
                    }
                });
                return { ...group, streams: kept.map(({ stream }) => stream) };
            })
            .filter(({ streams }) => streams.length > 0);

        return { filters, setFilters, resetFilters, groups: filtered, total, hiddenCount, hasTorrents, bestStream };
    }, [groups, filters, setFilters, resetFilters]);
};

export default useStreamFilters;
