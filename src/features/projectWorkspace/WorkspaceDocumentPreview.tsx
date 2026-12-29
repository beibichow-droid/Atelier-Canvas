import { Check, Copy, Download, FileText, FolderOpen, LayoutGrid, LoaderCircle, LocateFixed, PencilLine, Quote } from 'lucide-react';
import { useEffect, useState, type MutableRefObject, type ReactNode } from 'react';
import { downloadBlob } from '../../utils/copyImageToClipboard';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { toastError, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useWorkspaceDocument, type WorkspaceDocumentSource } from './useWorkspaceDocument';
import { WorkspaceConfirmDialog } from './WorkspaceConfirmDialog';
import { WorkspaceDocumentBody } from './WorkspaceDocumentBody';
import { WorkspacePreviewHeader } from './WorkspacePreviewHeader';
import { WorkspaceToolbarButton } from './WorkspaceToolbarButton';
import { WorkspaceViewToggle, type DocumentViewMode } from './WorkspaceViewToggle';
import { DOCUMENT_RENDER_THRESHOLD, type WorkspaceFile } from './workspaceFiles';

export function WorkspaceDocumentPreview({ file, source, loadError, dirtyRef, sidebar, onClose, onQuote, onLocate, onReveal, onSendToCanvas }: {
    file: WorkspaceFile;
    source: WorkspaceDocumentSource | null;
    loadError?: string;
    /** 让上层在切换文件前知道是否有未保存草稿。 */
    dirtyRef: MutableRefObject<{ dirty: boolean; discard: () => void }>;
    /** 同组文件目录（Flova 文档预览左侧那一列），由调用方决定内容。 */
    sidebar?: ReactNode;
    onClose: () => void;
    onQuote: () => void;
    onLocate?: () => void;
    onReveal?: () => void;
    /** 工作区文档作为文字节点放上画布（画布节点本身不需要）。 */
    onSendToCanvas?: (content: string) => void;
}) {
    useUiLanguage();
    const doc = useWorkspaceDocument(source);
    const [viewMode, setViewMode] = useState<DocumentViewMode>('rendered');
    const [confirmClose, setConfirmClose] = useState(false);
    const tooLong = doc.content.length > DOCUMENT_RENDER_THRESHOLD;
    const effectiveMode: DocumentViewMode = tooLong ? 'source' : viewMode;
    const saving = doc.status === 'saving';
    dirtyRef.current = { dirty: doc.dirty, discard: doc.discard };
    useEffect(() => () => { dirtyRef.current = { dirty: false, discard: () => {} }; }, [dirtyRef]);

    const close = () => (doc.dirty ? setConfirmClose(true) : onClose());
    const save = async () => {
        const result = await doc.save();
        if (result === 'saved') toastSuccess(tUi(file.source === 'disk' ? '已保存到工作区文件' : '已更新到画布节点'));
    };
    const fileName = /\.[a-z0-9]{1,8}$/i.test(file.name) ? file.name : `${file.name}.md`;

    return (
        <section className="pw-preview" data-testid="project-workspace-document-preview" data-document-id={file.id}
            data-document-mode={doc.editing ? 'edit' : 'preview'}
            onKeyDown={event => {
                if (doc.editing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save(); }
                if (event.key === 'Escape' && doc.editing && !doc.dirty) { event.stopPropagation(); doc.discard(); }
            }}>
            <WorkspacePreviewHeader icon={<FileText size={14} />} tag={file.tag} title={file.name} onClose={close} />
            <div className="pw-toolbar">
                <WorkspaceViewToggle value={effectiveMode} renderedDisabled={tooLong || doc.editing} onChange={setViewMode} />
                <div className="pw-action-group">
                    {doc.editing ? (
                        <>
                            <button type="button" className="pw-text-action" disabled={saving} onClick={doc.discard}>{tUi('取消')}</button>
                            <button type="button" className="pw-text-action is-primary" disabled={!doc.dirty || doc.status === 'conflict' || saving}
                                title={doc.status === 'conflict' ? tUi('文档已在其他位置更新，请先更新到最新版本') : tUi('保存 (Ctrl+S)')} onClick={() => void save()}>
                                {saving ? <LoaderCircle size={13} className="pw-spin" aria-hidden /> : <Check size={13} aria-hidden />}{tUi('更新')}
                            </button>
                        </>
                    ) : (
                        <>
                            <WorkspaceToolbarButton icon={Quote} label={tUi('引用到对话')} onClick={onQuote} />
                            <WorkspaceToolbarButton icon={Copy} label={tUi('复制全文')} disabled={!doc.content} disabledReason={tUi('文档为空')}
                                onClick={() => void copyTextToClipboard(doc.content).then(() => toastSuccess(tUi('已复制')), () => toastError(tUi('复制失败')))} />
                            <WorkspaceToolbarButton icon={Download} label={tUi('下载')} disabled={!doc.content} disabledReason={tUi('文档为空')}
                                onClick={() => downloadBlob(new Blob([doc.content], { type: 'text/markdown;charset=utf-8' }), fileName)} />
                            {onSendToCanvas ? <WorkspaceToolbarButton icon={LayoutGrid} label={tUi('发送到画布')} disabled={!doc.content} disabledReason={tUi('文档为空')} onClick={() => onSendToCanvas(doc.content)} /> : null}
                            {onLocate ? <WorkspaceToolbarButton icon={LocateFixed} label={tUi('在画布中定位')} onClick={onLocate} /> : null}
                            {onReveal ? <WorkspaceToolbarButton icon={FolderOpen} label={tUi('在文件夹中显示')} onClick={onReveal} /> : null}
                            <WorkspaceToolbarButton icon={PencilLine} label={tUi('编辑')} disabled={doc.loading} disabledReason={tUi('正在读取文件')} onClick={() => { doc.beginEdit(); }} />
                        </>
                    )}
                </div>
            </div>
            {doc.status === 'conflict' ? (
                <div className="pw-conflict" role="alert">
                    <p>{tUi('文档已在其他位置更新。请更新到最新版本后继续编辑，当前修改将被放弃。')}</p>
                    <button type="button" onClick={doc.reloadLatest}>{tUi('更新到最新版本')}</button>
                </div>
            ) : null}
            {doc.error || loadError ? <p className="pw-inline-error" role="alert">{doc.error || loadError}</p> : null}
            {tooLong && !doc.editing ? <p className="pw-inline-note">{tUi('文档超过 5 万字，已切换到 Markdown 源文查看。')}</p> : null}
            <div className={`pw-doc-split${sidebar ? ' has-sidebar' : ''}`}>
                {sidebar}
                <div className="pw-doc-scroll">
                    {doc.loading && !loadError ? <p className="pw-empty" role="status">{tUi('正在读取文件…')}</p>
                        : <WorkspaceDocumentBody content={doc.content} viewMode={effectiveMode} editing={doc.editing} title={file.name} onChange={doc.updateDraft} />}
                </div>
            </div>
            {confirmClose ? (
                <WorkspaceConfirmDialog title={tUi('关闭且不保存？')} confirmText={tUi('关闭')}
                    onCancel={() => setConfirmClose(false)}
                    onConfirm={() => { doc.discard(); setConfirmClose(false); onClose(); }} />
            ) : null}
        </section>
    );
}
