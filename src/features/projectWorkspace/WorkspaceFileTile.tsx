import { AudioLines, FileText, Image as ImageIcon, Video } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useWorkspaceMediaUrl } from './useWorkspaceMediaUrl';
import { reportMediaSize } from './workspaceMediaRatios';
import type { WorkspaceFile } from './workspaceFiles';

export type WorkspaceTileLayout = 'list' | 'grid';
/** media：按真实比例的素材缩略图（列表与瀑布流），不带文件名标签。 */
type TileLayout = WorkspaceTileLayout | 'media';

/** 只有滚进视野的卡片才去读缩略图；工作区一次可能有几百个文件。 */
function useInView<T extends Element>(): [React.RefObject<T>, boolean] {
    const ref = useRef<T>(null);
    const [seen, setSeen] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (!el || seen) return;
        const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setSeen(true); observer.disconnect(); } }, { rootMargin: '200px' });
        observer.observe(el);
        return () => observer.disconnect();
    }, [seen]);
    return [ref, seen];
}

export function FileKindIcon({ kind, size = 14 }: { kind: WorkspaceFile['kind']; size?: number }) {
    if (kind === 'video') return <Video size={size} aria-hidden />;
    if (kind === 'audio') return <AudioLines size={size} aria-hidden />;
    if (kind === 'image') return <ImageIcon size={size} aria-hidden />;
    return <FileText size={size} aria-hidden />;
}

export function WorkspaceTypeTag({ tag }: { tag?: string }) {
    useUiLanguage();
    if (!tag) return null;
    const tone = tag === 'Skill' ? 'is-skill' : tag === 'AI 生成' ? 'is-generated' : tag === '指令' ? 'is-agents' : '';
    return <span className={`pw-type-tag ${tone}`}>{tUi(tag)}</span>;
}

export const WorkspaceFileTile = memo(function WorkspaceFileTile({ file, rootPath, revision, selected, layout, style, onSelect, onOpen, onHover, onDragStart }: {
    file: WorkspaceFile; rootPath: string | null; revision: number; selected: boolean; layout: TileLayout;
    style?: React.CSSProperties;
    onSelect: (id: string) => void;
    /** 双击：图片和视频进灯箱。 */
    onOpen?: (id: string, anchor: HTMLElement) => void;
    /** 悬停超过延时后显示信息卡；离开时传 null。 */
    onHover?: (id: string | null, anchor: HTMLElement | null) => void;
    onDragStart?: (file: WorkspaceFile, event: React.DragEvent) => void;
}) {
    useUiLanguage();
    const [ref, seen] = useInView<HTMLButtonElement>();
    const wantsThumb = seen && (file.kind === 'image' || (file.source === 'canvas' && file.kind === 'video'));
    const thumb = useWorkspaceMediaUrl(wantsThumb ? file : undefined, rootPath, 'thumb', revision);
    const title = file.kind === 'document' ? file.name : file.name.replace(/\.[^.]+$/, '');
    return (
        <button ref={ref} type="button" className={`pw-file is-${layout}${file.kind === 'document' ? ' is-doc' : ''}${selected ? ' is-selected' : ''}`} data-file-kind={file.kind} data-file-source={file.source}
            data-pw-file-id={file.id} aria-pressed={selected} aria-label={file.name} draggable={!!onDragStart} style={style}
            onDragStart={onDragStart ? event => onDragStart(file, event) : undefined}
            onClick={() => onSelect(file.id)}
            onDoubleClick={onOpen && file.kind !== 'document' ? event => onOpen(file.id, event.currentTarget) : undefined}
            onPointerEnter={onHover ? event => onHover(file.id, event.currentTarget) : undefined}
            onPointerLeave={onHover ? () => onHover(null, null) : undefined}>
            {layout === 'grid' && file.kind === 'document' ? (
                <>
                    <span className="pw-doc-card__badge" aria-hidden><FileKindIcon kind={file.kind} size={16} /></span>
                    <span className="pw-file__label"><span>{title}</span></span>
                </>
            ) : layout === 'grid' || layout === 'media' ? (
                <>
                    {layout === 'grid' ? <span className="pw-file__label"><span>{title}</span></span> : null}
                    <span className="pw-file__cover">
                        {thumb.url ? <img src={thumb.url} alt="" draggable={false} onLoad={event => reportMediaSize(file.id, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
                            : <span className="pw-file__glyph"><FileKindIcon kind={file.kind} size={20} /></span>}
                        {thumb.url && file.kind === 'video' ? <span className="pw-file__badge"><Video size={11} aria-hidden /></span> : null}
                    </span>
                </>
            ) : (
                <>
                    <span className={`pw-file__icon${thumb.url ? ' has-thumb' : ''}`}>
                        {thumb.url ? <img src={thumb.url} alt="" draggable={false} /> : <FileKindIcon kind={file.kind} />}
                    </span>
                    <WorkspaceTypeTag tag={file.tag} />
                    <span className="pw-file__name">{file.name}</span>
                </>
            )}
        </button>
    );
});
