import type { CanvasNode } from '../../../../types';
import type { InputMediaPorts } from './mediaPorts';
import { createMediaSession } from './mediaSession';
import { planInputImageMediaChange } from './mediaChangePlan';
import { applyMediaDocumentPatch, mediaIdentity, mergeMediaPatch } from './mediaDocument';
import { commitCanvasNodes } from '../../../../app/nodeCommands/useCanvasDocumentState';
import { planLocalMediaPatch } from './localMediaPatch';
import type { ReplacedInputImageLocalCacheResult } from '../../../../utils/inputImageReplaceLocalCache';
import { collectInputImageOrderAliases } from '../../../../utils/upstreamInputImageMedia';
import { createFileImportCommand, type MediaTask, type MediaUpdate } from './createFileImportCommand';
import { defaultFileImportIO } from './fileImportIO';
import { createTransferImportCommand } from './createTransferImportCommand';
import { defaultTransferImportIO } from './transferImportIO';
import { createNativeFileImport, defaultNativeFileIO } from './nativeFileImport';
import { createClipboardImport } from './clipboardImport';
import {
    createInstantCanvasPreviewUrl,
    createInstantVideoPosterPreview,
    scheduleReleaseInstantCanvasPreviewUrl,
} from '../../../../utils/instantCanvasPreview';
import { calcInputImageNodeDisplaySize } from '../../../../utils/imageOptimizer';

export function createInputMediaCommands(get: () => InputMediaPorts) {
    const session = createMediaSession(get);
    let pendingUploadAliases: string[] = [];
    const pendingReceipts = new Set<{ observe: () => void; cancel: () => void }>();
    /** Async tools bind their original media; validation runs against the actual reducer node. */
    const commitGuarded = (source: CanvasNode, task: MediaTask, update: MediaUpdate, options?: {
        mediaChange?: boolean;
        matches?: (current: CanvasNode) => boolean;
    }): Promise<{
        node: CanvasNode | null; applied: boolean | null;
    }> => {
        const p = get(), startingNode = p.node, identity = mediaIdentity(source), lease = session.lease();
        const valid = () => lease() && task.valid();
        if (!valid() || mediaIdentity(p.node) !== identity) return Promise.resolve({ node: null, applied: false });
        const mediaChange = options?.mediaChange !== false;
        const raw = (node: CanvasNode) => typeof update === 'function' ? update(node) : update;
        const project = (node: CanvasNode) => mediaChange ? planInputImageMediaChange(node, raw(node)) : raw(node);
        const expected = mergeMediaPatch(source, project(source));
        // Let the ordinary media observer recognize our own committed result before the parent receipt runs.
        session.accept(expected);
        const reduce = (nodes: CanvasNode[]) => {
            if (!valid() || !nodes.some(node => node.id === source.id && mediaIdentity(node) === identity)) return { nodes, result: null };
            const next = applyMediaDocumentPatch(nodes, source.id, get().connections ?? [], project, [], mediaChange);
            return { nodes: next, result: next.find(node => node.id === source.id) ?? null };
        };
        return new Promise(resolve => {
            let settled = false;
            const finish = (node: CanvasNode | null, applied: boolean | null) => {
                if (settled) return;
                settled = true; pendingReceipts.delete(pending); resolve({ node, applied });
            };
            const pending = {
                // Disposal can interrupt a write after adoption but before its receipt is delivered.
                cancel: () => finish(null, null),
                observe: () => {},
            };
            pendingReceipts.add(pending);
            const receive = (result: CanvasNode | null) => {
                if (settled) return;
                const current = get().node;
                const accepted = result && valid() && mediaIdentity(current) === mediaIdentity(result);
                if (accepted && result.content !== source.content) {
                    p.io.invalidate(source.content || ''); p.io.invalidate(result.content || '');
                }
                finish(accepted ? current : null, result !== null);
            };
            const requested = raw(source), expectedIdentity = mediaIdentity(expected);
            const matches = (current: CanvasNode) => mediaIdentity(current) === expectedIdentity && (options?.matches ? options.matches(current) :
                Object.keys(requested).every(key => key === 'settings' || current[key as keyof CanvasNode] === expected[key as keyof CanvasNode]) &&
                Object.keys(requested.settings ?? {}).every(key => current.settings?.[key] === expected.settings?.[key] ||
                    JSON.stringify(current.settings?.[key]) === JSON.stringify(expected.settings?.[key])));
            // A draft already present in the document needs no state update to acknowledge closing.
            if (!mediaChange && matches(p.node)) { receive(p.node); return; }
            if (commitCanvasNodes(p.setNodes, reduce, receive)) return;
            // Standalone writers have no receipt port. Their next committed prop, observed in layout,
            // acknowledges the patch; never publish a preview from inside a replayable reducer.
            pending.observe = () => {
                const current = get().node;
                if (!valid()) { pending.cancel(); return; }
                if (current !== startingNode && matches(current)) receive(current);
                else if (mediaIdentity(current) !== identity && mediaIdentity(current) !== expectedIdentity) pending.cancel();
            };
            if (p.setNodes) p.setNodes(nodes => reduce(nodes).nodes);
            else {
                const patch = project(p.node);
                // Legacy updateNode merges settings. Send only changed keys, not a captured full snapshot.
                if (patch.settings) patch.settings = Object.fromEntries(Object.entries(patch.settings)
                    .filter(([key, value]) => value !== p.node.settings?.[key]));
                p.updateNode(source.id, patch);
            }
        });
    };
    const publish = (project: (node: CanvasNode) => Partial<CanvasNode>, aliases: string[] = [], remap = true, owner?: () => boolean) => {
        const p = get(), lease = session.lease(), id = p.node.id;
        const valid = () => lease() && (!owner || owner());
        if (!valid()) return;
        session.accept(mergeMediaPatch(p.node, project(p.node)));
        if (p.setNodes) {
            p.setNodes(previous => valid() ? applyMediaDocumentPatch(previous, id, get().connections || [], node => {
                const patch = project(node);
                session.accept(mergeMediaPatch(node, patch));
                return patch;
            }, aliases, remap) : previous);
        } else {
            p.updateNode(id, project(p.node));
        }
    };
    const commit = (update: MediaUpdate) => {
        const task = session.begin(); // every user media command supersedes older upload/cache work
        const p = get();
        if (!task.valid()) return task;
        const updates = typeof update === 'function' ? update(p.node) : update;
        if (updates.content !== undefined && updates.content !== p.node.content) {
            p.io.invalidate(p.node.content || '');
            p.io.invalidate(updates.content || '');
        }
        const aliases = pendingUploadAliases;
        pendingUploadAliases = [];
        publish(node => planInputImageMediaChange(node, typeof update === 'function' ? update(node) : update), aliases);
        return task;
    };
    const persistLocal = (source: Blob, fileName?: string, fitOrigin?: { width: number; height: number }) => {
        const p = get();
        if (!p.io.localMode() || !source || (source.type && !source.type.startsWith('image/'))) return;
        const task = session.begin(), original = fitOrigin ?? { width: p.node.width, height: p.node.height };
        if (!task.valid()) return;
        let previousFit: { width: number; height: number } | undefined;
        const apply = (result: ReplacedInputImageLocalCacheResult) => {
            if (!task.valid()) return;
            const priorFit = previousFit;
            publish(node => planLocalMediaPatch(node, result, original, priorFit));
            const patch = planLocalMediaPatch(p.node, result, original, previousFit);
            if (patch.width != null && patch.height != null) previousFit = { width: patch.width, height: patch.height };
            if (result.intrinsic) get().onIntrinsic(result.intrinsic);
            if (result.previewUrl) get().onLocalPreview(result.previewUrl);
        };
        void p.io.persist(p.node.id, source, { fileName, onInstantPreview: apply })
            .then(result => { if (result) apply(result); })
            .catch(error => { if (task.valid()) p.io.warn('换图落盘本地缓存失败', error); });
    };
    /** true means handled, including superseded uploads; callers must not start stale local fallbacks. */
    const uploadFile = async (file: File, extra?: { nodeName?: string; mediaType?: 'image' | 'video' | 'audio' }, owner?: MediaTask) => {
        const p = get();
        if (!p.io.ossEnabled()) return false;
        const task = owner ?? session.begin();
        if (!task.valid()) return true;
        pendingUploadAliases = [...new Set([...pendingUploadAliases, ...collectInputImageOrderAliases(p.node)])];
        const mediaType = extra?.mediaType ?? p.node.settings?.mediaType;
        const isImage = mediaType === 'image' || (!mediaType && file.type.startsWith('image/'));
        const isVideo = mediaType === 'video' || (!mediaType && file.type.startsWith('video/'));
        const { detectAnimatedImageBlob } = await import('../../../../utils/animatedImageDisplay');
        const animated = isImage ? await detectAnimatedImageBlob(file, file.name) : false;
        // 动图识别会异步读文件；旧操作失效后不得创建占位或继续上传。
        if (!task.valid()) return true;
        publish(() => ({ content: '', nodeName: extra?.nodeName,
            settings: { _ossUploading: true, mediaType,
                disableThumbnailCreationOnImport: true,
                ...(animated ? { animatedImage: true } : {}),
                _dropPreviewPending: isImage || isVideo } }), [], false, task.valid);
        const previewPromise = isImage
            ? createInstantCanvasPreviewUrl(file, `upload_preview_${p.node.id}`).then((url) =>
                url ? { url, width: 0, height: 0, asPoster: false } : null)
            : isVideo
              ? createInstantVideoPosterPreview(file, `upload_preview_${p.node.id}`).then((poster) =>
                    poster ? { url: poster.url, width: poster.width, height: poster.height, asPoster: true } : null)
              : Promise.resolve(null);
        void previewPromise.then((preview) => {
            if (!preview?.url || !task.valid()) return;
            publish((node) => {
                const current = typeof node.content === 'string' ? node.content : '';
                const hasRemote = /^https?:\/\//i.test(current);
                if (hasRemote) {
                    scheduleReleaseInstantCanvasPreviewUrl(preview.url);
                    return { settings: { _dropPreviewPending: false } };
                }
                const size =
                    preview.asPoster && preview.width > 0 && preview.height > 0
                        ? calcInputImageNodeDisplaySize(preview.width, preview.height)
                        : null;
                return {
                    ...(preview.asPoster
                        ? { videoPosterUrl: preview.url }
                        : { content: current || preview.url }),
                    ...(size ? { width: size.width, height: size.height } : {}),
                    settings: {
                        _canvasDisplayPreviewUrl: preview.url,
                        _useCanvasPreviewDisplay: true,
                        _dropPreviewPending: false,
                        ...(preview.asPoster
                            ? {
                                videoPosterUrl: preview.url,
                                ...(preview.width > 0 && preview.height > 0
                                    ? { imageSize: `${preview.width}×${preview.height}` }
                                    : {}),
                            }
                            : {}),
                    },
                };
            }, [], false, task.valid);
        });
        try {
            const result = await p.io.upload(file);
            if (!task.valid()) {
                void previewPromise.then((preview) => {
                    if (preview?.url) scheduleReleaseInstantCanvasPreviewUrl(preview.url);
                });
                return true;
            }
            const livePreview = String(
                (get().node.settings as Record<string, unknown> | undefined)?._canvasDisplayPreviewUrl || '',
            ).trim();
            const patch = p.io.ossPatch(result, { hasCustomSize: undefined,
                videoFileName: result.mediaType === 'video' ? file.name : undefined,
                musicTitle: result.mediaType === 'audio' ? extra?.nodeName : undefined,
                _dropPreviewPending: false,
                ...(animated ? { animatedImage: true } : {}),
                ...(livePreview && !animated
                    ? {
                        _canvasDisplayPreviewUrl: livePreview,
                        _useCanvasPreviewDisplay: true,
                        ...(result.mediaType === 'video' ? { videoPosterUrl: livePreview } : {}),
                    }
                    : {}) });
            commit({ content: patch.content, nodeName: extra?.nodeName,
                videoPosterUrl: patch.videoPosterUrl || (result.mediaType === 'video' && livePreview ? livePreview : undefined),
                settings: { ...patch.settings, mediaType: result.mediaType ?? extra?.mediaType } });
            return true;
        } catch (error) {
            void previewPromise.then((preview) => {
                if (preview?.url) scheduleReleaseInstantCanvasPreviewUrl(preview.url);
            });
            if (!task.valid()) return true;
            p.io.warn('全局 OSS 上传失败', error);
            publish(() => ({ settings: { _ossUploading: false, _dropPreviewPending: false } }), [], true, task.valid);
            return false;
        }
    };
    const importFile = createFileImportCommand({ node: () => get().node, begin: session.begin,
        io: () => get().fileIO ?? defaultFileImportIO, upload: uploadFile, commit, persist: persistLocal,
        warn: (message, error) => get().io.warn(message, error) });
    const importTransfer = createTransferImportCommand({ node: () => get().node, begin: session.begin,
        io: () => get().transferIO ?? defaultTransferImportIO, material: () => get().resolveMaterialLibraryDrop,
        commit, patch: (task, update) => publish(update, [], false, task.valid), file: importFile,
        warn: (message, error) => get().io.warn(message, error) });
    const pickNativeFile = createNativeFileImport({ begin: session.begin, checkpoint: session.checkpoint,
        node: () => get().node, io: () => get().nativeIO ?? defaultNativeFileIO,
        importFile, warn: (message, error) => get().io.warn(message, error) });
    const importClipboard = createClipboardImport({ begin: session.begin, node: () => get().node,
        read: path => (get().nativeIO ?? defaultNativeFileIO).read(path), file: importFile,
        warn: (message, error) => get().io.warn(message, error) });
    return { session: { ...session,
        observe() { session.observe(); for (const pending of [...pendingReceipts]) pending.observe(); },
        clear() { pendingUploadAliases = []; session.clear(); for (const pending of [...pendingReceipts]) pending.cancel(); },
        dispose() { pendingUploadAliases = []; session.dispose(); for (const pending of [...pendingReceipts]) pending.cancel(); },
    }, commit, commitGuarded, persistLocal, uploadFile, importFile, importTransfer, pickNativeFile, importClipboard };
}
