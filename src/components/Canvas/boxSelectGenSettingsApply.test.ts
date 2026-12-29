import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import {
    buildChatModelPatch,
    buildGenAspectPatch,
    buildGenKeyPatch,
    buildGenModelPatch,
    buildGenRatioPatch,
    buildGenResolutionPatch,
    isBoxSelectGenNode,
    isChatBoxSelectKind,
    listBatchAspectRatios,
    listBatchResolutions,
    readBatchAspectRatio,
    readChatModelId,
    sharedField,
} from './boxSelectGenSettingsApply';

function node(partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode {
    return { x: 0, y: 0, width: 320, height: 180, ...partial };
}

describe('box select gen settings', () => {
    it('shares a field only when every selected node matches', () => {
        const nodes = [
            node({ id: 'a', type: 'gen-image', settings: { model: 'nano' } }),
            node({ id: 'b', type: 'gen-image', settings: { model: 'nano' } }),
        ];
        expect(sharedField(nodes, (item) => String(item.settings?.model || ''))).toBe('nano');
        nodes[1] = node({ id: 'b', type: 'gen-image', settings: { model: 'other' } });
        expect(sharedField(nodes, (item) => String(item.settings?.model || ''))).toBeNull();
    });

    it('builds model, ratio, and key patches for painting nodes', () => {
        const target = node({
            id: 'a',
            type: 'gen-image',
            settings: { model: 'old', ratio: '1:1' },
        });
        const modelPatch = buildGenModelPatch(target, 'not-a-real-model');
        expect(modelPatch.settings?.model).toBe('not-a-real-model');
        expect(modelPatch.settings?.ratio).toBe('1:1');

        const ratioPatch = buildGenRatioPatch(
            node({ id: 'a', type: 'gen-image', settings: { model: 'not-a-real-model', ratio: '1:1' } }),
            '16:9',
        );
        expect(ratioPatch.settings?.ratio).toBe('16:9');
        expect(buildGenKeyPatch('default').settings?.platformGroup).toBe('default');
    });

    it('shows GPT Image sizes as aspect ratio plus 1K/2K, not pixel dimensions', () => {
        const target = node({
            id: 'gpt',
            type: 'gen-image',
            settings: { model: 'gpt-image-2', ratio: '2560x1440', gptImage2AspectRatio: '16:9', gptImage2Resolution: '2k' },
        });
        expect(listBatchAspectRatios('gpt-image-2')).toContain('16:9');
        expect(listBatchAspectRatios('gpt-image-2')).not.toContain('2560x1440');
        expect(readBatchAspectRatio(target)).toBe('16:9');
        expect(listBatchResolutions('gpt-image-2', 'gen-image').map((item) => item.label)).toEqual(['Auto', '1K', '2K', '4K']);

        const aspect = buildGenAspectPatch(target, '1:1');
        expect(aspect.settings?.gptImage2AspectRatio).toBe('1:1');
        expect(aspect.settings?.ratio).not.toBe('2560x1440');

        const resolution = buildGenResolutionPatch(target, '1k');
        expect(resolution.settings?.gptImage2Resolution).toBe('1k');
        expect(String(resolution.settings?.ratio || '')).not.toBe('2560x1440');
    });

    it('reads and patches chat models for text and agent nodes', () => {
        expect(isBoxSelectGenNode(node({ id: 't', type: 'text-node' }))).toBe(true);
        expect(isBoxSelectGenNode(node({ id: 'a', type: 'custom-agent' }))).toBe(true);
        expect(isChatBoxSelectKind('text-node')).toBe(true);
        expect(isChatBoxSelectKind('gen-image')).toBe(false);

        const text = node({ id: 't', type: 'text-node', settings: { textNodeChatModel: 'gemini-3.1-pro', platformGroup: 'old' } });
        const agent = node({ id: 'a', type: 'custom-agent', settings: { modelStage1: 'gemini-3.1-pro' } });
        expect(readChatModelId(text)).toBe('gemini-3.1-pro');
        expect(readChatModelId(agent)).toBe('gemini-3.1-pro');
        expect(sharedField([text, agent], readChatModelId)).toBe('gemini-3.1-pro');

        expect(buildChatModelPatch(text, 'gpt-5.5').settings).toEqual({
            textNodeChatModel: 'gpt-5.5',
            platformGroup: PLATFORM_GROUP_AUTO,
        });
        expect(buildChatModelPatch(agent, 'gpt-5.5').settings).toEqual({
            modelStage1: 'gpt-5.5',
            platformGroup: PLATFORM_GROUP_AUTO,
        });
    });
});
