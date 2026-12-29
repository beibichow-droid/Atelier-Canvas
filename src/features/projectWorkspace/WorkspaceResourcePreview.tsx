import { AudioLines, Download, FolderOpen, Image as ImageIcon, LayoutGrid, LocateFixed, Quote, Video } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { CanvasNode } from '../../types';
import { downloadLightboxToUserFolder } from '../../utils/lightboxDownload';
import { toastError, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useWorkspaceMediaUrl } from './useWorkspaceMediaUrl';
import { modelDisplayName, useGenerationRecord } from './WorkspaceGenerationPanel';
import { WorkspacePreviewHeader } from './WorkspacePreviewHeader';
import { WorkspaceToolbarButton } from './WorkspaceToolbarButton';
import { resourceMetadata, type WorkspaceFile } from './workspaceFiles';

const EXT: Record<'image' | 'video' | 'audio', string> = { image: 'png', video: 'mp4', audio: 'mp3' };

/**
 * 渐进加载：大图没到之前直接显示清晰的缩略图（不加模糊），原图解码完成后淡入覆盖。
 * 原图一旦显示过，同一张图再次打开不会再经过缩略图。
 */
function ProgressiveImage({ thumb, full, alt }: { thumb: string; full: string; alt: string }) {
    const [loaded, setLoaded] = useState(false);
    useEffect(() => { setLoaded(false); }, [full]);
    return (
        <span className="pw-stage__image">
            {!loaded && thumb && thumb !== full ? <img src={thumb} alt="" aria-hidden className="is-placeholder" draggable={false} /> : null}
            {full ? <img src={full} alt={alt} draggable={false} className={loaded ? '' : 'is-loading'} onLoad={() => setLoaded(true)} /> : null}
        </span>
    );
}

export function WorkspaceResourcePreview({ file, node, rootPath, revision, onClose, onQuote, onLocate, onReveal, onSendToCanvas, footer, tools, onOpenLightbox }: {
    file: WorkspaceFile;
    node?: CanvasNode;
    rootPath: string | null;
    revision: number;
    onClose: () => void;
    onQuote: () => void;
    onLocate?: () => void;
    onReveal?: () => void;
    /** 工作区图片发送到画布（画布节点不需要）。 */
    onSendToCanvas?: () => void;
    /** 舞台下方的附加栏（修改要求 / 提示词 / 重新生成）。 */
    footer?: ReactNode;
    /** 工具条里追加的图片工具。 */
    tools?: ReactNode;
    /** 双击舞台进灯箱。 */
    onOpenLightbox?: (anchor: HTMLElement) => void;
}) {
    useUiLanguage();
    const [downloading, setDownloading] = useState(false);
    const kind = file.kind === 'document' ? 'image' : file.kind;
    const full = useWorkspaceMediaUrl(file, rootPath, 'full', revision);
    const thumb = useWorkspaceMediaUrl(file, rootPath, 'thumb', revision);
    const record = useGenerationRecord(rootPath, file.metaRelPath);
    // 模型药丸显示模型列表里的展示名（如「GPT Image 2.5」），不显示接口 ID。
    const pills = node
        ? resourceMetadata(node).map(pill => (pill.id === 'model' ? { ...pill, label: modelDisplayName(pill.label) || pill.label } : pill))
        : [
            ...(record?.model ? [{ id: 'model', label: modelDisplayName(record.model)! }] : []),
            ...(record?.resolution ? [{ id: 'size', label: record.resolution }] : []),
            ...(record?.ratio ? [{ id: 'ratio', label: record.ratio }] : []),
            ...(!record && file.relPath ? [{ id: 'path', label: file.relPath }] : []),
        ];
    const icon = kind === 'video' ? <Video size={14} /> : kind === 'audio' ? <AudioLines size={14} /> : <ImageIcon size={14} />;
    const download = async () => {
        if (!full.url) return;
        setDownloading(true);
        const name = /\.[a-z0-9]{2,5}$/i.test(file.name) ? file.name : `${file.name}.${EXT[kind]}`;
        const result = await downloadLightboxToUserFolder(full.url, name, kind);
        setDownloading(false);
        if (result.ok) toastSuccess(result.hint || tUi('已下载'));
        else toastError(result.error);
    };

    return (
        <section className="pw-preview" data-testid="project-workspace-resource-preview" data-resource-id={file.id}>
            <WorkspacePreviewHeader icon={icon} tag={file.tag} title={file.name} onClose={onClose} />
            <div className="pw-toolbar">
                <div className="pw-meta" aria-label={tUi('素材信息')}>
                    {pills.map(pill => <span key={pill.id} className="pw-meta__pill" title={pill.label}><span className="truncate">{tUi(pill.label)}</span></span>)}
                </div>
                <div className="pw-action-group">
                    <WorkspaceToolbarButton icon={Quote} label={tUi('引用到对话')} onClick={onQuote} />
                    <WorkspaceToolbarButton icon={Download} label={tUi('下载')} busy={downloading} disabled={!full.url} disabledReason={tUi('素材尚未就绪')} onClick={() => void download()} />
                    {onSendToCanvas ? <WorkspaceToolbarButton icon={LayoutGrid} label={tUi('发送到画布')} onClick={onSendToCanvas} /> : null}
                    {onLocate ? <WorkspaceToolbarButton icon={LocateFixed} label={tUi('在画布中定位')} onClick={onLocate} /> : null}
                    {onReveal ? <WorkspaceToolbarButton icon={FolderOpen} label={tUi('在文件夹中显示')} onClick={onReveal} /> : null}
                    {tools}
                </div>
            </div>
            <div className="pw-stage" onDoubleClick={onOpenLightbox && kind !== 'audio' ? event => onOpenLightbox(event.currentTarget) : undefined}>
                {full.error ? <p className="pw-empty is-error" role="alert">{full.error}</p>
                    : !full.url && kind !== 'image' ? <p className="pw-empty" role="status">{tUi('正在读取素材…')}</p>
                        : kind === 'video' ? <video key={full.url} src={full.url} poster={thumb.url && thumb.url !== full.url ? thumb.url : undefined} controls playsInline preload="metadata" />
                            : kind === 'audio' ? <div className="pw-stage__audio"><AudioLines size={40} aria-hidden /><audio src={full.url} controls preload="metadata" /></div>
                                : <ProgressiveImage key={file.id} thumb={thumb.url} full={full.url} alt={file.name} />}
            </div>
            {footer}
        </section>
    );
}
