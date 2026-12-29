import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { defaultDirectionDraft } from './eightDirections';

const mocks = vi.hoisted(() => ({
    store: vi.fn(), preview: vi.fn(), persist: vi.fn(), read: vi.fn(), data: vi.fn(), blob: vi.fn(), load: vi.fn(),
}));
vi.mock('../../services/layerSplitApi', () => ({ storeLayerSplitBlobs: mocks.store }));
vi.mock('../../utils/globalOssMaterial', () => ({ buildListPreviewFileFromBlob: mocks.preview, persistHistoryListThumbnailLocal: mocks.persist }));
vi.mock('../../utils/historyLocalAssetResolve', () => ({ readLocalPreviewThumbnailAsUrl: mocks.read }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ blobToDataURL: mocks.data }));
vi.mock('../localEdit/localEditRuntime', () => ({ localImageBlob: mocks.blob, loadLocalImage: mocks.load, localMediaUrl: vi.fn(), saveLocalMedia: vi.fn() }));
import { directionMediaBlob, generateDirectionSheet, saveDirectionMedia } from './eightDirectionsRuntime';

class TestCanvas {
    context = { fillStyle: '', imageSmoothingEnabled: true, imageSmoothingQuality: 'low',
        fillRect() {}, putImageData() {}, translate() {}, scale() {},
        drawImage: (image: TestCanvas) => { this.label = image.label; },
        getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4).fill(255) }),
    };
    constructor(public width = 768, public height = 768, public label = 'canvas') {}
    getContext() { return this.context; }
    toDataURL() { return `data:image/png;base64,${btoa(JSON.stringify({ width: this.width, height: this.height, label: this.label, smoothing: this.context.imageSmoothingEnabled }))}`; }
}

describe('direction generation reference size', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubGlobal('document', { createElement: () => new TestCanvas() });
        mocks.load.mockImplementation(async (media: { assetId?: string }) => new TestCanvas(768, 768, media.assetId));
    });
    afterEach(() => vi.unstubAllGlobals());
    it.each([128, 256, 512] as const)('sends API-sized references while keeping %ipx exports and supplied reference order', async cellSize => {
        const draft = { ...defaultDirectionDraft(), cellSize, mode: 'complete' as const, background: 'keep' as const, style: 'pixel' as const, symmetry: true,
            views: { front: { url: '', assetId: 'front' }, back: { url: '', assetId: 'back' }, right: { url: '', assetId: 'right' } } };
        const run = vi.fn<EditImageRunner>(async () => ['sheet.png']);
        const result = await generateDirectionSheet(draft, {} as ApiConfig, run, () => true, vi.fn(), vi.fn());
        const [source, , , , , options] = run.mock.calls[0];
        const references = [source, ...options!.refImages!].map(url => JSON.parse(atob(url.split(',')[1])));
        expect(references.map(ref => ref.label)).toEqual(['front', 'back', 'right']);
        expect(references.every(ref => ref.width >= 300 && ref.height >= 300 && !ref.smoothing)).toBe(true);
        expect(result.sheet.width).toBe(cellSize * 3);
        expect(Object.values(result.cells).every(cell => cell.width === cellSize && cell.height === cellSize)).toBe(true);
        expect(draft.cellSize).toBe(cellSize);
    });
});

describe('direction originals and previews', () => {
    beforeEach(() => vi.resetAllMocks());
    it('saves by asset id without resolving the original, and keeps a separate bounded preview', async () => {
        const original = new Blob(['original']), thumbnail = new Blob(['preview']);
        const image = {} as HTMLCanvasElement;
        mocks.blob.mockResolvedValue(original);
        mocks.store.mockResolvedValue({ usedOss: false, assetIds: ['original-cell'], remoteUrls: [''], thumbnailUrls: [''] });
        mocks.preview.mockResolvedValue(thumbnail); mocks.read.mockResolvedValue('asset://localhost/thumbnails/cell.webp');
        expect(await saveDirectionMedia(image, '正面', 'cell')).toEqual({ url: '', assetId: 'original-cell', thumbnailUrl: 'asset://localhost/thumbnails/cell.webp', name: '正面' });
        expect(mocks.store).toHaveBeenCalledWith([original], ['正面'], 'cell', { resolveLocalUrls: false });
        expect(mocks.preview).toHaveBeenCalledWith(original, 'direction-cell', 256);
        expect(mocks.persist).toHaveBeenCalledWith('original-cell', thumbnail);
        expect(mocks.load).not.toHaveBeenCalled();
    });
    it('retains the OSS original and uploaded thumbnail without creating local caches', async () => {
        mocks.store.mockResolvedValue({ usedOss: true, remoteUrls: ['https://cdn.test/images/original.png'], thumbnailUrls: ['https://cdn.test/thumbnails/preview.webp'] });
        expect(await saveDirectionMedia({} as HTMLCanvasElement, '总览', 'sheet', 512)).toEqual({ url: 'https://cdn.test/images/original.png', thumbnailUrl: 'https://cdn.test/thumbnails/preview.webp', name: '总览' });
        expect(mocks.preview).not.toHaveBeenCalled(); expect(mocks.persist).not.toHaveBeenCalled();
    });
    it('exports from the original media reference rather than its thumbnail', async () => {
        const media = { url: '', assetId: 'original-cell', thumbnailUrl: 'data:image/webp;base64,preview' };
        const canvas = {} as HTMLCanvasElement, png = new Blob(['png'], { type: 'image/png' });
        mocks.load.mockResolvedValue(canvas); mocks.blob.mockResolvedValue(png);
        expect(await directionMediaBlob(media)).toBe(png);
        expect(mocks.load).toHaveBeenCalledWith(media); expect(mocks.blob).toHaveBeenCalledWith(canvas);
    });
});
