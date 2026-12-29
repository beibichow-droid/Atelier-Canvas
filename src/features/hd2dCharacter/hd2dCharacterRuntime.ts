import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { loadLocalImage } from '../localEdit/localEditRuntime';
import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import type { ProcessImage } from '../gameImageProcess/gameImageProcess';
import { actionGif, actionsFor, buildGodotZip, composeHd2dSheet, hd2dProblem, hd2dPrompt, sheetSpec, type Hd2dDraft } from './hd2dCharacter';

export type Hd2dGeneration = { blob: Blob; width: number; height: number; prompt: string };
export type Hd2dRender = { sheet: Blob; gif: Blob; zip: Blob; width: number; height: number };

export async function pixelsFromBlob(blob: Blob): Promise<ProcessImage> {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); throw new Error('无法读取图集像素。'); }
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, width, height).data;
    bitmap.close(); canvas.width = canvas.height = 1;
    return { data, width, height };
}

function runModel(source: string, prompt: string, draft: Hd2dDraft, config: ApiConfig, run: EditImageRunner, signal: AbortSignal, progress: (value: number) => void, ratio: string, refs: string[]) {
    signal.throwIfAborted();
    return new Promise<string[] | null>((resolve, reject) => {
        let task = '', receiving = true;
        const cancelRemote = () => { if (task) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: task } })); };
        const stop = () => { receiving = false; cancelRemote(); reject(new DOMException('已停止等待动作图集。', 'AbortError')); };
        signal.addEventListener('abort', stop, { once: true });
        void Promise.resolve().then(() => run(source, prompt, { ...config }, ratio, draft.resolution, { rawPrompt: true, preserveImageDimensions: true, refImages: refs, platformGroup: draft.group || undefined, savedApiKeyId: draft.savedApiKeyId || undefined,
            sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' }, onRemoteTaskId: id => { task = id; if (signal.aborted) cancelRemote(); }, onProgress: value => { if (receiving && !signal.aborted) progress(value); } })).then(resolve, reject).finally(() => { receiving = false; signal.removeEventListener('abort', stop); });
    });
}

export async function generateHd2dCharacter(draft: Hd2dDraft, config: ApiConfig, run: EditImageRunner, signal: AbortSignal, progress: (value: number) => void, ratio: string): Promise<Hd2dGeneration> {
    const problem = hd2dProblem(draft); if (problem) throw new Error(problem);
    const spec = sheetSpec(draft.size);
    const plate = document.createElement('canvas');
    plate.width = spec.width; plate.height = spec.height;
    const color = draft.matte.mode === 'white' ? '#ffffff' : draft.matte.mode === 'black' ? '#000000' : draft.matte.color;
    let reference: HTMLCanvasElement | undefined;
    try {
        const context = plate.getContext('2d'); if (!context) throw new Error('无法准备动作图集画布。');
        context.fillStyle = color; context.fillRect(0, 0, spec.width, spec.height);
        reference = draft.reference ? await loadLocalImage(draft.reference) : undefined; signal.throwIfAborted();
        const prompt = hd2dPrompt(draft);
        const urls = await runModel(plate.toDataURL('image/png'), prompt, draft, config, run, signal, progress, ratio, reference ? [reference.toDataURL('image/png')] : []);
        signal.throwIfAborted();
        if (!urls?.[0]) throw new Error('模型没有返回动作图集，已有成果已保留。');
        const blob = await matteOriginalBlob({ url: urls[0], width: 1, height: 1 }); signal.throwIfAborted();
        const bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
        if (width < 16 || height < 16 || width * height > 16777216) throw new Error('模型返回的图集尺寸无效，请检查图像模型设置。');
        return { blob, width, height, prompt };
    } finally { plate.width = plate.height = 1; if (reference) reference.width = reference.height = 1; }
}

export async function renderHd2dCharacter(source: Blob, draft: Hd2dDraft): Promise<Hd2dRender> {
    const image = composeHd2dSheet(await pixelsFromBlob(source), draft);
    const { encodeDualAlphaPng } = await import('../dualAlpha/dualAlphaCore');
    const sheet = await encodeDualAlphaPng(image.data, image.width, image.height);
    const action = actionsFor(image.width, image.height)[0];
    if (!action) throw new Error('整理后的图集尺寸无效。');
    return { sheet, gif: actionGif(image, action), zip: await buildGodotZip(sheet, image.width, image.height), width: image.width, height: image.height };
}

export async function exportHd2dAction(sheet: Blob, actionLabel: string) {
    const image = await pixelsFromBlob(sheet);
    const actions = actionsFor(image.width, image.height);
    const action = actions.find(item => item.label === actionLabel) || actions[0];
    if (!action) throw new Error('这张图不是 384×832 或 640×896 的标准动作图集。');
    return { gif: actionGif(image, action), zip: await buildGodotZip(sheet, image.width, image.height), label: action.label };
}
