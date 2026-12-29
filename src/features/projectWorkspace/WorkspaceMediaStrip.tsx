import { WorkspaceFileTile } from './WorkspaceFileTile';
import { mediaRatio, useMediaRatioVersion } from './workspaceMediaRatios';
import type { WorkspaceFile } from './workspaceFiles';

/**
 * 列表模式的素材组（Flova 列表）：固定行高、宽度按原图比例，自动换行；
 * 外层卡片包住内容，不撑满整栏。不需要测量容器宽度，所以在收起的父级里也能正常显示。
 */
export function WorkspaceMediaStrip({ files, rowHeight, rootPath, revision, selectedId, onSelect, onOpen, onDragFile }: {
    files: readonly WorkspaceFile[];
    rowHeight: number;
    rootPath: string | null;
    revision: number;
    selectedId: string | null;
    onSelect: (id: string) => void;
    onOpen?: (id: string, anchor: HTMLElement) => void;
    onDragFile?: (file: WorkspaceFile, event: React.DragEvent) => void;
}) {
    useMediaRatioVersion();
    return (
        <div className="pw-media-strip">
            {files.map(file => (
                <WorkspaceFileTile key={file.id} file={file} rootPath={rootPath} revision={revision} layout="media"
                    style={{ width: Math.round(mediaRatio(file.id) * rowHeight), height: rowHeight }} selected={file.id === selectedId}
                    onSelect={onSelect} onOpen={onOpen} onDragStart={onDragFile} />
            ))}
        </div>
    );
}
