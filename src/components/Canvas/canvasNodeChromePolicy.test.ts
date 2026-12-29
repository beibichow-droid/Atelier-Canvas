import { expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    hidesInputConnectorDot,
    hidesOutputConnector,
    hidesSideConnectorsForNode,
    isStandaloneCanvasNode,
} from './canvasNodeChromePolicy';
import { isGenMusicPreviewOverlay, isGenSpeechPreviewOverlay, isTextNodePassiveTextarea } from './canvasNodeWrapperHitTest';

it('hides the input connector dot on tool-like nodes but keeps output chrome available', () => {
    expect(hidesInputConnectorDot('text-node')).toBe(true);
    expect(hidesInputConnectorDot('gen-music')).toBe(true);
    expect(hidesInputConnectorDot('gen-speech')).toBe(true);
    expect(hidesInputConnectorDot('gen-image')).toBe(false);
    expect(isStandaloneCanvasNode('director-3d')).toBe(true);
    expect(isStandaloneCanvasNode('video-timeline')).toBe(true);
    expect(isStandaloneCanvasNode('gen-image')).toBe(false);
    expect(hidesOutputConnector('gen-3d')).toBe(true);
    expect(hidesOutputConnector('gen-image')).toBe(false);
    expect(hidesOutputConnector('director-3d')).toBe(true);
});

it('hides left and right plus connectors only while multi-result compact gallery is expanded', () => {
    const versions = ['a', 'b'].map((id) => ({
        id,
        mediaType: 'image',
        content: `https://example.com/${id}.png`,
    }));
    const makeNode = (overrides: Partial<CanvasNode> = {}): CanvasNode =>
        ({
            id: 'gen-1',
            type: 'gen-image',
            x: 0,
            y: 0,
            width: 320,
            height: 240,
            content: versions[0].content,
            settings: {
                compactImageWidget: true,
                compactResultsExpanded: true,
                generationVersions: versions,
            },
            ...overrides,
        }) as CanvasNode;

    expect(hidesSideConnectorsForNode(makeNode())).toBe(true);
    expect(hidesSideConnectorsForNode(makeNode({ type: 'gen-video' }))).toBe(true);
    expect(
        hidesSideConnectorsForNode(
            makeNode({
                settings: {
                    compactImageWidget: true,
                    compactResultsExpanded: false,
                    generationVersions: versions,
                },
            }),
        ),
    ).toBe(false);
    expect(
        hidesSideConnectorsForNode(
            makeNode({
                settings: {
                    compactImageWidget: true,
                    compactResultsExpanded: true,
                    generationVersions: [versions[0]],
                },
            }),
        ),
    ).toBe(false);
    expect(
        hidesSideConnectorsForNode(
            makeNode({
                settings: {
                    compactImageWidget: false,
                    compactResultsExpanded: true,
                    generationVersions: versions,
                },
            }),
        ),
    ).toBe(false);
    expect(hidesSideConnectorsForNode(makeNode({ type: 'input-image' }))).toBe(false);
});

it('routes speech/music preview overlays and passive textareas to drag instead of edit', () => {
    const closest = (attr: string) =>
        ({
            closest(selector: string) {
                return selector.includes(attr) ? this : null;
            },
        }) as HTMLElement;

    expect(isGenSpeechPreviewOverlay(closest('data-gen-speech-preview-overlay'), 'gen-speech')).toBe(true);
    expect(isGenSpeechPreviewOverlay(closest('data-gen-speech-preview-overlay'), 'gen-music')).toBe(false);
    expect(isGenMusicPreviewOverlay(closest('data-gen-music-preview-overlay'), 'gen-music')).toBe(true);
    expect(isTextNodePassiveTextarea(closest('data-text-node-drag-overlay'), 'text-node')).toBe(true);
    expect(isTextNodePassiveTextarea(closest('data-text-node-drag-overlay'), 'gen-image')).toBe(false);
});
