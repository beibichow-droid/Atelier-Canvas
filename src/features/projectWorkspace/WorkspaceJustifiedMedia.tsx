import { useMemo } from 'react';
import { useElementWidth } from './useElementWidth';
import { justifyRows } from './workspaceBoardLayout';
import { DOCUMENT_RATIO } from './workspaceBoardLayout';
import { WorkspaceFileTile } from './WorkspaceFileTile';
import { mediaRatio, useMediaRatioVersion } from './workspaceMediaRatios';
import type { WorkspaceFile } from './workspaceFiles';

const GAP = 6;

/**
 * 按真实比例的等高行（Flova 列表里的素材组、宫格的瀑布流）。
 * 比例在缩略图加载后才知道，先按 1:1 占位，加载完整组重排一次。
 */
export function WorkspaceJustifiedMedia({ files, rowHeight, rootPath, revision, selectedId, onSelect, onOpen, onHover, onDragFile }: {
    files: readonly WorkspaceFile[];
    rowHeight: number;
    rootPath: string | null;
    revision: number;
    selectedId: string | null;
    onSelect: (id: string) => void;
    onOpen?: (id: string, anchor: HTMLElement) => void;
    onHover?: (id: string | null, anchor: HTMLElement | null) => void;
    onDragFile?: (file: WorkspaceFile, event: React.DragEvent) => void;
}) {
    const [ref, width] = useElementWidth<HTMLDivElement>();
    const version = useMediaRatioVersion();
    const byId = useMemo(() => new Map(files.map(file => [file.id, file])), [files]);
    const rows = useMemo(() => justifyRows(
        files.map(file => ({ id: file.id, ratio: file.kind === 'document' ? DOCUMENT_RATIO : mediaRatio(file.id) })),
        width, rowHeight, GAP,
        // version 变化表示有比例更新，需要重排
        // eslint-disable-next-line react-hooks/exhaustive-deps
    ), [files, width, rowHeight, version]);

    return (
        <div ref={ref} className="pw-justified" style={{ gap: GAP }}>
            {rows.map((row, index) => (
                <div key={index} className="pw-justified__row" style={{ height: row.height, gap: GAP }}>
                    {row.items.map(cell => {
                        const file = byId.get(cell.id)!;
                        return (
                            <WorkspaceFileTile key={cell.id} file={file} rootPath={rootPath} revision={revision} layout="media"
                                style={{ width: cell.width, height: row.height }} selected={cell.id === selectedId}
                                onSelect={onSelect} onOpen={onOpen} onHover={onHover} onDragStart={onDragFile} />
                        );
                    })}
                </div>
            ))}
        </div>
    );
}
