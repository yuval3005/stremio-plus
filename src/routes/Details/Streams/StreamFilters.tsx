import React, { useCallback, useMemo } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import MultiselectMenu from 'stremio/components/MultiselectMenu';
import { RESOLUTION_ORDER } from './streamInfo';
import type { Resolution, StreamFilters as Filters } from './streamInfo';
import styles from './StreamFilters.less';

type Props = {
    filters: Filters,
    hiddenCount: number,
    onChange: (filters: Filters) => void,
    onReset: () => void,
};

const SEEDER_VALUES = [0, 2, 5, 10, 25, 50];
const RESOLUTION_LABELS: Record<Resolution, string> = { '4k': '4K', '1080p': '1080p', '720p': '720p', 'sd': 'SD' };
const SORT_OPTIONS: { value: Filters['sort'], label: string }[] = [
    { value: 'default', label: 'Addon order' },
    { value: 'seeders', label: 'Most seeders' },
    { value: 'quality', label: 'Best quality' },
    { value: 'size', label: 'Largest size' },
];

const StreamFilters = ({ filters, hiddenCount, onChange, onReset }: Props) => {
    // Same dropdown component as the rest of the app, so it matches Stremio's pills and glow.
    const seederOptions = useMemo(() => SEEDER_VALUES.map((value) => ({
        label: value === 0 ? 'Any seeders' : `${value}+ seeders`,
        value,
    })), []);

    const onSeeders = useCallback((value: number) => {
        onChange({ ...filters, minSeeders: Number(value) });
    }, [filters, onChange]);

    const onSort = useCallback((value: Filters['sort']) => {
        onChange({ ...filters, sort: value });
    }, [filters, onChange]);

    const onToggleServiceRips = useCallback(() => {
        onChange({ ...filters, hideServiceRips: !filters.hideServiceRips });
    }, [filters, onChange]);

    const onToggleResolution = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        const value = event.currentTarget.dataset.resolution as Resolution;
        const resolutions = filters.resolutions.includes(value) ?
            filters.resolutions.filter((resolution) => resolution !== value)
            :
            [...filters.resolutions, value];
        onChange({ ...filters, resolutions });
    }, [filters, onChange]);

    const sortLabel = SORT_OPTIONS.find(({ value }) => value === filters.sort)?.label ?? 'Sort';

    return (
        <div className={styles['stream-filters']}>
            <div className={styles['row']}>
                <MultiselectMenu
                    className={styles['dropdown']}
                    title={filters.minSeeders === 0 ? 'Any seeders' : `${filters.minSeeders}+ seeders`}
                    options={seederOptions}
                    value={filters.minSeeders}
                    portal={true}
                    onSelect={onSeeders}
                />
                <MultiselectMenu
                    className={styles['dropdown']}
                    title={`Sort: ${sortLabel}`}
                    options={SORT_OPTIONS}
                    value={filters.sort}
                    portal={true}
                    onSelect={onSort}
                />
                <Button
                    className={classNames(styles['chip'], { [styles['active']]: filters.hideServiceRips })}
                    onClick={onToggleServiceRips}
                    title={'Hides Apple TV+, Netflix, Amazon and similar streaming-service rips'}
                >
                    Hide Apple TV / Netflix / Amazon rips
                </Button>
            </div>
            <div className={styles['row']}>
                {RESOLUTION_ORDER.map((resolution) => (
                    <Button
                        key={resolution}
                        className={classNames(styles['chip'], { [styles['active']]: filters.resolutions.includes(resolution) })}
                        data-resolution={resolution}
                        onClick={onToggleResolution}
                    >
                        {RESOLUTION_LABELS[resolution]}
                    </Button>
                ))}
                {
                    hiddenCount > 0 ?
                        <div className={styles['hidden-note']}>
                            {hiddenCount} hidden by filters
                            <Button className={styles['reset']} onClick={onReset}>Show all</Button>
                        </div>
                        :
                        null
                }
            </div>
        </div>
    );
};

export default StreamFilters;
