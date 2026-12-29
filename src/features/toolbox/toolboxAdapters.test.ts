import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { prepareToolboxRun, type ToolboxRunContext } from './toolboxService';

const f = vi.hoisted(() => ({ called: [] as { id: string; args: unknown[] }[], source: new Blob(['original'], { type: 'image/png' }), png: new Blob(['real-engine-output'], { type: 'image/png' }), nativeStatus: {} as Record<string, unknown> }));
const record = (id: string, args: unknown[]) => { f.called.push({ id, args }); return { blob: f.png, thumbnail: f.png, width: 128, height: 128 }; };
vi.mock('./toolboxArtifacts', async original => ({ ...await original<typeof import('./toolboxArtifacts')>(), originalBlob: async () => f.source,
    imageOutput: async (blob: Blob, task: string, files = [], details?: unknown) => ({ url: `blob:${task}`, blob, files, details }),
    canvasOutput: async (_canvas: unknown, task: string, files = [], details?: unknown) => ({ url: `blob:${task}`, files, details }),
    layersOutput: async (layers: unknown[], task: string) => ({ url: `blob:${task}`, layers }),
    storeToolboxFiles: async (files: { name: string; blob: Blob }[]) => files.map(x => ({ name: x.name, url: 'https://stored/file', bytes: x.blob.size, mimeType: x.blob.type })) }));
vi.mock('../gameImageProcess/gameImageProcessRuntime', () => ({ runImageProcess: async (...args: unknown[]) => ({ ...record('image-process', args), steps: ['real-steps'] }) }));
vi.mock('../pixelOptimize/pixelOptimizeRuntime', () => ({ runPixelOptimize: async (...args: unknown[]) => ({ ...record('pixel-optimize', args), palette: [[1, 2, 3]] }) }));
vi.mock('../imageMatte/imageMatteRuntime', () => ({ runMatte: async (...args: unknown[]) => record('image-matte', args), storeMatteMedia: async (_blob: Blob, name: string) => ({ url: `https://stored/${name}`, width: 128, height: 128 }) }));
vi.mock('../frameTween/frameTweenRuntime', () => ({ runFrameTween: async (...args: unknown[]) => [record('frame-tween', args), record('frame-tween-frame2', args)] }));
vi.mock('../../utils/tileNodeExport', () => ({ exportTilePatternSourceBlob: async (...args: unknown[]) => record('tile', args).blob }));
vi.mock('../spriteSheetAdjust/spriteSheetAdjustRuntime', () => ({ createSpriteRunner: () => async (...args: unknown[]) => ({ ...record('sprite-sheet-adjust', args), gif: new Blob(['gif'], { type: 'image/gif' }) }) }));
vi.mock('../gifMerge/gifMergeRuntime', () => ({ runGifMerge: async (input: { mode: string }) => input.mode === 'import' ? { width: 128, height: 128, kind: 'image', frames: [{ width: 128, height: 128, delay: 80 }] } : record('gif-merge', [input]) }));
vi.mock('../videoFrames/videoFramesRuntime', () => ({ importFrameVideo: async () => ({ url: 'https://video/source', width: 128, height: 128, duration: 2 }), captureVideoFrames: async () => ({ sources: [f.source], times: [0] }), runFramesWorker: async (...args: unknown[]) => ({ ...record('video-frames', args), index: { frames: [0] } }) }));
vi.mock('../tileAdjust/tileAdjustRuntime', () => ({ runTileAdjust: async (...args: unknown[]) => record('tile-adjust', args) }));
vi.mock('../effectLibrary/effectLibraryRuntime', () => ({ materializeEffect: async (...args: unknown[]) => { record('effect-library', args); return { blob: f.png, name: 'effect.png' }; } }));
vi.mock('../starterCharacter/starterCharacterRuntime', () => ({ generateStarter: async (...args: unknown[]) => ({ ...record('starter-character', args), prompt: 'actual starter prompt' }), starterWorker: async () => ({ variants: [{ size: 16, blob: f.png }, { size: 96, blob: f.png }] }) }));
vi.mock('../hd2dCharacter/hd2dCharacterRuntime', () => ({ generateHd2dCharacter: async (...args: unknown[]) => { record('hd2d-character', args); return { blob: f.png, width: 512, height: 512, prompt: 'hd2d prompt' }; }, renderHd2dCharacter: async () => ({ sheet: f.png, gif: new Blob(['gif'], { type: 'image/gif' }), zip: new Blob(['zip']), width: 384, height: 832 }) }));
vi.mock('../eightDirections/eightDirectionsRuntime', () => ({ generateDirectionSheet: async (...args: unknown[]) => { record('eight-directions', args); return { sheet: createCanvas(384, 384), prompt: 'actual directions' }; } }));
vi.mock('../characterActions/characterActionsRuntime', () => ({ generateActionFrames: async (...args: unknown[]) => { record('character-actions', args); return { sheet: createCanvas(384, 384), anchor: createCanvas(128, 128), layout: { frames: [[{ x: 0, y: 0 }]] }, prompt: 'actual action prompt' }; } }));
vi.mock('../freeSequence/freeSequenceRuntime', () => ({ generateFreeSequence: async (...args: unknown[]) => { record('free-sequence', args); return { raw: f.png, original: { name: 'original.png', blob: f.png } }; }, processFreeSequence: async () => ({ blob: f.png, cells: [], digest: 'digest' }) }));
vi.mock('../mapStitch/mapStitchRuntime', () => ({ generateMap: async (...args: unknown[]) => record('map-stitch', args) }));
vi.mock('../localEdit/localEditRuntime', () => ({ runLocalEdit: async (...args: unknown[]) => { record('local-edit', args); return { url: 'https://result/local.png', prompt: 'local plan' }; }, loadLocalImage: async () => createCanvas(128, 128), localImageBlob: async () => f.png }));
vi.mock('../../app/studioShell/studioLayerSplitRun', () => ({ runStudioLayerSplit: async (...args: unknown[]) => { record('layers', args); return { blobs: [f.png], names: ['人物'] }; } }));
vi.mock('../cutoutRepair/repairRun', () => ({ runRepair: async (input: { layers?: unknown[]; onLayer: (id: string, media: unknown) => Promise<void>; project: { layers: { id: string }[] } }) => { record('cutout-repair', [input]); await input.onLayer(input.project.layers[0].id, { url: 'https://result/layer.png' }); } }));
vi.mock('../assetFlow/assetFlowRuntime', () => ({ runAssetFlow: async (...args: unknown[]) => { record('asset-flow', args); return [{ data: new Uint8ClampedArray(4), width: 1, height: 1 }]; }, pixelsToPng: async () => ({ blob: f.png }) }));
vi.mock('../hd2dOptimize/hd2dOptimizeRuntime', () => ({ runHd2d: async (...args: unknown[]) => record('hd2d-optimize', args), storeModelMedia: async () => ({ url: 'https://result/model.glb' }), outputModelHistory: (media: unknown) => media }));
vi.mock('../layerComposer/layerComposerRuntime', () => ({ runComposer: async (...args: unknown[]) => { record('layer-composer', args); return { layers: Object.fromEntries(['character', 'weapon', 'effect', 'occlusion', 'composite'].map(k => [k, { blob: f.png }])), layout: { width: 128, height: 128, count: 1, columns: 1, box: {} } }; }, composerArchive: async () => new Blob(['zip']) }));
vi.mock('../spineLab/spineLabRuntime', () => ({ importSpineFiles: async (...args: unknown[]) => { record('spine-lab-import', args); return { name: 'project', width: 128, height: 128, parts: [], clips: [] }; }, renderSpinePose: async (...args: unknown[]) => record('spine-lab', args).blob, spineArchive: async () => new Blob(['zip']) }));
vi.mock('../terrainEditor/proceduralTerrainAgent', () => ({ runProceduralTerrain: async (...args: unknown[]) => { record('terrain-editor', args); return { preview: f.png, project: new Blob(['portable']), model: new Blob(['glb archive']), seed: 42, worldMode: 'terrain' }; } }));
vi.mock('../../services/localModels', () => ({ localModelCommand: async () => f.nativeStatus }));
vi.mock('../imageWash/imageWash', async original => ({ ...await original<typeof import('../imageWash/imageWash')>(), runWashImage: async (...args: unknown[]) => record('image-wash', args).blob }));
vi.mock('../imageUpscale/imageUpscale', async original => ({ ...await original<typeof import('../imageUpscale/imageUpscale')>(), runUpscale: async (...args: unknown[]) => record('image-upscale', args).blob }));
vi.mock('../seeThrough/seeThroughRuntime', () => ({ runCharacterLocal: async (...args: unknown[]) => { record('see-through', args); return [{ name: 'head', blob: f.png }]; } }));
vi.mock('../mediaDownload/mediaDownload', () => ({ mediaDownloadHealth: async () => ({ ready: true }), mediaDownloadParse: async (...args: unknown[]) => { record('media-download-inspect', args); return { url: 'https://media.example/video', formats: [{ id: '137' }] }; }, mediaDownloadCreate: async (...args: unknown[]) => { record('media-download', args); return { url: 'https://media.example/result.mp4' }; }, storeMediaDownload: async (x: unknown) => x }));
vi.mock('../../hooks/useCacheDirectory', () => ({ ensureCacheRootReadyForWrite: async () => {}, localCacheManager: { getDirectoryPathTauri: () => 'C:/cache' } }));

const context = (): ToolboxRunContext => ({ image: async index => ({ url: `https://input/${index}.png`, name: `${index}.png`, width: 128, height: 128 }), video: async () => ({ url: 'https://input/video.mp4', name: 'video.mp4', width: 128, height: 128 }), file: async () => new File(['file'], 'model.glb'), model: vi.fn(() => ({ config: { id: 'gpt-image-2', type: 'Image', provider: 'GPT', key: '', url: '', modelName: 'gpt-image-2' }, ratio: '1:1', resolution: '2K' })), editImage: vi.fn(async () => ['https://result/generated.png']), progress: vi.fn(), remoteTask: vi.fn() });
beforeEach(() => { f.called.length = 0; f.nativeStatus = { root: 'C:/model', imageWashMissingFiles: [], imageUpscaleCacheRoot: 'C:/cache', imageUpscaleMissingFiles: [], imageUpscaleVulkanReady: true, seeThroughMissingFiles: [], seeThroughModels: ['nf4'], hardware: {} }; vi.stubGlobal('document', { createElement: () => createCanvas(128, 128) }); vi.stubGlobal('window', { location: { href: 'https://app/' } }); });

describe('toolbox dispatches original engines', () => {
    const cases: [string, Record<string, unknown>][] = [
        ['image-process', { source: 1 }], ['pixel-optimize', { source: 1 }], ['image-matte', { source: 1 }], ['frame-tween', { source: 1, end: 2 }], ['tile', { source: 1, width: 128, height: 128 }],
        ['sprite-sheet-adjust', { source: 1, columns: 2, rows: 2, gif: true }], ['gif-merge', { sources: [1, 2] }], ['video-frames', { source: 1 }], ['tile-adjust', { sources: [1], relation: 'wang', width: 2, height: 2, cells: [0, 0, 0, 0] }], ['effect-library', { keyword: '火焰命中', size: 128, format: 'poster' }],
        ['starter-character', { source: 1 }], ['hd2d-character', { description: '信使', size: 'standard' }], ['eight-directions', { source: 1 }], ['character-actions', { source: 1, action: 'motion-001' }], ['free-sequence', { source: 1, description: 'walk' }], ['map-stitch', { source: 1, description: 'forest' }], ['local-edit', { source: 1, marks: [{ x: .5, y: .5, name: 'coat', mode: 'textEdit', text: 'blue' }] }],
        ['layers', { source: 1, regions: [{ name: '人物', description: '完整人物', bbox: [0, 0, 1000, 1000] }] }], ['cutout-repair', { source: 1, targets: [{ name: '人物', box: [0, 0, 1, 1] }] }], ['asset-flow', { source: 1, steps: [{ kind: 'islands' }] }],
        ['hd2d-optimize', { files: [1], entry: 'model.glb' }], ['layer-composer', { character: 1 }], ['spine-lab', { files: [1] }], ['terrain-editor', { kind: 'model' }], ['image-wash', { source: 1 }], ['image-upscale', { source: 1, options: { engine: 'faithful' } }], ['see-through', { source: 1 }], ['media-download', { operation: 'download', url: 'https://media.example/video', format: '137' }],
    ];
    it.each(cases)('%s invokes its own engine and returns its output', async (id, params) => {
        const ctx = context(), job = await prepareToolboxRun(id, params, ctx);
        expect(f.called.filter(x => x.id === id)).toHaveLength(0);
        const output = await job.run(`task-${id}`);
        expect(output.url).toBeTruthy();
        expect(f.called.some(x => x.id === id)).toBe(true);
        if (id === 'asset-flow') expect(ctx.model).not.toHaveBeenCalled();
        if (id === 'video-frames') expect(f.called.find(x => x.id === id)!.args[0]).toMatchObject({ mode: 'build', selected: [0] });
        if (id === 'local-edit') expect(f.called.find(x => x.id === id)!.args[0]).toMatchObject({ marks: [{ point: { x: .5, y: .5 }, name: 'coat', mode: 'textEdit' }] });
        if (id === 'layers') expect(f.called.find(x => x.id === id)!.args[0]).toMatchObject({ regionPlans: [{ description: '完整人物' }] });
    });
    it('routes scene and motion through actual generation nodes without calling an edit substitute', async () => {
        const ctx = context();
        const scene = await prepareToolboxRun('scene-generation', { description: '森林', style: 'pixel', view: 'front' }, ctx);
        expect(scene.node?.prompt).toContain('森林'); expect(scene.node?.settings?.sceneGeneration).toBeDefined();
        const motion = await prepareToolboxRun('motion', { source: 1, video: 1 }, ctx);
        expect(motion.node).toMatchObject({ type: 'motion-control', settings: { klingVideoUrl: 'https://input/video.mp4', klingImages: [{ url: 'https://input/1.png' }] } });
        expect(ctx.editImage).not.toHaveBeenCalled();
    });
    it('pixel-character passes the template first and identity second, then produces a real 256px PNG', async () => {
        const ctx = context(), job = await prepareToolboxRun('pixel-character', { source: 1, unarmed: true }, ctx);
        const output = await job.run('pixel') as { blob: Blob; files: { name: string }[] };
        expect(ctx.editImage).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/png/), expect.stringContaining('8 列'), expect.any(Object), '1:1', '2K', expect.objectContaining({ refImages: [expect.stringMatching(/^data:image\/png/)] }));
        const bytes = new Uint8Array(await output.blob.arrayBuffer());
        expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        expect(new DataView(bytes.buffer).getUint32(16)).toBe(256);
        expect(output.files[0].name).toBe('original.png');
    });
    it('dual-alpha calls the original solver and straight-RGBA encoder', async () => {
        const job = await prepareToolboxRun('dual-alpha', { source: 1, black: 2 }, context());
        const output = await job.run('dual') as { blob: Blob };
        const bytes = new Uint8Array(await output.blob.arrayBuffer());
        expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        expect(new DataView(bytes.buffer).getUint32(16)).toBe(128);
    });
    it('refuses missing native models before inference, without invoking any installer', async () => {
        f.nativeStatus = { root: '', hardware: {}, imageWashMissingFiles: ['weights'], imageUpscaleCacheRoot: '', seeThroughMissingFiles: ['weights'] };
        for (const id of ['image-wash', 'image-upscale', 'see-through']) await expect(prepareToolboxRun(id, { source: 1 }, context())).rejects.toThrow();
        expect(f.called).toEqual([]);
    });
    it('rejects normalizer coercion instead of silently running altered options', async () => {
        for (const id of ['image-process', 'pixel-optimize', 'image-matte']) await expect(prepareToolboxRun(id, { source: 1, options: id === 'image-process' ? { width: 999999 } : id === 'pixel-optimize' ? { colors: 9999 } : { erosion: 9999 } }, context())).rejects.toThrow();
        expect(f.called).toEqual([]);
    });
});
