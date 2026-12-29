import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../types';
import { createNode } from './nodeFactory';

export const SEEDANCE_LAST_FRAME_SOURCE_NODE_KEY = '_seedanceLastFrameSourceNodeId';
export const SEEDANCE_LAST_FRAME_REMOTE_URL_KEY = '_seedanceLastFrameRemoteUrl';
export const SEEDANCE_LAST_FRAME_TASK_ID_KEY = '_seedanceLastFrameTaskId';
export const SEEDANCE_LAST_FRAME_URL_SETTING = 'seedanceLastFrameUrl';

export type MaterializeSeedanceLastFrameParams = {
    sourceNodeId: string;
    fallbackSourceNode?: CanvasNode;
    lastFrameUrl: string;
    taskId?: string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    generateId?: () => string;
    /** 仅测试注入，默认走 tauriProxy/fetch + persistExtractedFrameForInputImage */
    persistImage?: (url: string, sourceNodeId: string) => Promise<{ content: string; settings: Record<string, unknown> }>;
};

async function defaultPersistLastFrame(
    url: string,
    sourceNodeId: string,
): Promise<{ content: string; settings: Record<string, unknown> }> {
    try {
        const { fetchWithTauriProxy } = await import('./tauriProxy');
        const res = await fetchWithTauriProxy(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob?.size) throw new Error('尾帧图片内容为空');
        const { persistExtractedFrameForInputImage } = await import('./videoFrameExtract');
        return await persistExtractedFrameForInputImage(blob, 'last', { sourceNodeId });
    } catch (error) {
        console.warn('[Seedance] 尾帧图本地/OSS 落地失败，先保留远端地址:', error);
        return {
            content: url,
            settings: {
                imageUrl: url,
                mediaType: 'image',
            },
        };
    }
}

function makeFallbackId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `last-frame-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * 将服务端返回的 Seedance 尾帧图片（last_frame_url）记录到源视频节点，
 * 并在其右侧自动创建一个可连接至下游视频节点首帧槽位的「尾帧」图片节点（幂等去重）。
 */
export async function materializeSeedanceLastFrameNode(
    params: MaterializeSeedanceLastFrameParams,
): Promise<boolean> {
    const remoteUrl = String(params.lastFrameUrl || '').trim();
    const sourceNodeId = String(params.sourceNodeId || '').trim();
    if (!sourceNodeId || !/^https?:\/\//i.test(remoteUrl)) return false;

    const persist = params.persistImage ?? defaultPersistLastFrame;
    const persisted = await persist(remoteUrl, sourceNodeId);
    let created = false;

    params.setNodes((prev) => {
        const source = prev.find((n) => n.id === sourceNodeId) || params.fallbackSourceNode;
        if (!source) return prev;

        const nextPrev = prev.map((n) =>
            n.id === sourceNodeId
                ? {
                      ...n,
                      settings: {
                          ...(n.settings || {}),
                          [SEEDANCE_LAST_FRAME_URL_SETTING]: remoteUrl,
                      },
                  }
                : n,
        );

        const taskId = String(params.taskId || '').trim();
        const duplicate = nextPrev.some((n) => {
            if (n.type !== 'input-image') return false;
            const s = (n.settings || {}) as Record<string, unknown>;
            if (s[SEEDANCE_LAST_FRAME_SOURCE_NODE_KEY] !== sourceNodeId) return false;
            return (
                s[SEEDANCE_LAST_FRAME_REMOTE_URL_KEY] === remoteUrl ||
                (taskId !== '' && s[SEEDANCE_LAST_FRAME_TASK_ID_KEY] === taskId)
            );
        });
        if (duplicate) return nextPrev;

        const nodeW = source.width ?? 300;
        const nodeH = source.height ?? 200;
        const gap = 24;
        const newId = params.generateId ? params.generateId() : makeFallbackId();
        const settings: Record<string, unknown> = {
            ...persisted.settings,
            [SEEDANCE_LAST_FRAME_SOURCE_NODE_KEY]: sourceNodeId,
            [SEEDANCE_LAST_FRAME_REMOTE_URL_KEY]: remoteUrl,
            ...(taskId ? { [SEEDANCE_LAST_FRAME_TASK_ID_KEY]: taskId } : {}),
        };
        const lastNode = createNode(
            newId,
            'input-image',
            source.x + nodeW + gap,
            source.y,
            '尾帧',
            settings,
            nextPrev,
        );
        created = true;
        return [
            ...nextPrev,
            { ...lastNode, content: persisted.content, width: nodeW, height: nodeH },
        ];
    });

    return created;
}
