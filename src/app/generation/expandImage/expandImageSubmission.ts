import type { GenerationDocumentSession } from '../generationDocumentSession';
import { cloneImageUrlToOwnedBlobUrl } from '../../../utils/image';

export type ExpandDocumentLease = ReturnType<GenerationDocumentSession['lease']>;
export type ExpandSubmissionContext = { documentLease?: ExpandDocumentLease };
export type ExpandTaskCallbacks = {
    onSuccess: (urls: string[]) => void | Promise<void>;
    onRemoteTaskId?: (remoteTaskId: string) => void;
    onProgress?: (progress: number) => void;
    onError?: (error: Error) => void;
};
type Options = {
    documentSession?: GenerationDocumentSession;
    imageUrl: string;
    onStart?: (context: ExpandSubmissionContext) => ExpandTaskCallbacks | null | void;
    onClose: () => void;
    fallback?: ExpandTaskCallbacks;
    run: (url: string, callbacks: ExpandTaskCallbacks) => Promise<string[] | null>;
};

/** 请求持有独立素材和提交时回调；关闭编辑器只释放编辑器自己的图片。 */
export async function submitExpandImage(options: Options, io = {
    clone: cloneImageUrlToOwnedBlobUrl,
    release: (url: string) => URL.revokeObjectURL(url),
}) {
    const documentLease = options.documentSession?.lease();
    const valid = () => !documentLease || documentLease.isCurrent();
    let requestUrl = options.imageUrl, ownedUrl: string | null = null;
    let callbacks = options.fallback;
    let taskStarted = false;
    if (!valid()) return;
    try {
        if (/^(blob:|data:)/i.test(requestUrl)) {
            requestUrl = await io.clone(requestUrl);
            if (requestUrl.startsWith('blob:') && requestUrl !== options.imageUrl) ownedUrl = requestUrl;
        }
        if (!valid()) return;
        const started = options.onStart?.({ documentLease });
        if (started === null) return;
        taskStarted = Boolean(started);
        callbacks = started || callbacks;
        if (!callbacks) return;
        // 已派发任务的回调自己区分历史与画布归属；不能因切项目而跳过终态和释放。
        const callbacksActive = () => taskStarted || valid();
        const bound: ExpandTaskCallbacks = {
            onSuccess: urls => { if (callbacksActive()) return callbacks!.onSuccess(urls); },
            onRemoteTaskId: id => { if (callbacksActive()) callbacks!.onRemoteTaskId?.(id); },
            onProgress: value => { if (callbacksActive()) callbacks!.onProgress?.(value); },
            onError: error => { if (callbacksActive()) callbacks!.onError?.(error); },
        };
        options.onClose();
        if (!valid()) {
            bound.onError?.(new Error('画布项目已切换，本次扩图尚未派发'));
            return;
        }
        const urls = await options.run(requestUrl, bound);
        if (!urls?.length) throw new Error('扩图未返回结果');
        await bound.onSuccess(urls);
    } catch (error) {
        if (taskStarted || valid()) callbacks?.onError?.(error instanceof Error ? error : new Error('扩图失败'));
    } finally {
        if (ownedUrl) io.release(ownedUrl);
    }
}
