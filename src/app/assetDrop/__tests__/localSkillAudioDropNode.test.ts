import { describe, expect, it } from 'vitest';
import { buildLocalSkillDropNode } from '../assetDropNodes';
import { INPUT_IMAGE_AUDIO_STRIP_SIZE, isInputImageAudioNode } from '../../../utils/inputImageAudioStrip';

describe('workspace audio → canvas', () => {
    it('builds a playable audio strip node centred on the drop point', () => {
        const node = buildLocalSkillDropNode('n1', {
            content: 'blob:audio', mediaType: 'audio', nodeName: '麻衣画布真好用',
            settings: { mediaType: 'audio', musicTitle: '麻衣画布真好用', _assetId: 'localSkillAud_1', audioFormat: 'WAV' },
        }, { x: 1000, y: 500 }, []);
        expect(node.type).toBe('input-image');
        expect(isInputImageAudioNode(node)).toBe(true);
        expect(node.content).toBe('blob:audio');
        expect(node.width).toBe(INPUT_IMAGE_AUDIO_STRIP_SIZE.width);
        expect(node.x + node.width / 2).toBe(1000);
        expect(node).toMatchObject({ _contentAssetId: 'localSkillAud_1', nodeName: '麻衣画布真好用' });
    });
});
