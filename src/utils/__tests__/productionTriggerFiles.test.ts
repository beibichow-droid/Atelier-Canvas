import { describe, expect, it } from 'vitest';
import type { ProductionRecipe } from '../productionRecipe';
import { matchProductionTriggerFilesToRecipe } from '../productionTriggerFiles';

function recipe(slots: ProductionRecipe['slots']): ProductionRecipe {
    return {
        schemaVersion: 1,
        id: 'recipe-watch',
        name: '监视模板',
        goal: '自动生产',
        projectId: null,
        slots,
        steps: [],
        output: {
            autoSave: false,
            directory: '',
            fileNameTemplate: '{{recipeName}}_{{date}}_{{index}}',
            collisionPolicy: 'increment',
        },
        currentVersion: 1,
        versions: [{ version: 1, createdAt: 1, summary: '初始版本' }],
        createdAt: 1,
        updatedAt: 1,
    };
}

describe('production trigger file matching', () => {
    it('matches image, text and audio files to their semantic input slots', () => {
        const result = matchProductionTriggerFilesToRecipe(recipe([
            { id: 'main', role: 'input', kind: 'image', label: '商品主图', required: true },
            { id: 'copy', role: 'input', kind: 'text', label: '标题文案', required: true },
            { id: 'voice', role: 'input', kind: 'audio', label: '旁白', required: false },
            { id: 'out', role: 'output', kind: 'video', label: '成片', required: true },
        ]), [
            { name: '标题文案.md', kind: 'text' },
            { name: '旁白.wav', kind: 'audio' },
            { name: '商品主图.png', kind: 'image' },
        ]);
        expect(result.matches.map((item) => [item.slot.id, item.file.name])).toEqual([
            ['main', '商品主图.png'],
            ['copy', '标题文案.md'],
            ['voice', '旁白.wav'],
        ]);
        expect(result.missingRequiredSlots).toEqual([]);
    });

    it('uses existing bound inputs as reusable constants and leaves extra files for the next batch', () => {
        const result = matchProductionTriggerFilesToRecipe(recipe([
            { id: 'main', role: 'input', kind: 'image', label: '产品', required: true },
            { id: 'style', role: 'input', kind: 'image', label: '固定风格', required: true, boundNodeId: 'style-node' },
            { id: 'out', role: 'output', kind: 'image', label: '海报', required: true },
        ]), [
            { name: 'product-a.png', kind: 'image' },
            { name: 'product-b.png', kind: 'image' },
            { name: 'product-c.png', kind: 'image' },
        ]);
        expect(result.missingRequiredSlots).toEqual([]);
        expect(result.matches).toHaveLength(1);
        expect(result.matches[0].slot.id).toBe('main');
        expect(result.remainingFiles.map((file) => file.name)).toEqual(['product-b.png', 'product-c.png']);
    });

    it('waits when an unbound required slot has no compatible file', () => {
        const result = matchProductionTriggerFilesToRecipe(recipe([
            { id: 'main', role: 'input', kind: 'image', label: '主图', required: true },
            { id: 'copy', role: 'input', kind: 'text', label: '文案', required: true },
        ]), [{ name: 'main.png', kind: 'image' }]);
        expect(result.missingRequiredSlots.map((slot) => slot.id)).toEqual(['copy']);
    });
});
