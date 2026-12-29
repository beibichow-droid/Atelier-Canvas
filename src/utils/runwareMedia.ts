import { getRunwareModel, runwareDimensionPairs, runwareSchemaError, schemaOptions } from '../config/runwareModels';
import { KLING_45_RUNWARE_ID } from './kling45Fal';

type MediaInput = { modelName: string; prompt: string; ratio: string; resolution: string; duration?: string; seed?: number; refImages: string[];
    refVideos?: string[]; refAudios?: string[]; draftId?: string; mask?: string; settings?: Record<string, unknown>; quality?: string };
type Assets = { getBlob: (url: string) => Promise<Blob>; toDataUrl: (blob: Blob) => Promise<string>; toRemoteUrl: (url: string, type?: 'image' | 'video' | 'audio') => Promise<string> };

export async function buildRunwareMediaTask(input: MediaInput, assets: Assets): Promise<Record<string, unknown>> {
    const model = getRunwareModel(input.modelName);
    if (!model || (model.type !== 'Image' && model.type !== 'Video')) throw new Error('未收录此 Runware 媒体模型');
    const props = model.request.properties, supported = props.inputs?.properties || {}, settings = input.settings || {};
    const task: Record<string, any> = { taskType: props.taskType.const, taskUUID: crypto.randomUUID(), model: model.air, includeCost: true, deliveryMethod: 'async' };
    const kling45 = `runware:${model.doc}` === KLING_45_RUNWARE_ID;
    if (kling45 && input.draftId) {
        return { ...task, inputs: { draftId: input.draftId }, resolution: '1080p' };
    }
    if (props.positivePrompt && (input.prompt || !kling45)) task.positivePrompt = input.prompt;
    if (props.numberResults) task.numberResults = 1;
    if (props.outputType) task.outputType = 'URL';
    if (props.seed && input.seed !== undefined) task.seed = input.seed;
    if (props.duration) task.duration = kling45 && input.duration === '自适应' ? 'auto'
        : input.duration && input.duration !== 'Auto' ? parseFloat(input.duration) : props.duration.default ?? schemaOptions(props.duration)[0] ?? 5;
    const inputs: Record<string, any> = {};
    const frames = model.type === 'Video' && !!supported.frameImages && (settings.customVideoMode === 'first' || settings.customVideoMode === 'frames' || !supported.referenceImages);
    if ((settings.customVideoMode === 'first' || settings.customVideoMode === 'frames') && !input.refImages.length) throw new Error('首帧模式需要连接首帧图片');
    const imageField = frames ? 'frameImages' : supported.referenceImages ? 'referenceImages' : supported.image ? 'image' : 'seedImage';
    if (input.refImages.length) {
        if (!supported[imageField]) throw new Error('此 Runware 型号不支持参考图');
        const selected = frames && settings.customVideoMode === 'first' ? input.refImages.slice(0, 1) : input.refImages;
        if (settings.customVideoMode === 'frames' && selected.length !== 2) throw new Error('首尾帧模式需要连接首帧和尾帧两张图片');
        const converted = await Promise.all(selected.map(async url => model.type === 'Image' ? assets.toDataUrl(await assets.getBlob(url)) : assets.toRemoteUrl(url)));
        inputs[imageField] = supported[imageField].type === 'array' ? converted : converted.length === 1 ? converted[0] : (() => { throw new Error('此 Runware 型号只支持一张输入图片'); })();
    }
    for (const [kind, urls, plural, singular] of [
        ['video', input.refVideos || [], 'referenceVideos', 'video'], ['audio', input.refAudios || [], 'referenceAudios', 'audio'],
    ] as const) {
        if (!urls.length) continue;
        const field = supported[plural] ? plural : singular;
        if (!supported[field] || frames) throw new Error(`当前 Runware 模式不支持参考${kind === 'video' ? '视频' : '音频'}`);
        const converted = await Promise.all(urls.map(url => assets.toRemoteUrl(url, kind)));
        if (supported[field].type !== 'array' && converted.length !== 1) throw new Error('此 Runware 型号只支持一个该类素材');
        inputs[field] = supported[field].type === 'array' ? converted : converted[0];
    }
    if (input.mask) {
        if (!supported.maskImage) throw new Error('此 Runware 型号不支持蒙版');
        inputs.maskImage = await assets.toDataUrl(await assets.getBlob(input.mask));
    }
    if (Object.keys(inputs).length) task.inputs = inputs;
    const nativeSettings: Record<string, unknown> = {};
    const quality = input.quality || settings.gptImageQuality;
    if (quality && props.settings?.properties?.quality) nativeSettings.quality = quality;
    if (props.settings?.properties?.background && settings.gptImageBackground) {
        nativeSettings.background = settings.gptImageBackground;
        if (settings.gptImageBackground === 'transparent') task.outputFormat = 'PNG';
    }
    if (props.settings?.properties?.audio) {
        const audio = settings.customVideoAudio ?? props.settings.properties.audio.default;
        if (typeof audio === 'boolean') nativeSettings.audio = audio;
    }
    // 固定任务的型号（如 HappyWan Prime 延长）：settings.operation 为常量，直接带上。
    const fixedOperation = props.settings?.properties?.operation?.const;
    if (typeof fixedOperation === 'string') nativeSettings.operation = fixedOperation;
    if (Object.keys(nativeSettings).length) task.settings = nativeSettings;
    if (props.providerSettings) {
        for (const [provider, schema] of Object.entries<any>(props.providerSettings.properties || {})) {
            for (const field of ['audio', 'generateAudio', 'sound']) if (schema.properties?.[field]) {
                const audio = settings.customVideoAudio ?? schema.properties[field].default;
                if (typeof audio === 'boolean') task.providerSettings = { ...task.providerSettings, [provider]: { [field]: audio } };
            }
        }
    }
    const [rw, rh] = (input.ratio === 'Auto' ? model.type === 'Video' ? '16:9' : '1:1' : input.ratio).split(':').map(Number);
    if (!(rw > 0 && rh > 0)) throw new Error('请选择有效的生成比例');
    const resolution = input.resolution === 'Auto' ? props.resolution?.default || (model.type === 'Video' ? '720p' : '1K') : input.resolution;
    const pixels = /k$/i.test(resolution) ? parseFloat(resolution) * 1024 : parseFloat(resolution);
    const target = Number.isFinite(pixels) ? pixels : model.type === 'Video' ? 720 : 1024;
    const pairs = runwareDimensionPairs(model).filter(([w, h]) => Math.abs(Math.log(w / h / (rw / rh))) < 0.08);
    const score = ([w, h]: number[]) => Math.abs(Math.log((model.type === 'Video' ? Math.min(w, h) : Math.sqrt(w * h)) / target));
    pairs.sort((a, b) => score(a) - score(b));
    // Fixed pairs can belong to another mode (e.g. LTX reframe sizes), so computed sizes always follow as fallbacks.
    // Steps beyond the top-level multipleOf cover conditional rules such as LTX text mode's multiples of 64.
    {
        const areaBounds = model.constraints.find(item => item.operation === 'area');
        const ratio = rw / rh;
        const area = Math.min(areaBounds?.maximum ?? Infinity, Math.max(areaBounds?.minimum ?? 0, model.type === 'Video' ? target ** 2 * Math.max(ratio, 1 / ratio) : target ** 2));
        const limit = Math.min(props.width?.maximum || Infinity, props.height?.maximum || Infinity);
        const scale = Math.min(1, limit / Math.max(Math.sqrt(area * ratio), Math.sqrt(area / ratio)));
        for (const step of [...new Set([props.width?.multipleOf || 8, 16, 32, 64])]) {
            for (const adjustment of [0, 1, -1, 2]) {
                const pair = [Math.round(Math.sqrt(area * ratio) * scale / step + adjustment) * step, Math.round(Math.sqrt(area / ratio) * scale / step + adjustment) * step];
                if (!pairs.some(item => item[0] === pair[0] && item[1] === pair[1])) pairs.push(pair);
            }
        }
    }
    const candidates: Record<string, any>[] = [];
    // Frame-based models can derive dimensions from the source; resolution and explicit sizes are often mutually exclusive.
    if ((inputs.frameImages || (inputs.video && typeof fixedOperation === 'string') || (kling45 && input.ratio === 'Auto')) && props.resolution) candidates.push({ ...task, resolution });
    for (const [width, height] of pairs) candidates.push({ ...task, width, height });
    // Last resort: edit models such as FIBO 2.0 Edit forbid explicit sizes with one input image and follow its size.
    candidates.push(task);
    const errorFor = (candidate: Record<string, any>) => {
        const error = runwareSchemaError(model.request, candidate);
        if (error) return error;
        for (const constraint of model.constraints) {
            if (!candidate.width || !candidate.height) continue;
            const value = constraint.operation === 'area' ? candidate.width * candidate.height : candidate.width / candidate.height;
            if (value < (constraint.minimum ?? -Infinity) || value > (constraint.maximum ?? Infinity)) return '输出尺寸超过此 Runware 型号的面积或比例限制';
        }
        return undefined;
    };
    const selected = candidates.find(candidate => !errorFor(candidate));
    if (!selected) throw new Error(`${model.label}：${errorFor(candidates[0] || task) || '所选参数组合不受支持'}`);
    return selected;
}
