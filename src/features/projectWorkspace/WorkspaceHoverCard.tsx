import { FileText, Image as ImageIcon, Video } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useWorkspaceMediaUrl } from './useWorkspaceMediaUrl';
import { modelDisplayName, useGenerationRecord } from './WorkspaceGenerationPanel';
import { fileExtension, formatBytes, formatDateTime, useWorkspaceFileInfo } from './workspaceFileInfo';
import { mediaSize } from './workspaceMediaRatios';
import type { WorkspaceFile } from './workspaceFiles';

const WIDTH = 300;
const GAP = 10;

/**
 * 宫格悬停信息卡（Flova：大图 + 名称 + 模型 + 素材 ID / 创建时间 / 尺寸 / 大小 / 格式）。
 * 贴在缩略图右侧，放不下就放左侧；纵向夹在视口内。
 */
export function WorkspaceHoverCard({ file, anchor, rootPath }: { file: WorkspaceFile; anchor: HTMLElement; rootPath: string | null }) {
    useUiLanguage();
    const card = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
    const thumb = useWorkspaceMediaUrl(file.kind === 'image' || file.source === 'canvas' ? file : undefined, rootPath, 'thumb');
    const info = useWorkspaceFileInfo(file.source === 'disk' ? file : undefined, rootPath);
    const record = useGenerationRecord(rootPath, file.metaRelPath);
    const size = mediaSize(file.id);

    useLayoutEffect(() => {
        const rect = anchor.getBoundingClientRect();
        const height = card.current?.offsetHeight ?? 320;
        const right = rect.right + GAP;
        const left = right + WIDTH <= window.innerWidth - 8 ? right : Math.max(8, rect.left - GAP - WIDTH);
        const top = Math.min(window.innerHeight - height - 8, Math.max(8, rect.top));
        setPosition({ left, top });
    }, [anchor, thumb.url]);

    const rows = [
        [tUi('素材ID'), file.relPath || file.id],
        [tUi('创建时间'), formatDateTime(info.createdAt)],
        [tUi('尺寸'), size ? `${size.width}×${size.height}` : ''],
        [tUi('文件大小'), formatBytes(info.size)],
        [tUi('文件格式'), fileExtension(file.name)],
    ].filter(([, value]) => value);
    const model = modelDisplayName(record?.model);
    const Icon = file.kind === 'video' ? Video : file.kind === 'document' ? FileText : ImageIcon;

    return createPortal(
        <div ref={card} className="pw-hover-card" role="tooltip" style={{ width: WIDTH, left: position?.left ?? -9999, top: position?.top ?? 0, visibility: position ? 'visible' : 'hidden' }}>
            {thumb.url ? <img className="pw-hover-card__media" src={thumb.url} alt="" draggable={false} /> : null}
            <div className="pw-hover-card__head">
                <Icon size={14} aria-hidden />
                <strong>{file.name}</strong>
                {model ? <span className="pw-hover-card__model">{model}</span> : null}
            </div>
            {rows.length ? (
                <dl className="pw-hover-card__rows">
                    {rows.map(([label, value]) => <div key={label}><dt>{label}:</dt><dd>{value}</dd></div>)}
                </dl>
            ) : null}
        </div>,
        document.body,
    );
}
