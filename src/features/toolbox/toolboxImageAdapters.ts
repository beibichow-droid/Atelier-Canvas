import type { ToolboxRunContext } from './toolboxService';
import { assertNormalized } from './toolboxSchema';
import { canvasOutput, imageOutput, jsonBlob, layersOutput, originalBlob, ToolboxPartialError, type ToolboxOutput } from './toolboxArtifacts';

export async function prepareImageTool(id: string, p: Record<string, unknown>, c: ToolboxRunContext): Promise<(task: string) => Promise<ToolboxOutput>> {
    const signal = new AbortController().signal;
    const source = p.source ? await c.image(Number(p.source)) : undefined;
    const hasDraw = id !== 'asset-flow' || (p.steps as { kind: string }[]).some(s => s.kind === 'draw');
    const model = hasDraw ? c.model(p) : undefined;
    const config = model?.config;
    const modelFields = { modelId: config?.id || '', resolution: model?.resolution || '2K', ratio: model?.ratio || 'Auto', group: model?.platformGroup || 'auto', savedApiKeyId: '' };
    const { loadLocalImage, localImageBlob } = await import('../localEdit/localEditRuntime');
    if (id === 'hd2d-character') {
        const { parseHd2dDraft, hd2dProblem, actionsWithPoses } = await import('../hd2dCharacter/hd2dCharacter'), runtime = await import('../hd2dCharacter/hd2dCharacterRuntime');
        const draft = parseHd2dDraft(JSON.stringify({ ...modelFields, description: p.description, reference: source, size: p.size, matte: { mode: p.matte, color: p.color, tolerance: p.tolerance, quantize: p.quantize, colors: p.colors } }));
        const issue = hd2dProblem(draft); if (issue) throw new Error(issue);
        return async task => {
            const generated = await runtime.generateHd2dCharacter(draft, config!, c.editImage, signal, c.progress, String(p.ratio || model?.ratio || '9:16'));
            const rendered = await runtime.renderHd2dCharacter(generated.blob, draft);
            return imageOutput(rendered.sheet, task, [{ name: 'original.png', blob: generated.blob }, { name: 'action.gif', blob: rendered.gif }, { name: 'godot-4.zip', blob: rendered.zip }], { prompt: generated.prompt, animations: actionsWithPoses(rendered.width, rendered.height).length });
        };
    }
    if (id === 'starter-character') {
        const { parseStarterDraft, starterProblem } = await import('../starterCharacter/starterCharacter'), runtime = await import('../starterCharacter/starterCharacterRuntime');
        const draft = parseStarterDraft(JSON.stringify({ ...modelFields, description: p.description, reference: source, matte: { color: p.color, tolerance: p.tolerance, holes: p.holes } }));
        const issue = starterProblem(draft); if (issue) throw new Error(issue);
        return async task => {
            const generated = await runtime.generateStarter(draft, config!, c.editImage, signal, c.progress);
            const processed = await runtime.starterWorker({ source: generated.blob, options: draft.matte }, signal, c.progress);
            if (c.canvasOutput) {
                const variant = processed.variants.find(v => v.size === c.canvasOutput!.characterSize);
                if (!variant) throw new Error('未生成指定尺寸的像素角色');
                return imageOutput(variant.blob, task, [], { size: variant.size });
            }
            return imageOutput(processed.variants.at(-1)!.blob, task, [{ name: 'original.png', blob: generated.blob }, ...processed.variants.map(v => ({ name: `character-${v.size}.png`, blob: v.blob }))], { prompt: generated.prompt, stats: processed.stats });
        };
    }
    if (id === 'pixel-character') {
        const { parsePixelCharacterDraft, pixelCharacterPrompt, processPixelCharacter } = await import('../pixelCharacter/pixelCharacter');
        const draft = { ...parsePixelCharacterDraft(JSON.stringify(p)), ...modelFields, reference: source };
        if (!source && !draft.description.trim()) throw new Error('请提供角色参考图或描述');
        return async task => {
            const { default: templateUrl } = await import('../pixelCharacter/assets/template.png');
            const template = await loadLocalImage({ url: new URL(templateUrl, window.location.href).href });
            const ref = source ? await loadLocalImage(source) : undefined;
            let urls: string[] | null;
            try { urls = await c.editImage(template.toDataURL('image/png'), pixelCharacterPrompt(draft), config!, '1:1', draft.resolution, { rawPrompt: true, refImages: ref ? [ref.toDataURL('image/png')] : [], platformGroup: draft.group, sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' }, onProgress: c.progress }); }
            finally { template.width = template.height = 1; if (ref) ref.width = ref.height = 1; }
            if (!urls?.[0]) throw new Error('模型未返回原图');
            const image = await loadLocalImage({ url: urls[0] });
            try {
                const data = image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data;
                const { encodeDualAlphaPng } = await import('../dualAlpha/dualAlphaCore');
                const sheet = await encodeDualAlphaPng(processPixelCharacter(data, image.width, image.height), 256, 256);
                if (c.canvasOutput) return imageOutput(sheet, task, [], { columns: 8, rows: 4, count: 32, cellWidth: 32, cellHeight: 64 });
                return imageOutput(sheet, task, [{ name: 'original.png', blob: await localImageBlob(image) }]);
            } finally { image.width = image.height = 1; }
        };
    }
    if (id === 'eight-directions') {
        const logic = await import('../eightDirections/eightDirections'), runtime = await import('../eightDirections/eightDirectionsRuntime');
        const draft = { ...logic.defaultDirectionDraft(), ...p, ...modelFields, views: { front: source } };
        for (const key of ['back', 'left', 'right'] as const) if (p[key]) Object.assign(draft.views, { [key]: await c.image(Number(p[key])) });
        const issue = logic.directionInputProblem(draft); if (issue) throw new Error(issue);
        return async task => { const out = await runtime.generateDirectionSheet(draft, config!, c.editImage, () => true, c.progress, c.remoteTask); return canvasOutput(out.sheet, task, [], { warnings: out.warnings, prompt: out.prompt }); };
    }
    if (id === 'character-actions') {
        const logic = await import('../characterActions/characterActions'), runtime = await import('../characterActions/characterActionsRuntime');
        const action = logic.CHARACTER_ACTIONS.find(a => a.id === p.action); if (!action) throw new Error('未知动作，先检索动作知识库');
        const draft = { ...logic.defaultActionDraft(), ...p, ...modelFields, reference: source, selected: [action.id] };
        if (!source && !draft.description.trim()) throw new Error('需要角色参考图或角色描述；不能使用目录小牛替代');
        return async task => { const out = await runtime.generateActionFrames(action, draft, config!, c.editImage, () => true, c.progress, c.remoteTask); out.anchor.width = out.anchor.height = 1; return canvasOutput(out.sheet, task, [{ name: 'frames.json', blob: jsonBlob({ action, ...out.layout, fps: draft.fps }) }], { prompt: out.prompt }); };
    }
    if (id === 'free-sequence') {
        const { parseSequenceDraft } = await import('../freeSequence/freeSequence'), runtime = await import('../freeSequence/freeSequenceRuntime');
        const draft = { ...parseSequenceDraft(JSON.stringify(p)), ...modelFields, reference: source };
        if (!draft.description.trim()) throw new Error('动作描述不能为空');
        assertNormalized((p.post || {}) as Record<string, unknown>, draft.post, 'post');
        return async task => {
            const generated = await runtime.generateFreeSequence(draft, config!, c.editImage, signal, c.progress);
            const processed = await runtime.processFreeSequence({ source: generated.raw, draft, mode: 'process' }, signal, c.progress);
            if (c.canvasOutput) return imageOutput(processed.blob, task, [], {
                duration: draft.duration, loop: draft.loop, count: processed.cells.length,
                cells: processed.cells.map(({ sourceIndex, x, y, width, height, delayMs }) => ({ sourceIndex, x, y, width, height, delayMs })),
            });
            return imageOutput(processed.blob, task, [{ name: generated.original.name, blob: generated.original.blob }, { name: 'raw.png', blob: generated.raw }, { name: 'frames.json', blob: jsonBlob({ cells: processed.cells, digest: processed.digest, draft: { ...draft, reference: undefined } }) }]);
        };
    }
    if (id === 'map-stitch') {
        const { parseMapDraft } = await import('../mapStitch/mapStitch'), { generateMap } = await import('../mapStitch/mapStitchRuntime');
        const draft = { ...parseMapDraft(JSON.stringify(p)), ...modelFields, document: { media: source!, offsetX: 0, offsetY: 0, marks: [] } };
        if (!source || !draft.description.trim()) throw new Error('地图续接需要原图和扩展描述');
        return async task => { const out = await generateMap(draft, config!, c.editImage, signal, c.progress); return imageOutput(out.blob, task, [], { seam: out.seam, prompt: out.prompt }); };
    }
    if (id === 'local-edit') {
        const logic = await import('../localEdit/localEdit'), runtime = await import('../localEdit/localEditRuntime');
        const marks: import('../localEdit/localEdit').LocalMark[] = [];
        for (const raw of p.marks as Record<string, unknown>[]) {
            const mark = { ...logic.newLocalMark({ x: Number(raw.x), y: Number(raw.y) }, marks), ...raw, status: 'recognized' as const, material: logic.normalizeMaterial(raw.material as Partial<import('../localEdit/localEdit').MaterialParams>) } as import('../localEdit/localEdit').LocalMark;
            mark.replacement = raw.replacement ? await c.image(Number(raw.replacement)) : undefined; mark.texture = raw.texture ? await c.image(Number(raw.texture)) : undefined;
            if (raw.box && !logic.normalizeLocalBox(raw.box)) throw new Error('局部选区无效');
            marks.push(mark);
        }
        const project: import('../localEdit/localEdit').LocalEditProject = { version: 1, id: crypto.randomUUID(), name: source!.name, source: source!, width: source!.width, height: source!.height, marks, imageModelId: config!.id, chatModelId: '', imageGroup: modelFields.group, chatGroup: '', resolution: modelFields.resolution };
        logic.buildLocalEditPlan(project);
        return async task => { const out = await runtime.runLocalEdit(project, config!, c.editImage, c.progress); return imageOutput(await originalBlob({ ...source!, url: out.url, assetId: undefined }), task, [], { prompt: out.prompt }); };
    }
    if (id === 'layers') {
        const { runStudioLayerSplit } = await import('../../app/studioShell/studioLayerSplitRun');
        const regions = p.regions as { name: string; description: string; bbox: [number, number, number, number] }[];
        for (const r of regions) if (r.bbox[0] >= r.bbox[2] || r.bbox[1] >= r.bbox[3]) throw new Error('图层选区必须左<右、上<下');
        return async task => {
            const out = await runStudioLayerSplit({ imageUrl: source!.url, mode: 'regions', layerCount: regions.length, splitOptions: [], regions: regions.map((r, i) => ({ refId: String(i + 1), bbox: r.bbox })), regionPlans: regions.map((r, i) => ({ id: i + 1, name: r.name, description: r.description })), cutoutMode: p.cutoutMode === 'effect' ? 'effect' : 'subject', imageConfig: config!, imagePlatformGroup: modelFields.group, chatPlatformGroup: '', naturalWidth: source!.width, naturalHeight: source!.height, runEditImage: c.editImage, shouldCancel: () => false, onStatus: (_, n) => c.progress(n) });
            return layersOutput(out.blobs.map((blob, i) => ({ blob, name: out.names[i] })), task);
        };
    }
    if (id === 'cutout-repair') {
        const logic = await import('../cutoutRepair/cutoutRepair'), runtime = await import('../cutoutRepair/repairRun');
        const targets = p.targets as { name: string; description?: string; box: [number, number, number, number]; complete?: boolean }[];
        const layers = targets.map(t => { const box = logic.normalizeRepairBox(t.box); if (!box || JSON.stringify(box) !== JSON.stringify(t.box)) throw new Error('抠补选区必须为有效0–1矩形'); return { ...logic.newRepairLayer(box, t.name), description: t.description || t.name, complete: t.complete !== false }; });
        const project: import('../cutoutRepair/cutoutRepair').RepairProject = { version: 1, id: crypto.randomUUID(), name: source!.name, source: source!, width: source!.width, height: source!.height, layers, instruction: String(p.instruction || ''), extract: true, fill: p.fill !== false, imageModelId: config!.id, chatModelId: '', imageGroup: modelFields.group, chatGroup: '', imageResolution: modelFields.resolution };
        return async task => {
            const outputs: { name: string; blob: Blob }[] = [], errors: string[] = [];
            await runtime.runRepair({ project, config: config!, run: c.editImage, signal, onStatus: () => {}, onLayer: async (id, media) => { outputs.push({ name: layers.find(l => l.id === id)?.name || 'background', blob: await originalBlob({ ...source!, ...media, assetId: media.assetId }) }); }, onError: (id, message) => errors.push(`${id}: ${message}`) });
            if (errors.length) {
                if (!outputs.length) throw new Error(errors.join('；'));
                throw new ToolboxPartialError(errors.join('；'), await imageOutput(outputs[0].blob, task, outputs.map((out, i) => ({ ...out, name: `${i + 1}.png` })), { errors }));
            }
            return layersOutput(outputs, task);
        };
    }
    if (id === 'asset-flow') {
        const logic = await import('../assetFlow/assetFlow'), runtime = await import('../assetFlow/assetFlowRuntime');
        const rawSteps = p.steps as Record<string, unknown>[];
        const draft = logic.parseFlowDraft(JSON.stringify({ source, steps: rawSteps }));
        rawSteps.forEach((s, index) => assertNormalized(s, draft.steps[index], `steps[${index}]`));
        const problem = logic.flowProblem(draft); if (problem) throw new Error(problem);
        const steps = draft.steps.map(step => {
            if (step.kind !== 'draw') return step;
            const selected = c.model({ ...p, ratio: step.ratio, resolution: step.resolution });
            return { ...step, modelId: selected.config.id, ratio: selected.ratio, resolution: selected.resolution, group: selected.platformGroup || 'auto', savedApiKeyId: '' };
        });
        return async task => {
            const output = await runtime.runAssetFlow({ source, steps, activeId: steps[0].id }, config ? [config] : [], c.editImage, signal, c.progress);
            if (!output.length) throw new Error('素材流水线未产生图片');
            const blobs = await Promise.all(output.map(runtime.pixelsToPng));
            return imageOutput(blobs[0].blob, task, blobs.map((b, i) => ({ name: `output-${i + 1}.png`, blob: b.blob })));
        };
    }
    throw new Error(`没有图像执行器：${id}`);
}
