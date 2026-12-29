import { memo, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MountWhen, LazyBatchManageModal } from './lazyDeferredUi';
import { setBatchManageOpen } from '../utils/batchManageModalStore';
import { getStudioView, goStudioCanvas, useStudioShellValue } from './studioShell/studioShellStore';
import type { AppModalDocumentChrome } from './overlays/toAppModalStackBindings';
import { tUi, useUiLanguage } from '../i18n/uiLanguage';
import { MaterialsWorkspace } from './materialLibrary/MaterialsWorkspace';


type Props = Pick<AppModalDocumentChrome, 'documentSession' | 'isDark' | 'history' | 'nodes' |
    'setHistory' | 'setLightboxItem' | 'setLightboxOpen' | 'toastSuccess' | 'toastError' |
    'onSendHistoryItemsToCanvas'>;

function returnToCanvasAfterSend() {
    if (getStudioView() === 'materials') goStudioCanvas();
}

function BatchManagePanelHostComponent(props: Props) {
    useUiLanguage();
    const view = useStudioShellValue('view');
    const open = view === 'materials';
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => {
        setHost(document.getElementById('studio-materials-host'));
    }, []);
    // 继续通知媒体冻结与内存回收守卫；页面导航是唯一的可见性来源。
    useEffect(() => {
        setBatchManageOpen(open);
        return () => setBatchManageOpen(false);
    }, [open]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    // 离开素材页保留勾选；发送目标文档切换（含清空同一个项目）时清理旧选择。
    useLayoutEffect(() => {
        setSelectedIds(new Set());
        return props.documentSession?.subscribe(() => setSelectedIds(new Set()));
    }, [props.documentSession]);
    if (!host) return null;
    return createPortal(
        <MountWhen show={open} fallback={<div className="studio-materials-loading" role="status">{tUi("正在加载素材历史…")}</div>}>
            <MaterialsWorkspace active={open} isDark={props.isDark} history={props.history}>{(workspaceTabs, browsing) =>
            <LazyBatchManageModal
                isOpen={open && browsing} onClose={returnToCanvasAfterSend} isDark={props.isDark} workspaceTabs={workspaceTabs}
                history={props.history} nodes={props.nodes}
                batchSelectedIds={selectedIds} onSetBatchSelectedIds={setSelectedIds}
                onSetHistory={props.setHistory} onSetLightboxItem={props.setLightboxItem}
                onSetLightboxOpen={props.setLightboxOpen} toastSuccess={props.toastSuccess} toastError={props.toastError}
                onSendHistoryItemsToCanvas={props.onSendHistoryItemsToCanvas}
            />
            }</MaterialsWorkspace>
        </MountWhen>, host
    );
}

export const BatchManagePanelHost = memo(BatchManagePanelHostComponent);
