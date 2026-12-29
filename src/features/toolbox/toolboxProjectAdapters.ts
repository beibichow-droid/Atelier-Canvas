import type { ToolboxRunContext } from './toolboxService';
import { imageOutput, jsonBlob, storeToolboxFiles, type ToolboxOutput } from './toolboxArtifacts';

export async function toolboxInputFile(context: ToolboxRunContext, index: number) {
    if (!context.file) throw new Error('当前会话未连接原始文件读取服务');
    return context.file(index);
}

export async function prepareProjectTool(id: string, p: Record<string, unknown>, c: ToolboxRunContext): Promise<(task: string) => Promise<ToolboxOutput>> {
    const signal = new AbortController().signal;
    if (id === 'hd2d-optimize') {
        const logic = await import('../hd2dOptimize/hd2dOptimize'), runtime = await import('../hd2dOptimize/hd2dOptimizeRuntime');
        const files = await Promise.all((p.files as number[]).map(index => toolboxInputFile(c, index)));
        const entry = String(p.entry); if (!files.some(f => f.name === entry)) throw new Error('入口文件不在本次附件中');
        const options = logic.parseHd2dOptions(p.options as Partial<import('../hd2dOptimize/hd2dOptimize').Hd2dOptions>);
        (await import('./toolboxSchema')).assertNormalized((p.options || {}) as Record<string, unknown>, options);
        return async task => {
            const imported = await runtime.runHd2d({ mode: 'import', files: files.map(blob => ({ name: blob.name, blob })), entry }, signal, c.progress);
            const out = await runtime.runHd2d({ mode: 'optimize', source: imported.blob, options }, signal, c.progress);
            const media = await runtime.storeModelMedia(out.blob, 'optimized.glb', task, out.thumbnail);
            const url = media.url || await (await import('../../utils/assetStore')).assetStore.getAssetUrl(media.assetId!);
            if (!url) throw new Error('GLB 原始文件未保存');
            return { ...runtime.outputModelHistory(media), url, type: '3d', toolboxFiles: await storeToolboxFiles([{ name: 'optimized.glb', blob: out.blob }, { name: 'report.json', blob: jsonBlob({ before: out.before, after: out.after, warnings: out.warnings }) }], task), details: { before: out.before, after: out.after, warnings: out.warnings } };
        };
    }
    if (id === 'layer-composer') {
        const logic = await import('../layerComposer/layerComposer'), runtime = await import('../layerComposer/layerComposerRuntime');
        const inputs: Record<string, unknown> = {};
        for (const slot of logic.COMPOSER_SLOTS) if (p[slot]) inputs[slot] = { media: await c.image(Number(p[slot])), columns: p.columns || 1, rows: p.rows || 1, count: p.count || 1 };
        const draft = p.project ? await runtime.importComposerArchive(await toolboxInputFile(c, Number(p.project)), () => true) : logic.parseComposerDraft(JSON.stringify({ inputs, outputColumns: p.outputColumns || 1, fps: p.fps || 8, base: { weapon: p.weaponTransform, effect: p.effectTransform } }));
        const problem = logic.composerProblem(draft); if (problem) throw new Error(problem);
        return async task => {
            const out = await runtime.runComposer(draft, signal, c.progress);
            const { storeMatteMedia } = await import('../imageMatte/imageMatteRuntime');
            const layers = {} as import('../layerComposer/layerComposer').ComposerRecipe['layers'];
            for (const layer of logic.COMPOSER_LAYERS) layers[layer] = await storeMatteMedia(out.layers[layer].blob, `${layer}.png`, `${task}-${layer}`, out.layout.width, out.layout.height);
            const recipe = { draft, box: out.layout.box, columns: out.layout.columns, count: out.layout.count, layers };
            return imageOutput(out.layers.composite.blob, task, [{ name: 'composition.zip', blob: await runtime.composerArchive(recipe) }]);
        };
    }
    if (id === 'spine-lab') {
        const logic = await import('../spineLab/spineLab'), runtime = await import('../spineLab/spineLabRuntime');
        const files = await Promise.all((p.files as number[]).map(index => toolboxInputFile(c, index)));
        return async task => {
            let project = await runtime.importSpineFiles(files, logic.emptySpineProject(), signal);
            if (project.source && (p.autoRig || p.presets)) throw new Error('原始Spine骨骼不能使用分层部件自动绑定/预设');
            if (p.autoRig) project = logic.autoSpineRig(project);
            if (p.presets) project = { ...project, clips: logic.spinePresets(project.parts) };
            const clip = p.clip ? project.clips.find(x => x.name === p.clip || x.id === p.clip) : undefined;
            if (p.clip && !clip) throw new Error(`没有动画 ${p.clip}；可用：${project.clips.map(x => x.name).join('、')}`);
            const blob = await runtime.renderSpinePose(project, clip, Number(p.time || 0), signal);
            return imageOutput(blob, task, [{ name: 'spine-project.zip', blob: await runtime.spineArchive(project, signal, c.progress) }], { clips: project.clips.map(({ id, name, duration }) => ({ id, name, duration })), source: !!project.source });
        };
    }
    if (id === 'terrain-editor') {
        const project = p.project ? await toolboxInputFile(c, Number(p.project)) : undefined;
        if (project && !/\.ptrterrain$/i.test(project.name)) throw new Error('需要原版 .ptrterrain 工程');
        return async task => {
            const { runProceduralTerrain } = await import('../terrainEditor/proceduralTerrainAgent');
            const settings = Object.fromEntries(['preset', 'seed', 'heightScale', 'seaLevel', 'noiseScale'].filter(key => p[key] !== undefined).map(key => [key, p[key]]));
            const out = await runProceduralTerrain(project, p.kind === 'model' ? 'model' : 'image', signal, settings);
            return imageOutput(out.preview, task, [{ name: 'terrain.ptrterrain', blob: out.project }, ...(out.model ? [{ name: 'terrain-model.zip', blob: out.model }] : [])], { seed: out.seed, worldMode: out.worldMode, engine: 'Procedural Terrains 2.0.1' });
        };
    }
    throw new Error(`没有工程执行器：${id}`);
}
