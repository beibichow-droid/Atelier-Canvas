import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, ViewState } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { createNode } from '../../utils/nodeFactory';
import { screenshotPlacement } from './screenshotPlacement';

export type DirectorScreenshotPorts = {
    document: GenerationDocumentSession;
    active: () => boolean;
    directorId: string | null;
    nodes: () => CanvasNode[];
    view: ViewState;
    screen: { width: number; height: number };
    dimensions: (url: string) => Promise<{ width: number; height: number }>;
    prepare: (url: string, fileStem: string, imageSize: string) => Promise<{
        content: string; settings: Record<string, unknown>; assetId?: string;
    }>;
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    select: Dispatch<SetStateAction<string | null>>;
    success: (message: string) => void;
    error: (message: string) => void;
};
export function createDirectorScreenshotCommand(get: () => DirectorScreenshotPorts) {
    return async (dataUrl: string, cameraName: string, quiet = false): Promise<string | undefined> => {
        const p = get(), lease = p.document.lease(), directorId = p.directorId;
        const valid = () => p.active() && lease.isCurrent() &&
            (!directorId || p.nodes().some(n => n.id === directorId));
        if (!valid()) return;
        try {
            const size = await p.dimensions(dataUrl);
            if (!valid()) return;
            const imageSize = `${size.width}×${size.height}`;
            const stem = (cameraName || 'director3d').replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'director3d';
            const prepared = await p.prepare(dataUrl, stem, imageSize);
            if (!valid()) return;
            const id = p.generateId(); // IDs and UI side effects never live in a replayable state updater.
            p.setNodes(previous => {
                if (!valid()) return previous;
                const director = previous.find(n => n.id === directorId);
                if (directorId && !director) return previous;
                const placement = screenshotPlacement(size, director, p.view, p.screen);
                const node = createNode(id, 'input-image', placement.x, placement.y,
                    cameraName ? `3D分镜·${cameraName}` : '3D分镜截图', undefined, previous);
                return [...previous, { ...node, ...placement, content: prepared.content,
                    settings: { ...node.settings, mediaType: 'image', hasCustomSize: true, imageSize, ...prepared.settings },
                    ...(prepared.assetId ? { _contentAssetId: prepared.assetId } : {}),
                }];
            });
            if (quiet) return valid() ? id : undefined;
            p.select(previous => valid() ? id : previous);
            if (valid()) p.success('截图已发送到画布');
            return valid() ? id : undefined;
        } catch (error) {
            if (quiet) throw error;
            if (valid()) p.error((error as Error)?.message || '发送到画布失败');
        }
    };
}
