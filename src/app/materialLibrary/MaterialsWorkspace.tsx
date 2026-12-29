import React, { lazy, useEffect, useState } from 'react';
import type { HistoryItem } from '../../types';
import { getStorageTransactionKind, STORAGE_TRANSACTION_EVENT } from '../../utils/cacheStorageGuard';
import { MountWhen } from '../lazyDeferredUi';

const StoragePane = lazy(() => import('../../components/settings/StorageManagementView').then(m => ({ default: m.StorageManagementView })));
let lastPane: 'browse' | 'storage' = 'browse';

export function MaterialsWorkspace({ active, isDark, history, children }: {
    active: boolean; isDark: boolean; history: HistoryItem[];
    children: (tabs: React.ReactNode, browsing: boolean) => React.ReactNode;
}) {
    const [pane, setPane] = useState(lastPane);
    const [visitedStorage, setVisitedStorage] = useState(lastPane === 'storage');
    const [deleting, setDeleting] = useState(getStorageTransactionKind() === 'storage-cleanup');
    useEffect(() => {
        const sync = () => setDeleting(getStorageTransactionKind() === 'storage-cleanup');
        window.addEventListener(STORAGE_TRANSACTION_EVENT, sync);
        return () => window.removeEventListener(STORAGE_TRANSACTION_EVENT, sync);
    }, []);
    const tabs = <div className="materials-workspace-tabs" role="tablist" aria-label="素材管理页面">
        {([{ id: 'browse', label: '素材浏览' }, { id: 'storage', label: '存储清理' }] as const).map(item => <button key={item.id} type="button" role="tab" aria-selected={pane === item.id} disabled={deleting} onClick={() => {
            lastPane = item.id; setPane(item.id); if (item.id === 'storage') setVisitedStorage(true);
        }}>{item.label}</button>)}
    </div>;
    return <div className="materials-workspace">
        <div className="materials-workspace-pane" hidden={pane !== 'browse'}>{children(tabs, pane === 'browse')}</div>
        {visitedStorage && <div className="materials-workspace-pane" hidden={pane !== 'storage'}>
            <section className={`sketch-assets-modal sketch-assets-lib studio-materials-library studio-storage-library${isDark ? ' sketch-assets-modal-dark settings-workspace-dark' : ''}`}>
                <header className="studio-materials-heading">{tabs}</header>
                <div className="studio-storage-body"><MountWhen show fallback={<div className="studio-materials-loading">正在加载存储清理…</div>}><StoragePane isDark={isDark} active={active && pane === 'storage'} history={history} gallery /></MountWhen></div>
            </section>
        </div>}
    </div>;
}
