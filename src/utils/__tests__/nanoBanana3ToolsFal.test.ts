import { describe, expect, it } from 'vitest';
import {
    buildNb3LayerDecompositionInput,
    buildNb3SegmentInput,
    clampNb3LayerCount,
    parseNb3SegmentObjects,
} from '../nanoBanana3ToolsFal';
import { buildLayerSplitFalPayload, layerSplitFalPath, normalizeLayerSplitChannel, isLayerSplitFalChannel } from '../layerSplit';
import { normalizeRembgProvider, rembgNodeTitle } from '../rembgProvider';

describe('nanoBanana3ToolsFal', () => {
    it('parses object lists', () => {
        expect(parseNb3SegmentObjects('人物，包; 猫\n')).toEqual(['人物', '包', '猫']);
        expect(parseNb3SegmentObjects('')).toEqual([]);
    });

    it('builds segment body with objects or fallback prompt', () => {
        expect(buildNb3SegmentInput({ imageUrl: 'u', objects: ['a', 'b'] })).toEqual({
            image_url: 'u', placement: 'original', resolution: '2K', safety_tolerance: '4',
            thinking_level: 'high', sync_mode: false, objects: ['a', 'b'],
        });
        const plain = buildNb3SegmentInput({ imageUrl: 'u', placement: 'centered', resolution: '8k' });
        expect(plain).toMatchObject({ placement: 'centered', resolution: '8K', thinking_level: 'medium' });
        expect(typeof plain.prompt).toBe('string');
        expect(plain.objects).toBeUndefined();
    });

    it('builds layer decomposition body', () => {
        expect(clampNb3LayerCount(9)).toBe(6);
        expect(clampNb3LayerCount(1)).toBe(3);
        expect(buildNb3LayerDecompositionInput({ imageUrl: 'u', prompt: ' 不要文字 ' })).toEqual({
            image_url: 'u', num_layers: 4, resolution: '2K', safety_tolerance: '4',
            thinking_level: 'high', aspect_ratio: 'auto', sync_mode: false, prompt: '不要文字',
        });
    });

    it('wires the layer split channel and cutout provider', () => {
        expect(normalizeLayerSplitChannel('nb3')).toBe('nb3');
        expect(isLayerSplitFalChannel('nb3')).toBe(true);
        expect(layerSplitFalPath('nb3')).toBe('google/nano-banana-3/layer-decomposition');
        expect(buildLayerSplitFalPayload('nb3', '', 'u')).toMatchObject({ image_url: 'u', num_layers: 4 });
        expect(normalizeRembgProvider('nb3-segment')).toBe('nb3-segment');
        expect(rembgNodeTitle('nb3-segment')).toBe('指定对象抠图');
    });
});
