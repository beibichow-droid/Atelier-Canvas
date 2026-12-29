import type { ToolboxRunContext } from './toolboxService';
import { assertNormalized } from './toolboxSchema';
import { imageOutput, originalBlob, jsonBlob, type ToolboxOutput } from './toolboxArtifacts';

export async function prepareLocalTool(id: string, p: Record<string, unknown>, c: ToolboxRunContext): Promise<(taskId: string) => Promise<ToolboxOutput>> {
    const signal = new AbortController().signal;
    const source = typeof p.source === 'number' && id !== 'video-frames' ? await c.image(p.source) : undefined;
    const options = (p.options || {}) as Record<string, unknown>;
    const problem = (message: string) => { if (message) throw new Error(message); };
    if (id === 'image-process') {
        const logic = await import('../gameImageProcess/gameImageProcess'), runtime = await import('../gameImageProcess/gameImageProcessRuntime');
        const draft = logic.parseProcessDraft(JSON.stringify({ source, mode: p.mode, options })); assertNormalized(options, draft.options); problem(logic.processInputProblem(draft));
        return async task => { const out = await runtime.runImageProcess(draft, signal, c.progress); return imageOutput(out.blob, task, [], { steps: out.steps }); };
    }
    if (id === 'pixel-optimize') {
        const logic = await import('../pixelOptimize/pixelOptimize'), runtime = await import('../pixelOptimize/pixelOptimizeRuntime');
        const draft = logic.parsePixelDraft(JSON.stringify({ source, template: p.reference ? await c.image(Number(p.reference)) : undefined, mode: p.mode, options })); assertNormalized(options, draft.options); problem(logic.pixelInputProblem(draft));
        return async task => { const out = await runtime.runPixelOptimize(draft, signal, c.progress); return imageOutput(out.blob, task, [], { palette: out.palette, grid: out.grid }); };
    }
    if (id === 'image-matte') {
        const logic = await import('../imageMatte/imageMatte'), runtime = await import('../imageMatte/imageMatteRuntime');
        const mode = p.mode || 'chroma';
        const draft = logic.parseMatteDraft(JSON.stringify({ mode, inputs: mode === 'dual' ? { white: source, black: p.black ? await c.image(Number(p.black)) : undefined } : { source }, options }));
        assertNormalized(options, draft.options); problem(logic.matteInputProblem(draft));
        return async task => { const out = await runtime.runMatte(draft, signal, c.progress); return imageOutput(out.blob, task, [], { inconsistentRatio: out.inconsistentRatio }); };
    }
    if (id === 'dual-alpha') {
        const black = await c.image(Number(p.black));
        if (source!.width !== black.width || source!.height !== black.height || source!.width * source!.height > 4096 ** 2) throw new Error('双底图尺寸必须相同且不超过4096²像素');
        const { loadLocalImage } = await import('../localEdit/localEditRuntime');
        const { restoreDualAlpha, encodeDualAlphaPng, DEFAULT_DUAL_ALPHA_OPTIONS } = await import('../dualAlpha/dualAlphaCore');
        return async task => {
            const whiteCanvas = await loadLocalImage(source!), blackCanvas = await loadLocalImage(black);
            try {
                const pixels = (canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
                const result = restoreDualAlpha(pixels(whiteCanvas), pixels(blackCanvas), source!.width, source!.height, { ...DEFAULT_DUAL_ALPHA_OPTIONS, ...options });
                return imageOutput(await encodeDualAlphaPng(result.data, source!.width, source!.height), task, [], { inconsistentRatio: result.inconsistentRatio });
            } finally { whiteCanvas.width = whiteCanvas.height = blackCanvas.width = blackCanvas.height = 1; }
        };
    }
    if (id === 'frame-tween') {
        const logic = await import('../frameTween/frameTween'), runtime = await import('../frameTween/frameTweenRuntime');
        const end = await c.image(Number(p.end)), draft = logic.parseTweenDraft(JSON.stringify({ start: source, end, options })); assertNormalized(options, draft.options); problem(logic.tweenProblem(draft));
        return async task => {
            const output = await runtime.runFrameTween(await originalBlob(source!), await originalBlob(end), draft.options, signal, c.progress);
            return imageOutput(output[0].blob, task, [...output.map((out, i) => ({ name: `frame-${i + 1}.png`, blob: out.blob })), { name: 'sequence.json', blob: jsonBlob({ count: output.length, includesEndpoints: false }) }]);
        };
    }
    if (id === 'tile') {
        if (Number(p.width) * Number(p.height) > 4096 ** 2) throw new Error('平铺输出超过4096²像素');
        const { exportTilePatternSourceBlob } = await import('../../utils/tileNodeExport');
        return async task => imageOutput(await exportTilePatternSourceBlob(source!.url, { width: Number(p.width), height: Number(p.height), tileW: Number(p.tile_width || source!.width), tileH: Number(p.tile_height || source!.height), origin: { x: Number(p.origin_x || 0), y: Number(p.origin_y || 0) } }, source!.assetId), task);
    }
    if (id === 'sprite-sheet-adjust') {
        const { parseSpriteDraft, spriteProblem } = await import('../spriteSheetAdjust/spriteSheetAdjust');
        const draft = parseSpriteDraft(JSON.stringify({ ...p, source })); problem(spriteProblem(draft, true));
        const { source: _source, gif: _gif, ...params } = p; assertNormalized(params, draft, 'parameters');
        const { createSpriteRunner } = await import('../spriteSheetAdjust/spriteSheetAdjustRuntime');
        return async task => {
            const out = await createSpriteRunner()<import('../spriteSheetAdjust/spriteSheetAdjust.worker').SpriteOutput>(draft, p.gif ? 'gif' : 'save', signal, { progress: c.progress });
            return imageOutput(out.blob, task, out.gif ? [{ name: 'animation.gif', blob: out.gif }] : []);
        };
    }
    if (id === 'gif-merge') {
        const { runGifMerge } = await import('../gifMerge/gifMergeRuntime'), { parseGifMergeDraft, gifMergeProblem } = await import('../gifMerge/gifMerge');
        const media = await Promise.all((p.sources as number[]).map(c.image));
        return async task => {
            const sources: Record<string, Blob> = {}, draft = parseGifMergeDraft(null);
            for (const [index, m] of media.entries()) {
                const key = String(index), blob = await originalBlob(m); sources[key] = blob;
                const out = await runGifMerge<import('../gifMerge/gifMerge.worker').GifImportOutput>({ mode: 'import', source: blob }, signal, c.progress);
                draft.sources.push({ id: key, kind: out.kind, media: m, count: out.frames.length });
                draft.frames.push(...out.frames.map((f, i) => ({ id: `${key}-${i}`, sourceId: key, index: i, width: f.width, height: f.height, delay: f.delay, preview: '' })));
            }
            const { sources: _sources, ...params } = p;
            Object.assign(draft, params); problem(gifMergeProblem(draft));
            const out = await runGifMerge<import('../gifMerge/gifMerge.worker').GifMergeOutput>({ mode: draft.format, draft, sources }, signal, c.progress);
            return imageOutput(out.blob, task);
        };
    }
    if (id === 'video-frames') {
        const runtime = await import('../videoFrames/videoFramesRuntime'), logic = await import('../videoFrames/videoFrames');
        const media = await c.video(Number(p.source));
        return async task => {
            const blob = await originalBlob(media), source = await runtime.importFrameVideo(new File([blob], media.name, { type: blob.type || 'video/mp4' }), signal);
            const draft = logic.parseFrameDraft(JSON.stringify({ source, options })); assertNormalized(options, draft.options); problem(logic.frameProblem(draft));
            const captured = await runtime.captureVideoFrames(draft, signal, c.progress);
            const out = await runtime.runFramesWorker({ mode: 'build', sources: captured.sources, options: draft.options, times: captured.times, selected: captured.times.map((_, i) => i) }, signal, c.progress);
            return imageOutput(out.blob, task, [{ name: 'frames.json', blob: jsonBlob(out.index) }]);
        };
    }
    if (id === 'tile-adjust') {
        const { parseTileDraft, tileProblem } = await import('../tileAdjust/tileAdjust'), { runTileAdjust } = await import('../tileAdjust/tileAdjustRuntime');
        const sources = await Promise.all((p.sources as number[]).map(c.image));
        if ((p.cells as number[]).length !== Number(p.width) * Number(p.height)) throw new Error('cells 长度必须等于 width × height');
        if ((p.cells as number[]).some(v => v >= sources.length)) throw new Error('cells 引用了未提供的地形素材');
        const draft = parseTileDraft(JSON.stringify({ ...p, terrains: sources.map(source => ({ source, cellSize: p.cellSize, margin: p.margin, gap: p.gap })) })); problem(tileProblem(draft));
        return async task => { const out = await runTileAdjust(draft, 'map', signal, c.progress); return imageOutput(out.blob, task, [{ name: 'map.json', blob: jsonBlob({ ...draft, terrains: draft.terrains.map(({ source: _source, ...rest }) => rest) }) }]); };
    }
    if (id === 'effect-library') {
        const { pickEffect, acceptsHue } = await import('../effectLibrary/effectLibrary');
        const keyword = String(p.keyword || '').trim(), effectId = String(p.effectId || '').trim(), element = String(p.element || ''), usage = String(p.usage || '');
        if (!keyword && !effectId && !element && !usage) throw new Error('请提供特效 id、关键词、元素或用途');
        const format = String(p.format || 'poster') as 'poster' | 'gif' | 'sequence' | 'blackGif' | 'blackSequence' | 'godot';
        const picked = pickEffect({ effectId, keyword, element, usage, size: Number(p.size) || undefined, styleIndex: Number(p.styleIndex) || 0 });
        if (!picked) throw new Error('没有匹配的特效，先用知识库检索标题或 id');
        const hue = Number(p.hue || 0), primary = format === 'godot' || format === 'gif' || format === 'blackGif' ? 'poster' as const : format;
        return async task => {
            const { materializeEffect } = await import('../effectLibrary/effectLibraryRuntime');
            const main = await materializeEffect(picked.effect.title, picked.asset, primary, acceptsHue(primary) ? hue : 0);
            const extra = format === primary ? null : await materializeEffect(picked.effect.title, picked.asset, format, 0);
            return imageOutput(main.blob, task, extra ? [{ name: extra.name, blob: extra.blob }] : [], { effectId: picked.effect.id, title: picked.effect.title, assetId: picked.asset.id, width: picked.asset.width, height: picked.asset.height, frames: picked.asset.frames, format, hue, exact: picked.exact });
        };
    }
    throw new Error(`没有本地执行器：${id}`);
}
