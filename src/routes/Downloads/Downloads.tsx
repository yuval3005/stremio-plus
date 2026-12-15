// Library > Downloaded: everything saved with the Download button (Windows app).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classnames from 'classnames';
import { useNavigate } from 'react-router';
import Icon from '@stremio/stremio-icons/react';
import { MainNavBars } from 'stremio/components';
import { useCore } from 'stremio/core';
import styles from './Downloads.less';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getBridge } = require('../../common/plusDownloads');

type Entry = { id: string, name: string, path: string, size: number, received: number, state: string, startedAt: number };
type Desktop = {
    list: () => Promise<Entry[]>,
    onUpdate: (callback: (data: Entry[]) => void) => () => void,
    remove: (id: string, deleteFile: boolean) => Promise<void>,
    show: (id: string) => Promise<void>,
    getFolder: () => Promise<string | null>,
    chooseFolder: () => Promise<string | null>,
    localUrl: (id: string) => string,
    canShow?: boolean,
    canChooseFolder?: boolean,
};

const SORTS = [
    { value: 'newest', label: 'Newest' },
    { value: 'oldest', label: 'Oldest' },
    { value: 'name', label: 'A–Z' },
    { value: 'size', label: 'Biggest' },
];

const formatSize = (bytes: number) => (bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(2)} GB` : `${Math.round(bytes / 1048576)} MB`);
const cleanName = (name: string) => name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]+/g, ' ').trim();

const Downloads = () => {
    const core = useCore();
    const navigate = useNavigate();
    const desktop: Desktop | null = useMemo(() => getBridge(), []);
    const [items, setItems] = useState<Entry[]>([]);
    const [folder, setFolder] = useState<string | null>(null);
    const [sort, setSort] = useState('newest');
    const [search, setSearch] = useState('');

    useEffect(() => {
        if (!desktop) return undefined;
        desktop.list().then(setItems).catch(() => {});
        desktop.getFolder().then(setFolder).catch(() => {});
        return desktop.onUpdate(setItems);
    }, [desktop]);

    const visible = useMemo(() => {
        const query = search.trim().toLowerCase();
        const list = items.filter((item) => query.length === 0 || item.name.toLowerCase().includes(query));
        const sorters: Record<string, (a: Entry, b: Entry) => number> = {
            newest: (a, b) => b.startedAt - a.startedAt,
            oldest: (a, b) => a.startedAt - b.startedAt,
            name: (a, b) => a.name.localeCompare(b.name),
            size: (a, b) => b.size - a.size,
        };
        return [...list].sort(sorters[sort]);
    }, [items, search, sort]);

    const play = useCallback(async (item: Entry) => {
        if (!desktop) return;
        try {
            const encoded = await core.transport.encodeStream({ name: cleanName(item.name), description: '', url: desktop.localUrl(item.id) });
            if (typeof encoded === 'string') navigate(`/player/${encodeURIComponent(encoded)}`);
        } catch (e) {
            console.error('Could not open download', e);
        }
    }, [desktop, core, navigate]);

    const changeFolder = useCallback(() => {
        desktop?.chooseFolder().then(setFolder).catch(() => {});
    }, [desktop]);

    return (
        <MainNavBars className={styles['downloads-container']} route={'library'}>
            <div className={styles['downloads-content']}>
                <div className={styles['switch']}>
                    <a className={styles['switch-item']} href={'#/library'}>Library</a>
                    <a className={classnames(styles['switch-item'], styles['active'])} href={'#/downloads'}>Downloaded</a>
                </div>
                {
                    desktop ?
                        <>
                            <div className={styles['toolbar']}>
                                <div className={styles['chips']}>
                                    {SORTS.map(({ value, label }) => (
                                        <button key={value} type={'button'} className={classnames(styles['chip'], { [styles['active']]: sort === value })} onClick={() => setSort(value)}>{label}</button>
                                    ))}
                                </div>
                                <input className={styles['search']} placeholder={'Search downloads'} value={search} onChange={(event) => setSearch(event.target.value)} />
                            </div>
                            <div className={styles['folder']}>
                                Saved to: <b>{folder ?? 'not chosen yet (you will be asked on your first download)'}</b>
                                {desktop.canChooseFolder === false ? null : <button type={'button'} className={styles['link']} onClick={changeFolder}>Change folder</button>}
                            </div>
                            <div className={styles['list']}>
                                {visible.map((item) => {
                                    const done = item.state === 'completed';
                                    const percent = item.size > 0 ? Math.min(100, Math.round((item.received / item.size) * 100)) : 0;
                                    return (
                                        <div key={item.id} className={styles['row']}>
                                            <div className={styles['info']}>
                                                <div className={styles['name']} title={item.name}>{cleanName(item.name)}</div>
                                                <div className={styles['meta']}>
                                                    {item.size > 0 ? formatSize(item.size) : ''} · {new Date(item.startedAt).toLocaleDateString()}
                                                    {!done ? ` · ${item.state === 'progressing' ? `${percent}%` : item.state}` : ''}
                                                </div>
                                                {!done && item.state === 'progressing' ? <div className={styles['bar']}><div className={styles['bar-fill']} style={{ width: `${percent}%` }} /></div> : null}
                                            </div>
                                            {done ? <button type={'button'} className={classnames(styles['round'], styles['primary'])} title={'Play'} onClick={() => play(item)}><Icon className={styles['icon']} name={'play'} /></button> : null}
                                            {desktop.canShow === false ? null : <button type={'button'} className={styles['round']} title={'Show in folder'} onClick={() => desktop.show(item.id)}><Icon className={styles['icon']} name={'open-in-browser'} /></button>}
                                            <button type={'button'} className={styles['round']} title={'Remove (keeps the file)'} onClick={() => desktop.remove(item.id, false)}><Icon className={styles['icon']} name={'close'} /></button>
                                        </div>
                                    );
                                })}
                                {visible.length === 0 ? <div className={styles['empty']}>Nothing downloaded yet. Press the green Download button next to a stream.</div> : null}
                            </div>
                        </>
                        :
                        <div className={styles['empty']}>Downloads are saved by the Windows, Linux and Android apps. Open one of them to see your downloads here.</div>
                }
            </div>
        </MainNavBars>
    );
};

export default Downloads;
