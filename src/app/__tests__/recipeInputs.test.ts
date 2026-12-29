import { describe, expect, it, vi } from 'vitest';
import { importRecipeExternalInputs } from '../productionRecipe/recipeExternalInputs';
import { importRecipeTriggerInputs } from '../productionRecipe/recipeTriggerInputs';
import { productionExternalInputMime, productionExternalInputName, recipeInputPosition } from '../productionRecipe/recipeImportPolicy';
import type { RecipeImportRequest } from '../productionRecipe/recipeImportTypes';
import { recipeTestRuntime } from './recipeExecutionTestRuntime';

function setup(kind: 'text' | 'image' | 'audio' = 'image') {
    const s = recipeTestRuntime();
    s.recipe.slots.unshift({ id: 'in', role: 'input', kind, label: '素材', required: true });
    const request: RecipeImportRequest = { recipe: s.recipe, bindings: {}, consumedFiles: [], detail: {}, runtime: s.runtime.imports };
    return { ...s, request };
}
describe('recipe input import boundaries', () => {
    it('preserves direct text, name, world coordinates and source metadata without mutating supplied bindings', async () => {
        const s = setup('text');
        s.request.bindings = { existing: 'keep' };
        s.request.detail.externalInputs = [{ slotId: 'in', text: '测试文案', name: '文案.txt', source: 'api' }];
        await importRecipeExternalInputs(s.request);
        expect(s.state.nodes[0]).toMatchObject({ nodeName: '文案', type: 'text-node', x: 320, y: 140,
            width: 320, height: 400, content: '测试文案', prompt: '测试文案',
            settings: { text: '测试文案', textNodeComposerOpen: false, _productionExternalSource: 'api' } });
        expect(s.request.bindings).toEqual({ existing: 'keep', in: s.state.nodes[0].id });
    });
    it('downloads text with the 30s budget and truncates loaded text to 100,000 characters', async () => {
        const s = setup('text');
        s.request.detail.externalInputs = [{ slotId: 'in', url: 'https://example.test/copy.txt' }];
        vi.mocked(s.runtime.imports.download).mockResolvedValue(new Blob(['x'.repeat(100_100)]));
        await importRecipeExternalInputs(s.request);
        expect(s.runtime.imports.download).toHaveBeenCalledWith('https://example.test/copy.txt', 30_000);
        expect(s.state.nodes[0].content).toHaveLength(100_000);
    });
    it('retains local media file paths, MIME type, positions and the existing media importer', async () => {
        const s = setup('audio');
        s.request.detail.externalInputs = [{ slotId: 'in', kind: 'audio', filePath: 'D:/test/voice.wav' }];
        await importRecipeExternalInputs(s.request);
        const [file, x, y] = vi.mocked(s.runtime.imports.importMedia).mock.calls[0];
        expect(file).toMatchObject({ name: 'voice.wav', type: 'audio/wav', path: 'D:/test/voice.wav' });
        expect([x, y]).toEqual([320, 140]);
        expect(s.runtime.imports.download).not.toHaveBeenCalled();
        expect(s.request.bindings.in).toBe('media-1');
    });
    it.each([
        { slotId: 'missing', text: 'text' },
        { slotId: 'in' },
        { slotId: 'in', text: ' ' },
    ])('rejects invalid input %j without creating nodes', async (input) => {
        const s = setup();
        s.request.detail.externalInputs = [input];
        await expect(importRecipeExternalInputs(s.request)).rejects.toThrow();
        expect(s.state.nodes).toEqual([]);
    });
    it.each([0, 120 * 1024 * 1024 + 1])('rejects media size %s before importer execution', async (size) => {
        const s = setup();
        s.request.detail.externalInputs = [{ slotId: 'in', url: 'https://example.test/image.png' }];
        const blob = new Blob(['x']);
        Object.defineProperty(blob, 'size', { value: size });
        vi.mocked(s.runtime.imports.download).mockResolvedValue(blob);
        await expect(importRecipeExternalInputs(s.request)).rejects.toThrow();
        expect(s.runtime.imports.importMedia).not.toHaveBeenCalled();
    });
    it('rejects downloaded text over 2MB before reading the body', async () => {
        const s = setup('text');
        s.request.detail.externalInputs = [{ slotId: 'in', url: 'https://example.test/copy.txt' }];
        const blob = new Blob(['x']);
        Object.defineProperty(blob, 'size', { value: 2 * 1024 * 1024 + 1 });
        vi.mocked(s.runtime.imports.download).mockResolvedValue(blob);
        await expect(importRecipeExternalInputs(s.request)).rejects.toThrow('2MB');
        expect(s.state.nodes).toEqual([]);
    });
    it('does not commit downloaded input after its document lease expires', async () => {
        const s = setup();
        s.request.detail.externalInputs = [{ slotId: 'in', url: 'https://example.test/image.png' }];
        vi.mocked(s.runtime.imports.download).mockImplementation(async () => {
            s.state.current = false;
            return new Blob(['x']);
        });
        await expect(importRecipeExternalInputs(s.request)).rejects.toThrow('project changed');
        expect(s.runtime.imports.importMedia).not.toHaveBeenCalled();
        expect(s.request.bindings).toEqual({});
    });
    it('matches watched text files and reports only successfully imported file names', async () => {
        const s = setup('text');
        s.recipe.slots.push({ id: 'other', role: 'input', kind: 'text', required: true, label: '其他' });
        s.request.detail.triggerFiles = { folderPath: 'D:/watch',
            files: [{ name: '素材.txt', kind: 'text', absolutePath: 'D:/watch/素材.txt' },
                { name: '其他.txt', kind: 'text', absolutePath: 'D:/watch/其他.txt' }] };
        vi.mocked(s.runtime.imports.readTriggerText).mockResolvedValueOnce({ content: '第一项' })
            .mockRejectedValueOnce(new Error('read failed'));
        await expect(importRecipeTriggerInputs(s.request)).rejects.toThrow('read failed');
        expect(s.request.consumedFiles).toEqual(['素材.txt']);
        expect(s.request.bindings.in).toBe('import-1');
        expect(s.state.nodes[0]).toMatchObject({ settings: { _productionTriggerFile: '素材.txt' } });
    });
    it('imports a matched watched image and leaves unrelated files unconsumed', async () => {
        const s = setup();
        s.request.detail.triggerFiles = { folderPath: 'D:/watch', files: [
            { name: '素材.webp', kind: 'image', absolutePath: 'D:/watch/素材.webp' },
            { name: 'later.png', kind: 'image', absolutePath: 'D:/watch/later.png' },
        ] };
        await importRecipeTriggerInputs(s.request);
        expect(s.request.consumedFiles).toEqual(['素材.webp']);
        expect(vi.mocked(s.runtime.imports.importMedia).mock.calls[0][0])
            .toMatchObject({ type: 'image/webp', path: 'D:/watch/素材.webp' });
    });
    it('does not import a partial folder match when required slots are missing', async () => {
        const s = setup('audio');
        s.request.detail.triggerFiles = { folderPath: 'D:/watch',
            files: [{ name: 'x.png', kind: 'image', absolutePath: 'D:/watch/x.png' }] };
        await expect(importRecipeTriggerInputs(s.request)).rejects.toThrow('仍缺少');
        expect(s.runtime.imports.readFile).not.toHaveBeenCalled();
        expect(s.request.consumedFiles).toEqual([]);
    });
    it('stops a watched text commit if project changes during file I/O', async () => {
        const s = setup('text');
        s.request.detail.triggerFiles = { folderPath: 'D:/watch',
            files: [{ name: '素材.txt', kind: 'text', absolutePath: 'D:/watch/素材.txt' }] };
        vi.mocked(s.runtime.imports.readTriggerText).mockImplementation(async () => {
            s.state.current = false; return { content: 'stale' };
        });
        await expect(importRecipeTriggerInputs(s.request)).rejects.toThrow('project changed');
        expect(s.state.nodes).toEqual([]);
        expect(s.request.consumedFiles).toEqual([]);
    });
    it('keeps MIME/name fallbacks and the three-column world-space layout', () => {
        expect(productionExternalInputName({ slotId: 's', url: 'https://example.test/a%20b.png?token=not-saved' }, 0)).toBe('a b.png');
        expect(productionExternalInputName({ slotId: 's' }, 1)).toBe('外部素材-2');
        expect(productionExternalInputMime({ kind: 'video' }, 'a.webm')).toBe('video/webm');
        expect(productionExternalInputMime({ kind: 'audio' }, 'a.opus')).toBe('audio/ogg');
        expect(productionExternalInputMime({ kind: 'image' }, 'a.avif', 'image/png')).toBe('image/png');
        expect(recipeInputPosition({ x: 500, y: 300 }, 3)).toEqual({ x: 320, y: 440 });
    });
});
