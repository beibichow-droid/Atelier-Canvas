import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import Zip from 'jszip';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HistoryItem } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { STARTER_SIZES, parseStarterDraft, parseStarterRecipe, processStarterPixels, randomStarterDescription, starterProblem, starterPrompt, starterVariantItem, type StarterRecipe } from './starterCharacter';
const mocks = vi.hoisted(() => ({ load: vi.fn(), original: vi.fn() }));
vi.mock('../localEdit/localEditRuntime', () => ({ loadLocalImage: mocks.load }));
vi.mock('../imageMatte/imageMatteRuntime', () => ({ matteOriginalBlob: mocks.original }));
import { generateStarter, runStarterModel, starterWorker } from './starterCharacterRuntime';
import { archiveStarter, renderStarter } from './starterCharacter.worker';

const reference = { url: '', assetId: 'identity-original', thumbnailUrl: 'https://test/identity-thumbnail.png', width: 128, height: 128 };
const draft = (patch = {}) => parseStarterDraft(JSON.stringify({ reference, description: '松绿斗篷的森林信使', ...patch }));
const config = { id: 'alias-model', modelName: 'actual-provider-model', key: 'test-key-not-for-history', enabled: true } as ApiConfig;
const fixture = () => {
    const width = 12, height = 20, data = new Uint8ClampedArray(width * height * 4), pixel = (x: number, y: number, rgba: number[]) => data.set(rgba, (y * width + x) * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixel(x, y, [0, 255, 0, 255]);
    for (let y = 2; y < 18; y++) for (let x = 2; x < 10; x++) pixel(x, y, [210, 65, 40, 255]);
    for (let y = 5; y < 7; y++) for (let x = 3; x < 6; x++) pixel(x, y, [0, 255, 0, 255]);
    for (let y = 10; y < 12; y++) for (let x = 5; x < 8; x++) pixel(x, y, [12, 248, 8, 255]);
    for (let y = 14; y < 16; y++) for (let x = 3; x < 5; x++) pixel(x, y, [0, 255, 0, 255]);
    pixel(2, 17, [210, 65, 40, 128]); return { data, width, height };
};
const recipe = (): StarterRecipe => ({ draft: draft({ resultId: 'starter-task', savedApiKeyId: 'saved-key-ref' }), original: { url: '', assetId: 'model-original', width: 128, height: 256 },
    variants: STARTER_SIZES.map(size => ({ size, media: { url: '', assetId: `variant-${size}`, thumbnailUrl: `asset://localhost/thumb-${size}.png`, width: size / 2, height: size } })), prompt: starterPrompt(draft()), batchId: 'batch-one', draw: 1 });
beforeEach(() => {
    vi.resetAllMocks(); vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal('OffscreenCanvas', function (width: number, height: number) { return createCanvas(width, height); });
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
    vi.stubGlobal('FileReader', class { result: ArrayBuffer | null = null; onload: ((event: { target: unknown }) => void) | null = null; onerror: ((event: { target: unknown }) => void) | null = null; readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(result => { this.result = result; this.onload?.({ target: this }); }, () => this.onerror?.({ target: this })); } });
    mocks.load.mockImplementation(async () => createCanvas(128, 128));
    mocks.original.mockImplementation(async (media: { url: string }) => new Blob([Buffer.from(media.url.split(',')[1], 'base64')], { type: 'image/png' }));
});
afterEach(() => vi.unstubAllGlobals());
describe('starter pixel character workflow', () => {
    it('accepts text, identity or explicit random mode while normalizing drafts and excluding secrets', () => {
        expect(starterProblem(draft({ reference: undefined }))).toBe(''); expect(starterProblem(draft({ description: '' }))).toBe(''); expect(starterProblem(draft({ description: '', reference: undefined, randomEach: true }))).toBe('');
        expect(starterProblem(draft({ description: ' ', reference: undefined }))).toContain('描述');
        const parsed = draft({ key: 'private-value', draws: 99, description: '字'.repeat(2500), group: 'auto', matte: { color: 'red', tolerance: -2, holes: false } });
        expect(parsed).toMatchObject({ draws: 10, group: '', matte: { color: '#00ff00', tolerance: 0, holes: false } }); expect(parsed.description).toHaveLength(2000); expect(JSON.stringify(parsed)).not.toContain('private-value');
        expect(draft({ reference: { ...reference, url: 'blob:expired', assetId: undefined } }).reference).toBeUndefined(); expect(parseStarterDraft('{')).toEqual(parseStarterDraft(null));
    });
    it('writes its own single-character prompt and distinguishes identity input from a blank work surface', () => {
        const identity = starterPrompt(draft()), text = starterPrompt(draft({ reference: undefined })); expect(identity).toContain('确定角色身份'); expect(text).toContain('纯色工作底板');
        for (const phrase of ['一个完整角色', '不输出动作表', '纯 #00ff00', '本地从同一原图生成', '森林信使']) expect(identity).toContain(phrase);
        expect(identity).not.toMatch(/frameronin|Gemini|starter-character\/generate/); expect(randomStarterDescription(() => 0)).toContain('苔原信使'); expect(randomStarterDescription(() => .99)).toContain('雪原料理师');
    });
    it('classifies exterior and credible enclosed background while retaining near-key details and tiny exact-key ornaments', () => {
        const source = fixture(), before = new Uint8ClampedArray(source.data), output = processStarterPixels(source, draft().matte), full = output.variants[0].image;
        expect(output.stats).toEqual({ exterior: 112, enclosed: 6, protected: 10, bounds: { x: 2, y: 2, width: 8, height: 16 } });
        expect(full.data[((5 - 2) * full.width + 3 - 2) * 4 + 3]).toBe(0);
        expect(Array.from(full.data.slice(((10 - 2) * full.width + 5 - 2) * 4, ((10 - 2) * full.width + 5 - 2) * 4 + 4))).toEqual([12, 248, 8, 255]);
        expect(full.data[((14 - 2) * full.width + 3 - 2) * 4 + 3]).toBe(255); expect(full.data[((17 - 2) * full.width) * 4 + 3]).toBe(128); expect(source.data).toEqual(before);
        const protectedHoles = processStarterPixels(source, { ...draft().matte, holes: false }); expect(protectedHoles.stats.enclosed).toBe(0); expect(protectedHoles.stats.protected).toBe(16);
    });
    it('produces all six tight aspect-preserving sizes and rejects empty or inconsistent originals without mutating them', () => {
        const output = processStarterPixels(fixture(), draft().matte); expect(output.variants.map(variant => [variant.size, variant.image.width, variant.image.height])).toEqual(STARTER_SIZES.map(size => [size, size / 2, size]));
        expect(() => processStarterPixels({ data: new Uint8ClampedArray(4), width: 2, height: 2 }, draft().matte)).toThrow('尺寸');
        const empty = { data: new Uint8ClampedArray(8 * 8 * 4), width: 8, height: 8 }; expect(() => processStarterPixels(empty, draft().matte)).toThrow('可见角色');
    });
    it('preserves originals and all size assets through cold history packing, SQL serialization and Canvas sending', () => {
        const saved = recipe(), item: HistoryItem = { id: 'starter-task', type: 'image', status: 'completed', url: '', _assetId: 'variant-64', modelName: 'actual-provider-model', time: '', studioTool: 'starter-character', starterCharacter: saved };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'variant-64', payload: { starterCharacter: JSON.parse(JSON.stringify(saved)), studioTool: 'starter-character' } });
        expect(parseStarterRecipe(cold.starterCharacter)).toMatchObject(saved); expect(parseStarterRecipe({ ...saved, variants: [] })).toMatchObject({ variants: [], original: saved.original });
        expect(parseStarterRecipe({ ...saved, variants: [saved.variants[0], saved.variants[0]] })).toBeNull(); expect(parseStarterRecipe({ ...saved, variants: [{ size: 16, media: { ...saved.variants[0].media, height: 17 } }] })).toBeNull();
        expect(starterVariantItem(item, saved.variants[0])).toMatchObject({ id: 'starter-task-16', _assetId: 'variant-16', width: 8, height: 16, starterCharacter: saved });
        expect(planHistoryPersistence([item], [{ ...item, starterCharacter: { ...saved, variants: [] } }]).changed).toBe(true); expect(isCacheDirectoryContentKey('qiaodoumayi_starter_character_v1')).toBe(true);
    });
    it('runs the production Worker on actual PNG bytes and preserves geometry, partial alpha and export file pairing', async () => {
        const pixels = fixture(), source = await encodeDualAlphaPng(pixels.data, pixels.width, pixels.height), output = await renderStarter({ source, options: draft().matte });
        expect(output.variants).toHaveLength(6); expect(output.stats.bounds).toEqual({ x: 2, y: 2, width: 8, height: 16 });
        const files = [{ name: 'original.png', blob: source }], manifest = { format: 'atelier-starter-character', characters: [] as { size: number; width: number; height: number; file: string }[] };
        for (const variant of output.variants) {
            const image = await loadImage(Buffer.from(await variant.blob.arrayBuffer())), canvas = createCanvas(image.width, image.height), context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
            expect([image.width, image.height]).toEqual([variant.size / 2, variant.size]);
            const file = `characters/long-${variant.size}_${variant.width}x${variant.height}.png`; files.push({ name: file, blob: variant.blob }); manifest.characters.push({ size: variant.size, width: variant.width, height: variant.height, file });
            if (variant.size === 16) { const data = context.getImageData(0, 0, image.width, image.height).data; expect(data[(3 * image.width + 1) * 4 + 3]).toBe(0); expect(data[15 * image.width * 4 + 3]).toBe(128); }
        }
        const archive = await archiveStarter({ files, manifest }), zip = await Zip.loadAsync(await archive.blob.arrayBuffer());
        expect(await zip.file('original.png')!.async('uint8array')).toEqual(new Uint8Array(await source.arrayBuffer())); expect(JSON.parse(await zip.file('manifest.json')!.async('string'))).toEqual(manifest);
        for (const file of files) expect(await zip.file(file.name)!.async('uint8array')).toEqual(new Uint8Array(await file.blob.arrayBuffer()));
        if (process.env.STARTER_CHARACTER_EVIDENCE_DIR) { const dir = process.env.STARTER_CHARACTER_EVIDENCE_DIR; await mkdir(dir, { recursive: true }); await writeFile(join(dir, 'starter-character.zip'), Buffer.from(await archive.blob.arrayBuffer())); for (const file of files) { const path = join(dir, file.name.replace('characters/', '')); await writeFile(path, Buffer.from(await file.blob.arrayBuffer())); } }
    });
    it('sends the original identity and exact model/Key settings once, then retains returned provider bytes', async () => {
        const canvas = createCanvas(128, 128); canvas.getContext('2d').fillRect(32, 16, 64, 96); const url = canvas.toDataURL('image/png'), run = vi.fn<EditImageRunner>().mockResolvedValue([url]);
        const snapshot = draft({ modelId: 'alias-model', savedApiKeyId: 'saved-key-ref', group: 'Gemini优质', resolution: '2K' }), before = structuredClone(snapshot), output = await generateStarter(snapshot, config, run, new AbortController().signal, () => {});
        expect(run).toHaveBeenCalledOnce(); expect(mocks.load).toHaveBeenCalledWith(snapshot.reference); expect(run.mock.calls[0][2]).toMatchObject({ modelName: 'actual-provider-model' }); expect(run.mock.calls[0].slice(3, 5)).toEqual(['1:1', '2K']);
        expect(run.mock.calls[0][5]).toMatchObject({ rawPrompt: true, preserveImageDimensions: true, savedApiKeyId: 'saved-key-ref', platformGroup: 'Gemini优质' });
        expect(new Uint8Array(await output.blob.arrayBuffer())).toEqual(new Uint8Array(Buffer.from(url.split(',')[1], 'base64'))); expect(snapshot).toEqual(before);
    });
    it('supports text-only generation using a plain coloured input and rejects empty provider results without automatic resubmission', async () => {
        const run = vi.fn<EditImageRunner>().mockResolvedValue(null), snapshot = draft({ reference: undefined }); await expect(generateStarter(snapshot, config, run, new AbortController().signal, () => {})).rejects.toThrow('没有返回');
        expect(mocks.load).not.toHaveBeenCalled(); expect(run).toHaveBeenCalledOnce(); const source = await loadImage(run.mock.calls[0][0]); expect([source.width, source.height]).toEqual([512, 512]);
        const canvas = createCanvas(512, 512), context = canvas.getContext('2d'); context.drawImage(source, 0, 0); expect(Array.from(context.getImageData(0, 0, 1, 1).data)).toEqual([0, 255, 0, 255]);
    });
    it('aborts immediately and cancels late remote task ids without accepting late progress', async () => {
        let options: Parameters<EditImageRunner>[5], finish: (value: string[] | null) => void = () => {}; const run = vi.fn<EditImageRunner>().mockImplementation(async (...args) => { options = args[5]; return new Promise(resolve => { finish = resolve; }); });
        const controller = new AbortController(), progress = vi.fn(), cancelled = vi.fn(); window.addEventListener('cancelPolling', cancelled);
        const pending = runStarterModel('identity', 'prompt', draft(), config, run, controller.signal, progress); await Promise.resolve(); controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        options?.onProgress?.(90); options?.onRemoteTaskId?.('late-task'); expect(progress).not.toHaveBeenCalled(); expect((cancelled.mock.calls[0][0] as CustomEvent).detail).toEqual({ taskId: 'late-task' }); finish(null);
    });
    it('terminates the Worker on stop and never creates a Worker for an already aborted operation', async () => {
        const terminate = vi.fn(), send = vi.fn(), constructor = vi.fn(); vi.stubGlobal('Worker', class { terminate = terminate; postMessage = send; constructor() { constructor(); } });
        const controller = new AbortController(), pending = starterWorker({ source: new Blob(), options: draft().matte }, controller.signal); controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' }); expect(terminate).toHaveBeenCalledOnce();
        expect(() => starterWorker({ source: new Blob(), options: draft().matte }, controller.signal)).toThrow(); expect(constructor).toHaveBeenCalledOnce();
    });
});
