import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, ViewState } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { PreparedPoseImage } from './poseImagePreparation';
import { createNode } from '../../utils/nodeFactory';

export type PoseInsertPorts = {
    document: GenerationDocumentSession; active: () => boolean; view: ViewState;
    prepare: (url: string, name: string, mediaType?: 'image' | 'video' | 'audio') => Promise<PreparedPoseImage>;
    generateId: () => string; setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    select: Dispatch<SetStateAction<string | null>>; error: (message: string) => void;
};
export function createPoseInsertCommand(get: () => PoseInsertPorts) {
    return async (url: string, name: string, mediaType?: 'image' | 'video' | 'audio') => {
        const p = get(), lease = p.document.lease();
        const valid = () => p.active() && lease.isCurrent();
        if (!valid()) return;
        try {
            const prepared = await p.prepare(url, name, mediaType);
            if (!valid()) return;
            const id = p.generateId(), x = (320 - p.view.x) / p.view.zoom, y = -p.view.y / p.view.zoom + 100;
            p.setNodes(previous => {
                if (!valid()) return previous;
                const node = createNode(id, 'input-image', x, y, name, undefined, previous);
                return [...previous, { ...node, width: 320, height: 280, content: prepared.url,
                    settings: { ...node.settings, ...prepared.settingsExtras },
                    ...(prepared.contentAssetId ? { _contentAssetId: prepared.contentAssetId } : {}) }];
            });
            p.select(previous => valid() ? id : previous);
        } catch (error) { if (valid()) p.error((error as Error)?.message || '素材插入失败'); }
    };
}
