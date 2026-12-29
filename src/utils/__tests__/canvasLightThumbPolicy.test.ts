import { describe, expect, it } from 'vitest';
import {
    isLightThumbBoxSelectCandidate,
    isFullMediaEditorShellCandidate,
    isGenImageDragLiteShellCandidate,
    isStillImageDragLiteShellCandidate,
    isVideoNodeDragLiteShellCandidate,
    resolveFullMediaEditorPresentation,
    shouldBeginNodeDrag,
    shouldSwapMountedEditorForDragLiteShell,
    shouldUseCanvasLightThumb,
} from '../canvasLightThumbPolicy';

const generatingNode = {
    id: 'g1',
    type: 'gen-image',
    isGenerating: true,
};

describe('canvasLightThumbPolicy generating', () => {
    it('allows unselected generating nodes to use light thumb', () => {
        expect(shouldUseCanvasLightThumb('medium', generatingNode, null)).toBe(true);
        expect(shouldUseCanvasLightThumb('low', generatingNode, null)).toBe(true);
    });

    it('keeps selected generating nodes on full shell', () => {
        expect(shouldUseCanvasLightThumb('medium', generatingNode, 'g1')).toBe(false);
    });

    it('keeps an expanded result gallery on full shell after deselect', () => {
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    ...generatingNode,
                    settings: { compactResultsExpanded: true },
                },
                null,
            ),
        ).toBe(false);
    });

    it('drops a dragged multi-image node back to light thumb', () => {
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    ...generatingNode,
                    settings: { compactResultsExpanded: true },
                },
                'g1',
                true,
            ),
        ).toBe(true);
    });

    it('keeps gif / video-to-gif upload nodes on full shell', () => {
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    id: 'gif-1',
                    type: 'input-image',
                    settings: { source: 'video_to_gif', animatedImage: true },
                },
                null,
            ),
        ).toBe(false);
    });

    it('keeps tool/expand generating nodes on full shell', () => {
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                { ...generatingNode, settings: { editImageToolActive: true } },
                null,
            ),
        ).toBe(false);
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                { ...generatingNode, settings: { _expandSourceHidden: true } },
                null,
            ),
        ).toBe(false);
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    id: 'src-1',
                    type: 'input-image',
                    settings: { eraserToolActive: true },
                },
                null,
            ),
        ).toBe(false);
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    id: 'relight-1',
                    type: 'input-image',
                    settings: { relightToolActive: true },
                },
                null,
            ),
        ).toBe(false);
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    id: 'erase-pending',
                    type: 'input-image',
                    settings: { _expandPending: true, _eraseResultNode: true },
                },
                null,
            ),
        ).toBe(false);
    });

    it('drops box-selected preview grids to light thumb instead of decoding the whole board', () => {
        expect(isLightThumbBoxSelectCandidate('preview')).toBe(true);
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    id: 'preview-1',
                    type: 'preview',
                    previewMjImages: ['a', 'b', 'c'],
                },
                'preview-1',
                true,
            ),
        ).toBe(true);
        expect(
            shouldUseCanvasLightThumb(
                'medium',
                {
                    id: 'preview-1',
                    type: 'preview',
                    previewMjImages: ['a', 'b', 'c'],
                },
                'preview-1',
            ),
        ).toBe(false);
    });

    it('forces a dragged video node onto light thumb even at high quality', () => {
        expect(isVideoNodeDragLiteShellCandidate({ type: 'gen-video' })).toBe(true);
        expect(isVideoNodeDragLiteShellCandidate({ type: 'video-input' })).toBe(true);
        expect(
            isVideoNodeDragLiteShellCandidate({
                type: 'input-image',
                settings: { mediaType: 'video' },
            }),
        ).toBe(true);
        expect(isVideoNodeDragLiteShellCandidate({ type: 'gen-image' })).toBe(false);
        expect(isVideoNodeDragLiteShellCandidate({ type: 'input-image' })).toBe(false);
        expect(isStillImageDragLiteShellCandidate({ type: 'input-image' })).toBe(true);
        expect(
            isStillImageDragLiteShellCandidate({
                type: 'input-image',
                settings: { mediaType: 'video' },
            }),
        ).toBe(false);
        // 音频与静图一样可走拖动轻壳 / 点选 defer（不再排除 audio）
        expect(
            isStillImageDragLiteShellCandidate({
                type: 'input-image',
                settings: { mediaType: 'audio' },
            }),
        ).toBe(true);
        expect(isStillImageDragLiteShellCandidate({ type: 'gen-image' })).toBe(false);
        expect(isGenImageDragLiteShellCandidate({ type: 'gen-image' })).toBe(true);
        expect(isGenImageDragLiteShellCandidate({ type: 'gen-video' })).toBe(false);
        expect(isGenImageDragLiteShellCandidate({ type: 'text-node' })).toBe(false);
        expect(
            shouldUseCanvasLightThumb('high', { id: 'img', type: 'input-image' }, 'img', true),
        ).toBe(true);
        expect(
            shouldUseCanvasLightThumb('high', { id: 'v1', type: 'gen-video' }, 'v1', true),
        ).toBe(true);
        expect(
            shouldUseCanvasLightThumb(
                'high',
                { id: 'v2', type: 'input-image', settings: { mediaType: 'video' } },
                'v2',
                true,
            ),
        ).toBe(true);
    });

    it('does not start a node drag until the pointer leaves the click slop', () => {
        expect(shouldBeginNodeDrag(3, 4)).toBe(false);
        expect(shouldBeginNodeDrag(8, 0)).toBe(true);
        expect(shouldBeginNodeDrag(0, -8)).toBe(true);
    });

    it('keeps an already mounted editor during drag and defers the first mount', () => {
        expect(shouldSwapMountedEditorForDragLiteShell(true, true, true)).toBe(false);
        expect(shouldSwapMountedEditorForDragLiteShell(true, true, false)).toBe(true);
        expect(shouldSwapMountedEditorForDragLiteShell(false, true, false)).toBe(false);
        expect(
            resolveFullMediaEditorPresentation({
                editorInFocus: true,
                isBoxSelectMulti: false,
                dragSwapsToLightShell: false,
                latched: false,
            }),
        ).toBe('defer');
        expect(
            resolveFullMediaEditorPresentation({
                editorInFocus: true,
                isBoxSelectMulti: false,
                dragSwapsToLightShell: false,
                latched: true,
            }),
        ).toBe('mount');
        expect(
            resolveFullMediaEditorPresentation({
                editorInFocus: true,
                isBoxSelectMulti: false,
                dragSwapsToLightShell: true,
                latched: true,
            }),
        ).toBe('light');
    });

    it('marks light-thumb media types and video-input as full-editor shell candidates', () => {
        expect(isFullMediaEditorShellCandidate({ type: 'input-image' })).toBe(true);
        expect(isFullMediaEditorShellCandidate({ type: 'gen-image' })).toBe(true);
        expect(isFullMediaEditorShellCandidate({ type: 'gen-video' })).toBe(true);
        expect(isFullMediaEditorShellCandidate({ type: 'video-input' })).toBe(true);
        expect(isFullMediaEditorShellCandidate({ type: 'preview' })).toBe(true);
        expect(isFullMediaEditorShellCandidate({ type: 'fal-rembg' })).toBe(true);
        expect(isFullMediaEditorShellCandidate({ type: 'text-node' })).toBe(false);
        expect(isFullMediaEditorShellCandidate({ type: 'custom-agent' })).toBe(false);
    });
});
