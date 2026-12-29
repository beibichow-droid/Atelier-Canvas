import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { resolveFramesInputTypeForGenVideo } from '../genVideoFramesConnection';

const videoNode = (id: string): CanvasNode =>
    ({
        id,
        type: 'gen-video',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        settings: { veoFramesMode: true, model: 'veo-3.1-official' },
    }) as CanvasNode;

const source = (id: string, type: CanvasNode['type']): CanvasNode =>
    ({ id, type, x: 0, y: 0, width: 80, height: 80 }) as CanvasNode;

describe('resolveFramesInputTypeForGenVideo', () => {
    it('keeps extra mixed references instead of replacing the first frame', () => {
        const target = videoNode('gen-v');
        target.settings = { model: 'minimax-h3-metaso', veoFramesMode: true, metasoMixedReferences: true };
        const connections: Connection[] = [
            { id: 'c1', from: 'img-a', to: 'gen-v', inputType: 'veo_start' },
            { id: 'c2', from: 'img-b', to: 'gen-v', inputType: 'veo_end' },
        ];
        expect(resolveFramesInputTypeForGenVideo({ targetNode: target, connections, sourceNode: source('img-c', 'input-image') })).toBe('default');
        target.settings.metasoMixedReferences = false;
        expect(resolveFramesInputTypeForGenVideo({ targetNode: target, connections, sourceNode: source('img-c', 'input-image') })).toBe('veo_start');
    });
    it('keeps text and agent sources on default so one prompt can fan out', () => {
        const target = videoNode('gen-v');
        const connections: Connection[] = [];
        expect(
            resolveFramesInputTypeForGenVideo({
                targetNode: target,
                connections,
                preferred: 'default',
                sourceNode: source('text-a', 'text-node'),
            }),
        ).toBe('default');
        expect(
            resolveFramesInputTypeForGenVideo({
                targetNode: target,
                connections,
                preferred: 'default',
                sourceNode: source('agent-a', 'custom-agent'),
            }),
        ).toBe('default');
    });

    it('still routes image sources into start/end frame slots', () => {
        const target = videoNode('gen-v');
        expect(
            resolveFramesInputTypeForGenVideo({
                targetNode: target,
                connections: [],
                preferred: 'default',
                sourceNode: source('img-a', 'input-image'),
            }),
        ).toBe('veo_start');
        expect(
            resolveFramesInputTypeForGenVideo({
                targetNode: target,
                connections: [{ id: 'c1', from: 'img-a', to: 'gen-v', inputType: 'veo_start' }],
                preferred: 'default',
                sourceNode: source('img-b', 'input-image'),
            }),
        ).toBe('veo_end');
    });
});
