import { copyImageBitmapPixels, describeLocalInferenceFailure } from '../../utils/originCleanImage';

type MattingBeginResult = { backend: 'webgpu' | 'wasm' | string };
type MattingFrameResult = { rgba: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };
type Pending = {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
};

let worker: Worker | null = null;
let sessionReady = false;
const pendingRequests = new Map<string, Pending>();

export function isMattingSessionReady(): boolean {
    return sessionReady && !!worker;
}

function ensureWorker(): Worker {
    if (worker) return worker;
    worker = new Worker(new URL('./matting-engine.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', handleWorkerMessage);
    worker.addEventListener('error', handleWorkerFailure);
    worker.addEventListener('messageerror', handleWorkerFailure);
    return worker;
}

function handleWorkerMessage(e: MessageEvent) {
    const { type, id, rgba, width, height, backend, message } = e.data || {};
    const pending = pendingRequests.get(id);
    if (!pending) return;

    if (type === 'frame_done') {
        pendingRequests.delete(id);
        pending.resolve({ rgba, width, height });
        return;
    }
    if (type === 'begin_done') {
        pendingRequests.delete(id);
        pending.resolve({ backend });
        return;
    }
    if (type === 'end_done') {
        pendingRequests.delete(id);
        pending.resolve(undefined);
        return;
    }
    if (type === 'error') {
        pendingRequests.delete(id);
        pending.reject(Error(message || '本地抠图失败'));
    }
}

function handleWorkerFailure(e: Event) {
    const err = Error((e as ErrorEvent)?.message || '本地抠图 Worker 异常退出');
    for (const item of pendingRequests.values()) item.reject(err);
    pendingRequests.clear();
    if (worker) {
        worker.removeEventListener('message', handleWorkerMessage);
        worker.removeEventListener('error', handleWorkerFailure);
        worker.removeEventListener('messageerror', handleWorkerFailure);
        worker.terminate();
        worker = null;
    }
    sessionReady = false;
}

function callMattingWorker(
    type: string,
    payload: Record<string, unknown> = {},
    transfer: Transferable[] = [],
): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const id = crypto.randomUUID();
        pendingRequests.set(id, { resolve, reject });
        ensureWorker().postMessage({ type, id, ...payload }, transfer);
    });
}

export async function beginMattingJob(
    model?: { bytes: Uint8Array; backend: string },
): Promise<MattingBeginResult> {
    const reuse = sessionReady && !!worker;
    const bytes = reuse ? undefined : model?.bytes;
    const transfer: Transferable[] = bytes?.buffer ? [bytes.buffer] : [];
    try {
        const result = (await callMattingWorker(
            'begin',
            { modelBytes: bytes, preferredBackend: model?.backend || 'wasm' },
            transfer,
        )) as MattingBeginResult;
        sessionReady = true;
        return result;
    } catch (err) {
        sessionReady = false;
        throw err;
    }
}

export function matteImagePixels(image: ImageData): Promise<MattingFrameResult> {
    return callMattingWorker(
        'frame',
        { image: { data: image.data, width: image.width, height: image.height } },
        [image.data.buffer],
    ) as Promise<MattingFrameResult>;
}

export function matteImageFrame(bitmap: ImageBitmap): Promise<MattingFrameResult> {
    let image: ImageData;
    try {
        image = copyImageBitmapPixels(bitmap);
    } catch (error) {
        bitmap.close();
        throw new Error(describeLocalInferenceFailure(error, '源画面无法交给本地模型处理，请重试'));
    }
    bitmap.close();
    return matteImagePixels(image);
}

export function endMattingJob(): Promise<void> {
    return callMattingWorker('end') as Promise<void>;
}
