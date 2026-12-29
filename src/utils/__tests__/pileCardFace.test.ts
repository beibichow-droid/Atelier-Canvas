import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { pileDisplaySize, resolvePileCardModel } from '../pileCardFace';

function node(partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode {
    return {
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        content: '',
        ...partial,
    } as CanvasNode;
}

describe('pileCardFace', () => {
    it('caps text nodes to 320 like Qiaodoumayi displaySize', () => {
        expect(pileDisplaySize(node({ id: 't', type: 'text-node', width: 800, height: 600 }))).toEqual({
            width: 320,
            height: 240,
        });
        expect(pileDisplaySize(node({ id: 'g', type: 'gen-image', width: 800, height: 600 }))).toEqual({
            width: 800,
            height: 600,
        });
    });

    it('renders text, audio and image faces instead of a blank placeholder', () => {
        expect(resolvePileCardModel(node({ id: 't', type: 'text-node', content: '一段正文' }))).toEqual({
            kind: 'text',
            thumbUrl: '',
            text: '一段正文',
        });
        expect(resolvePileCardModel(node({ id: 'a', type: 'gen-speech', nodeName: '旁白' }))).toMatchObject({
            kind: 'audio',
            text: '旁白',
        });
        expect(resolvePileCardModel(node({ id: 'o', type: 'custom-agent', nodeName: 'Agent' }))).toMatchObject({
            kind: 'other',
            text: 'Agent',
        });
    });
});
