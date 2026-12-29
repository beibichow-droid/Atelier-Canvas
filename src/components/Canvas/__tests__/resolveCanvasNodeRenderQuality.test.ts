import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import {
    resolveCanvasNodeRenderQuality,
    type CanvasNodeRenderQualityInput,
} from '../resolveCanvasNodeRenderQuality';

const mediaNode = { id: 'node-1', type: 'gen-image', settings: {} } as CanvasNode;

const input = (
    overrides: Partial<CanvasNodeRenderQualityInput> = {},
): CanvasNodeRenderQualityInput => ({
    node: mediaNode,
    baseQuality: 'high',
    isVisible: true,
    isStableMediaNode: true,
    mediaContentInView: true,
    boxSelectLightShell: false,
    selectedNodeId: null,
    selectedNodeIds: new Set(),
    hasOpenGenPromptPanel: false,
    jsIdleSuspended: false,
    localCacheMode: false,
    localPanKeepsMediaTree: false,
    localCacheNodeDragActive: false,
    localInteractionActive: false,
    hasCanvasGenNodeThumb: false,
    canvasProjectBootActive: false,
    globalOssUploadEnabled: false,
    nodeRenderStage: 'high-inview',
    ...overrides,
});

describe('resolveCanvasNodeRenderQuality', () => {
    it('keeps remote active tools full when deselected, offscreen, or booting', () => {
        expect(resolveCanvasNodeRenderQuality(input({
            node: { ...mediaNode, settings: { editImageToolActive: true } },
            mediaContentInView: false, canvasProjectBootActive: true, globalOssUploadEnabled: true,
        }))).toBe('high');
    });
    it('keeps readable nodes and active media tools at full quality', () => {
        expect(
            resolveCanvasNodeRenderQuality(
                input({ node: { ...mediaNode, type: 'text-node' }, isStableMediaNode: false }),
            ),
        ).toBe('high');
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    node: { ...mediaNode, settings: { editImageToolActive: true } },
                    jsIdleSuspended: true,
                }),
            ),
        ).toBe('high');
    });

    it('uses low shells for idle, local interaction, and offscreen media', () => {
        expect(resolveCanvasNodeRenderQuality(input({ jsIdleSuspended: true }))).toBe('low');
        expect(
            resolveCanvasNodeRenderQuality(
                input({ localCacheMode: true, localInteractionActive: true }),
            ),
        ).toBe('low');
        expect(resolveCanvasNodeRenderQuality(input({ mediaContentInView: false }))).toBe('low');
    });

    it('keeps a focused local generated result full until its thumbnail is ready', () => {
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    node: { ...mediaNode, content: 'blob:result' },
                    localCacheMode: true,
                    selectedNodeId: mediaNode.id,
                    hasCanvasGenNodeThumb: false,
                }),
            ),
        ).toBe('high');
    });

    it('keeps box-selected media off the full shell even when it is the primary selection', () => {
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    boxSelectLightShell: true,
                    selectedNodeId: mediaNode.id,
                    selectedNodeIds: new Set([mediaNode.id, 'other']),
                }),
            ),
        ).toBe('medium');
    });

    it('keeps in-view unselected local media at medium, same as OSS', () => {
        expect(
            resolveCanvasNodeRenderQuality(
                input({ localCacheMode: true, mediaContentInView: true }),
            ),
        ).toBe('medium');
        expect(
            resolveCanvasNodeRenderQuality(
                input({ localCacheMode: true, mediaContentInView: false }),
            ),
        ).toBe('low');
    });

    it('keeps visible remote media medium and honors non-media render stages', () => {
        expect(resolveCanvasNodeRenderQuality(input())).toBe('medium');
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    node: { ...mediaNode, type: 'novel-input' },
                    isStableMediaNode: false,
                    nodeRenderStage: 'medium',
                }),
            ),
        ).toBe('medium');
    });

    it('keeps focus-edit sources full and degrades media during project boot (OSS + local)', () => {
        expect(
            resolveCanvasNodeRenderQuality({
                ...input({ jsIdleSuspended: true }),
                focusEditActiveSourceNodeId: mediaNode.id,
            }),
        ).toBe('high');
        expect(
            resolveCanvasNodeRenderQuality(
                input({ canvasProjectBootActive: true, globalOssUploadEnabled: true }),
            ),
        ).toBe('low');
        // 本地模式 boot 同样强制低质（漏网补齐）
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    localCacheMode: true,
                    canvasProjectBootActive: true,
                    globalOssUploadEnabled: false,
                    selectedNodeId: mediaNode.id,
                    hasCanvasGenNodeThumb: true,
                }),
            ),
        ).toBe('low');
    });

    it('drops an offscreen high-quality non-media node only in the final stage', () => {
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    node: { ...mediaNode, type: 'novel-input' },
                    isStableMediaNode: false,
                    isVisible: false,
                    nodeRenderStage: 'high-inview',
                }),
            ),
        ).toBe('low');
    });

    it('degrades local-cache media while canvas is panning (localPanKeepsMediaTree false)', () => {
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    localCacheMode: true,
                    localPanKeepsMediaTree: false,
                    localInteractionActive: true,
                    selectedNodeId: mediaNode.id,
                }),
            ),
        ).toBe('low');
        // 节点拖动保树：交互中但 localCacheNodeDragActive 时仍可走后续 focused 分支
        expect(
            resolveCanvasNodeRenderQuality(
                input({
                    localCacheMode: true,
                    localPanKeepsMediaTree: false,
                    localCacheNodeDragActive: true,
                    localInteractionActive: true,
                    selectedNodeId: mediaNode.id,
                    hasCanvasGenNodeThumb: true,
                }),
            ),
        ).toBe('high');
    });
});

