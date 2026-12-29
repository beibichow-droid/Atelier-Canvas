import { describe, expect, it } from 'vitest';
import {
    applyExpandRemoteResultPreview,
    createEraseResultInputImageNode,
    createExpandResultInputImageNode,
    isAuxImageResultPending,
    isEraseResultInputImageNode,
    isExpandResultInputImageNode,
    pickAuxGenerationOverlaySrc,
    shouldHideAuxPendingSourcePreview,
} from '../expandResultPreview';
import type { CanvasNode } from '../../types';

describe('createEraseResultInputImageNode pending visual', () => {
    it('seeds source preview and pending flags so the result window is not an upload empty state', () => {
        const source = {
            id: 'src',
            type: 'input-image',
            x: 10,
            y: 20,
            width: 320,
            height: 280,
            content: 'blob:https://app/source',
            thumbnailUrl: 'blob:https://app/source-thumb',
            settings: {
                mediaType: 'image',
                _canvasDisplayPreviewUrl: 'blob:https://app/source-preview',
                imageSize: '1164×1164',
            },
        } as CanvasNode;

        const result = createEraseResultInputImageNode({
            id: 'erase-1',
            sourceNode: source,
            existingNodes: [source],
            modelId: 'nano-banana-2',
            modelName: 'Nano Banana Pro',
            pending: true,
            nodeName: '智能擦除',
            startTime: 1234,
        });

        expect(isEraseResultInputImageNode(result)).toBe(true);
        expect(isAuxImageResultPending(result)).toBe(true);
        expect(result.width).toBe(320);
        expect(result.height).toBe(280);
        expect(result.thumbnailUrl).toBe('blob:https://app/source-thumb');
        expect((result.settings as Record<string, unknown>)._expandPending).toBe(true);
        expect((result.settings as Record<string, unknown>)._expandTaskStartTime).toBe(1234);
        expect((result.settings as Record<string, unknown>)._auxPendingPlaceholderUrl).toBeTruthy();
        expect((result.settings as Record<string, unknown>)._eraseResultNode).toBe(true);
        expect(result.content).toBe('');
        expect(pickAuxGenerationOverlaySrc(result, source.thumbnailUrl)).toBe(source.thumbnailUrl);
        expect(shouldHideAuxPendingSourcePreview(result)).toBe(false);
        expect(
            isAuxImageResultPending({
                ...result,
                _expandPending: undefined,
                _expandTaskStartTime: undefined,
            } as CanvasNode),
        ).toBe(true);
        expect(
            isAuxImageResultPending({
                id: 'src',
                type: 'input-image',
                nodeName: 'Image',
                _expandPending: true,
                _expandTaskStartTime: 1234,
                settings: { _expandPending: true, _expandTaskStartTime: 1234 },
            } as CanvasNode),
        ).toBe(false);
    });

    it('does not treat a history-dropped erase image as an empty result window', () => {
        expect(
            isEraseResultInputImageNode({
                id: 'dropped',
                type: 'input-image',
                nodeName: '智能擦除',
                content: 'https://cdn.example.com/erased.png',
                settings: { mediaType: 'image' },
            } as CanvasNode),
        ).toBe(false);
        expect(
            isEraseResultInputImageNode({
                id: 'empty-named',
                type: 'input-image',
                nodeName: '智能擦除',
                content: '',
                settings: { mediaType: 'image' },
            } as CanvasNode),
        ).toBe(true);
    });

    it('does not seed upstream source preview onto expand pending result windows', () => {
        const source = {
            id: 'src',
            type: 'input-image',
            x: 10,
            y: 20,
            width: 320,
            height: 280,
            content: 'blob:https://app/source',
            thumbnailUrl: 'blob:https://app/source-thumb',
            settings: {
                mediaType: 'image',
                _canvasDisplayPreviewUrl: 'blob:https://app/source-preview',
                imageSize: '1164×1164',
            },
        } as CanvasNode;

        const result = createExpandResultInputImageNode({
            id: 'expand-pending',
            sourceNode: source,
            existingNodes: [source],
            modelId: 'nano-banana-2',
            modelName: 'Nano Banana 2',
            pending: true,
            nodeName: '智能扩图',
            startTime: 1234,
        });

        expect(isExpandResultInputImageNode(result)).toBe(true);
        expect(isAuxImageResultPending(result)).toBe(true);
        expect(shouldHideAuxPendingSourcePreview(result)).toBe(true);
        expect(result.content).toBe('');
        expect(result.thumbnailUrl).toBeFalsy();
        expect((result.settings as Record<string, unknown>)._auxPendingPlaceholderUrl).toBeUndefined();
        expect((result.settings as Record<string, unknown>)._canvasDisplayPreviewUrl).toBeUndefined();
        expect((result.settings as Record<string, unknown>).blockUpstreamPassthrough).toBe(true);
        expect(pickAuxGenerationOverlaySrc(result, source.thumbnailUrl)).toBeUndefined();
        expect(result.width).toBe(250);
        expect(result.height).toBe(250);
    });

    it('shows the remote expand result immediately and clears pending overlay flags', () => {
        const pending = {
            id: 'expand-1',
            type: 'input-image',
            nodeName: '智能扩图',
            content: '',
            _expandPending: true,
            _expandTaskStartTime: 1,
            settings: {
                _expandResultNode: true,
                _expandPending: true,
                _expandTaskStartTime: 1,
            },
        } as CanvasNode;
        const next = applyExpandRemoteResultPreview(pending, 'https://cdn.example.com/out.png', {
            expandModelName: 'Nano Banana 2',
        });
        expect(next.content).toBe('https://cdn.example.com/out.png');
        expect(isAuxImageResultPending(next)).toBe(false);
        expect((next.settings as Record<string, unknown>)._expandPending).toBeUndefined();
        expect((next.settings as Record<string, unknown>)._expandResultNode).toBe(true);
    });
});
