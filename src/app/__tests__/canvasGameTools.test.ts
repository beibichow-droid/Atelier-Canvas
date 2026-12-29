import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { EditImageRunner } from '../generation/editImage/editImageExecution';
import { canvasGameCatalog, describeCanvasGameTool, generateCanvasGameImage } from '../canvasAgent/canvasGameTools';
import { renderStarter } from '../../features/starterCharacter/starterCharacter.worker';
import { renderFreeSequence } from '../../features/freeSequence/freeSequence.worker';

const config = { id: 'pixel-model', type: 'Image', modelName: 'pixel', ratios: ['1:1'], resolutions: ['1K', '2K'], key: 'secret-model-key' };
const state = { nodes: [{ id: 'hero', type: 'input-image' }], visibleModels: [{ id: config.id, type: 'Image' }] } as SafeCanvasAgentState;
const stored = new Map<string, Blob>();
vi.mock('../../utils/historyLocalAssetResolve', () => ({}));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: { getConfigsByType: () => [config], getResolvedModelBaseUrl: () => '' } }));
vi.mock('../../utils/paintToolModelIds', () => ({ buildEditImageConfigList: (list: unknown[]) => list }));
vi.mock('../../features/imageMatte/imageMatteRuntime', () => ({
    matteOriginalBlob: async (media: { url: string }) => (await fetch(media.url)).blob(),
    storeMatteMedia: async (blob: Blob, _name: string, id: string) => { stored.set(id, blob); return { url: '', assetId: id }; },
}));
vi.mock('../../features/localEdit/localEditRuntime', () => ({
    localMediaUrl: async ({ assetId }: { assetId: string }) => 'blob:' + assetId,
    localImageBlob: async (canvas: ReturnType<typeof createCanvas>) => new Blob([await canvas.encode('png')], { type: 'image/png' }),
    loadLocalImage: async ({ url }: { url: string }) => {
        if (!url.startsWith('data:')) return createCanvas(256, 256);
        const image = await loadImage(url), canvas = createCanvas(image.width, image.height);
        canvas.getContext('2d').drawImage(image, 0, 0);
        return canvas;
    },
}));
vi.mock('../../features/starterCharacter/starterCharacterRuntime', async original => ({
    ...await original<typeof import('../../features/starterCharacter/starterCharacterRuntime')>(),
    starterWorker: (input: Parameters<typeof renderStarter>[0]) => renderStarter(input),
}));
vi.mock('../../features/freeSequence/freeSequenceRuntime', async original => ({
    ...await original<typeof import('../../features/freeSequence/freeSequenceRuntime')>(),
    processFreeSequence: (input: Parameters<typeof renderFreeSequence>[0]) => renderFreeSequence(input),
}));

function fixture(grid = 1) {
    const canvas = createCanvas(128 * grid, 128 * grid), ctx = canvas.getContext('2d');
    ctx.fillStyle = '#00ff00'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#d52f50';
    for (let i = 0; i < grid * grid; i++) ctx.fillRect(i % grid * 128 + 30 + i, Math.floor(i / grid) * 128 + 18, 40, 80);
    return canvas.toDataURL('image/png');
}

beforeEach(() => {
    stored.clear();
    vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { href: 'https://app/' } }));
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal('ImageData', ImageData);
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
    vi.stubGlobal('OffscreenCanvas', function (w: number, h: number) {
        const canvas = createCanvas(w, h);
        return Object.assign(canvas, { convertToBlob: async () => new Blob([await canvas.encode('png')], { type: 'image/png' }) });
    });
});
afterEach(() => vi.unstubAllGlobals());

describe('canvas game tools', () => {
    it('publishes the game catalog, scoped examples and only three runnable tools', async () => {
        expect(canvasGameCatalog.tools.filter(t => t.runnable).map(t => t.id)).toEqual(['starter-character', 'pixel-character', 'free-sequence']);
        expect(canvasGameCatalog.tools.find(t => t.id === 'terrain-editor')?.runnable).toBe(false);
        const definition = await describeCanvasGameTool('free-sequence');
        expect(definition.parameters.properties).not.toHaveProperty('source');
        expect(definition.example).toHaveProperty('sourceNodeId');
        expect(definition.defaults).toMatchObject({ duration: 2, cellSize: 128 });
        expect(definition.knowledge.join('')).toContain('每秒6');
        expect(definition.examplePrompt).toContain('12 帧');
        expect((await describeCanvasGameTool('pixel-character')).examplePrompt).toContain('8 列');
        expect((await describeCanvasGameTool('starter-character')).examplePrompt).toContain('穿蓝色斗篷的信使');
    });
    it('uses real pixel processing and chains a character into a source-guided sequence and a preset sheet', async () => {
        const run = vi.fn<EditImageRunner>().mockResolvedValueOnce([fixture()]).mockResolvedValueOnce([fixture(4)]).mockResolvedValueOnce([fixture(8)]);
        const read = vi.fn(async () => ({ data: Buffer.from(await [...stored.values()][0].arrayBuffer()).toString('base64'), mimeType: 'image/png' }));
        const generate = (toolId: string, parameters: object, sourceNodeId?: string) =>
            generateCanvasGameImage({ toolId, model: config.id, parameters, ...(sourceNodeId ? { sourceNodeId } : {}) }, state, read, run, () => {});
        const hero = await generate('starter-character', { description: '信使', size: 48 });
        expect(hero.info).toMatchObject({ width: 24, height: 48, resolution: '1K' });
        expect(read).not.toHaveBeenCalled();
        const sequence = await generate('free-sequence', { description: '向右小跑', post: { every: 2, columns: 3 } }, 'hero');
        expect(read).toHaveBeenCalledWith('hero', 0);
        expect(run.mock.calls[1][1]).toContain('12 帧');
        expect(run.mock.calls[1][5]?.refImages).toHaveLength(1);
        expect(sequence.info).toMatchObject({ width: 384, height: 256, resolution: '2K', details: { count: 6, duration: 2 } });
        const atlas = await loadImage(Buffer.from(await stored.get(sequence.assetId!)!.arrayBuffer()));
        const ctx = createCanvas(384, 256).getContext('2d');
        ctx.drawImage(atlas, 0, 0);
        expect(ctx.getImageData(0, 0, 1, 1).data[3]).toBe(0);
        expect(ctx.getImageData(48, 48, 1, 1).data[3]).toBe(255);
        const { cells } = sequence.info.details as { cells: { delayMs: number }[] };
        expect(cells.reduce((sum, frame) => sum + frame.delayMs, 0)).toBe(2000);
        const preset = await generate('pixel-character', {}, 'hero');
        expect(preset.info).toMatchObject({ width: 256, height: 256, details: { count: 32, columns: 8 } });
        expect(run).toHaveBeenCalledTimes(3);
        expect(stored.size).toBe(3);
        expect(JSON.stringify(sequence.info)).not.toMatch(/secret-model-key|base64|blob:/);
    });
    it('stops before billing when permission is revoked and redacts a failed provider response', async () => {
        const input = { toolId: 'starter-character', model: config.id, parameters: { description: '信使' } };
        const run = vi.fn<EditImageRunner>().mockRejectedValue(new Error('failure ' + config.key));
        await expect(generateCanvasGameImage(input, state, vi.fn(), run, () => { throw new Error('permission_denied'); }))
            .rejects.toThrow('permission_denied');
        expect(run).not.toHaveBeenCalled();
        await expect(generateCanvasGameImage(input, state, vi.fn(), run, () => {})).rejects.toThrow('failure ***');
        expect(run).toHaveBeenCalledOnce();
        expect(stored.size).toBe(0);
    });
    it.each([
        { toolId: 'terrain-editor' }, { parameters: { size: 30 } }, { parameters: { source: 1 } },
        { parameters: { color: 'green' } }, { parameters: { url: 'https://example.com' } }, { model: 'hidden' },
        { sourceNodeId: 'another-project' }, { resolution: '8K' }, { toolId: 'free-sequence' },
        { toolId: 'free-sequence', sourceNodeId: 'hero', parameters: { description: '跑', post: { every: 0 } } },
    ])('rejects unsupported requests before reading pixels or billing %j', async input => {
        const read = vi.fn(), run = vi.fn();
        await expect(generateCanvasGameImage({ model: config.id, toolId: 'starter-character', parameters: { description: '信使' }, ...input },
            state, read, run, () => {})).rejects.toThrow();
        expect(read).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
    });
});
