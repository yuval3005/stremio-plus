// Settings > Streaming: choose which streaming engine the Windows app uses.
import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from 'stremio/common';
import { Group, Row, RowButton } from '../components';

type Desktop = {
    getEngine?: () => Promise<{ mode: 'builtin' | 'installed', supported: boolean }>,
    setEngine?: (mode: string) => Promise<{ ok: boolean, message?: string, mode: 'builtin' | 'installed' }>,
};

const EngineSwitch = () => {
    const toast = useToast();
    const desktop = (window as unknown as { stremioPlusDesktop?: Desktop }).stremioPlusDesktop;
    const [mode, setMode] = useState<'builtin' | 'installed' | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        desktop?.getEngine?.().then((info) => setMode(info.mode)).catch(() => {});
    }, [desktop]);

    const choose = useCallback((next: 'builtin' | 'installed') => {
        if (!desktop?.setEngine || busy || next === mode) return;
        setBusy(true);
        desktop.setEngine(next)
            .then((result) => {
                setMode(result.mode);
                toast.show({
                    type: result.ok ? 'success' : 'error',
                    title: result.ok ? 'Streaming engine switched. If a stream is stuck, reopen it.' : (result.message ?? 'Could not switch the engine.'),
                    timeout: 5000,
                });
            })
            .catch(() => toast.show({ type: 'error', title: 'Could not switch the engine.', timeout: 4000 }))
            .finally(() => setBusy(false));
    }, [desktop, busy, mode, toast]);

    if (!desktop?.getEngine) {
        return (
            <Group title={'Streaming engine'}>
                <Row label={'Built-in engine'} description={'This app streams torrents by itself. To use another server, add its address above.'} />
            </Group>
        );
    }

    return (
        <Group title={'Streaming engine'}>
            <Row
                rowId={'engine'}
                label={'Engine'}
                description={mode === 'installed' ? 'Using the engine from your installed Stremio.' : 'Using the built-in open-source engine.'}
                stackOnPhone={true}
            >
                <RowButton label={`${mode === 'builtin' ? '✓ ' : ''}Built-in`} onClick={() => choose('builtin')} />
                <RowButton label={`${mode === 'installed' ? '✓ ' : ''}Installed Stremio`} onClick={() => choose('installed')} />
            </Row>
        </Group>
    );
};

export default EngineSwitch;
