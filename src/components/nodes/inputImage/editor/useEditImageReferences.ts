import { useLayoutEffect, useMemo, useRef } from 'react';
import type { InputImageNodeProps } from '../inputImageNodeTypes';
import type { CanvasNode } from '../../../../types';
import type { AssetAtMentionItem } from '../../../UI/PromptTextareaWithAssetAtMention';
import type { useInputImageMediaCommands } from '../media/useInputImageMediaCommands';
import { contentStore } from '../../../../utils/contentStore';
import { isGlobalOssUploadEnabled } from '../../../../utils/mediaHostingOss';
import { mergeConnectedReferenceUrls } from '../../../../utils/connectedReferenceStripUtils';
import { resolveInputImageUrlForDownstream } from '../../../../utils/globalOssMaterial';
import { getGenImageVideoOutputUrlAndAssetId } from '../../../../utils/genNodeOutputUrl';
import { generateId } from '../../../../utils/helpers';
import { EDIT_IMAGE_MAX_REFERENCES } from './editImageDomain';

type Ports = Pick<InputImageNodeProps, 'node' | 'nodes' | 'connections' | 'setConnections' |
    'getConnectedInputImages' | 'getMaterialLibraryPreviewUrl'> & {
    mediaCommands: ReturnType<typeof useInputImageMediaCommands>;
    resolveEditImageMediaForApi: (url: string) => Promise<string>;
    setEditImageError: (message: string | null) => void;
};

export function appendReferencePatch(node: CanvasNode, urls: string[], connectedCount: number) {
    const current = ((node.settings?.editImageReferenceImages as string[] | undefined) || []).filter(Boolean);
    const room = Math.max(0, EDIT_IMAGE_MAX_REFERENCES - connectedCount - current.length);
    return { settings: { editImageReferenceImages: [...current, ...urls.filter(Boolean).slice(0, room)] } };
}

export function useEditImageReferenceList({ node, nodes, connections, getConnectedInputImages }:
    Pick<Ports, 'node' | 'nodes' | 'connections' | 'getConnectedInputImages'>) {
    const editImageUploadedRefs = useMemo(() =>
        ((node.settings?.editImageReferenceImages as string[] | undefined) || []).filter(Boolean),
    [node.settings?.editImageReferenceImages]);
    const editImageConnectedRefs = useMemo(() => (getConnectedInputImages?.(node.id) || []).filter(Boolean),
        [getConnectedInputImages, node.id, connections, nodes]);
    const editImageAllRefs = useMemo(() => mergeConnectedReferenceUrls({
        fromConnections: editImageConnectedRefs, fromSettings: editImageUploadedRefs,
        order: node.settings?.editImageInputImageOrder as string[] | undefined,
    }).slice(0, EDIT_IMAGE_MAX_REFERENCES), [editImageConnectedRefs, editImageUploadedRefs, node.settings?.editImageInputImageOrder]);
    const editImagePromptReferenceItems = useMemo(() => editImageAllRefs.map((url, index) => ({
        position1Based: index + 1, mediaType: 'image' as const, nodeName: `参考图${index + 1}`, thumbSrc: url,
    })), [editImageAllRefs]);
    return { editImageUploadedRefs, editImageConnectedRefs, editImageAllRefs, editImagePromptReferenceItems };
}

const referenceIO = {
    uploadEnabled: isGlobalOssUploadEnabled,
    store: (url: string) => contentStore.storeImageUrlAsRef(url),
    async paste(url: string) {
        const response = await fetch(url), blob = await response.blob();
        if (!blob.type.startsWith('image/')) return null;
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    },
    async material(asset: NonNullable<AssetAtMentionItem['materialAsset']>) {
        const { resolveMaterialLibraryAssetForCanvas } = await import('../../../../utils/materialLibraryCanvasResolve');
        return resolveMaterialLibraryAssetForCanvas(asset);
    },
};

/** Capture before a child awaits, then merge against the actual committed source, never old settings. */
export function createEditImageReferenceCommands(get: () => Ports, io = referenceIO) {
    const source = get().node, task = get().mediaCommands.session.checkpoint();
    const append = async (urls: string[]) => {
        if (!urls.length || !task.valid()) return;
        const ports = get();
        const refs = io.uploadEnabled() ? await Promise.all(urls.map(async url => {
            try { return await ports.resolveEditImageMediaForApi(url); } catch { return url; }
        })) : urls;
        if (!task.valid()) return;
        const connectedCount = (get().getConnectedInputImages?.(source.id) || []).filter(Boolean).length;
        const current = (get().node.settings?.editImageReferenceImages as string[] | undefined) || [];
        if (current.filter(Boolean).length + connectedCount >= EDIT_IMAGE_MAX_REFERENCES) {
            get().setEditImageError(`参考图最多 ${EDIT_IMAGE_MAX_REFERENCES} 张（含连线参考）`);
            return;
        }
        await get().mediaCommands.commitGuarded(source, task,
            node => appendReferencePatch(node, refs, (get().getConnectedInputImages?.(source.id) || []).filter(Boolean).length),
            { mediaChange: false, matches: node => {
                const stored = (node.settings?.editImageReferenceImages as string[] | undefined) || [];
                // Concurrent appends may be batched into one committed prop in legacy writers.
                return refs.filter(Boolean).every(url => stored.includes(url)) ||
                    stored.length + (get().getConnectedInputImages?.(source.id) || []).filter(Boolean).length >= EDIT_IMAGE_MAX_REFERENCES;
            } });
    };
    return {
        appendEditImageUploadedRefs: append,
        async handleEditImageRefPaste(text: string) {
            const url = text.trim();
            if (!/^https?:\/\//i.test(url) || !task.valid()) return false;
            try {
                get().setEditImageError(null);
                const data = await io.paste(url);
                if (!data || !task.valid()) return false;
                const stored = await io.store(data);
                if (!task.valid()) return false;
                await append([stored]);
                return task.valid();
            } catch {
                if (task.valid()) get().setEditImageError('无法从链接加载参考图');
                return false;
            }
        },
        async handleEditImageSelectAssetAtMention(item: AssetAtMentionItem) {
            if (!task.valid()) return;
            const ports = get();
            if (item.fromCanvas && item.sourceCanvasNodeId) {
                const sourceId = item.sourceCanvasNodeId;
                if (sourceId === source.id || !ports.setConnections) return;
                const reference = ports.nodes?.find(node => node.id === sourceId);
                if (!reference) return;
                if (reference.type === 'input-image') {
                    if (!resolveInputImageUrlForDownstream(reference)) return;
                } else if (reference.type === 'gen-image' || reference.type === 'gen-video') {
                    if (!getGenImageVideoOutputUrlAndAssetId(reference)?.url) return;
                } else return;
                const id = generateId();
                ports.setConnections(previous => !task.valid() || previous.some(connection =>
                    connection.from === sourceId && connection.to === source.id && (!connection.inputType || connection.inputType === 'default'))
                    ? previous : [...previous, { id, from: sourceId, to: source.id, inputType: 'default' }]);
                return;
            }
            if (!item.materialAsset) return;
            const resolved = await io.material(item.materialAsset);
            if (!task.valid()) return;
            let url = resolved?.content || item.thumbnailUrl || '';
            if (!url && ports.getMaterialLibraryPreviewUrl) url = (await ports.getMaterialLibraryPreviewUrl(item.materialAsset)) || '';
            if (!url || !task.valid()) return;
            const stored = contentStore.isContentRef(url) || /^(blob:|data:)/.test(url) ? url : await io.store(url);
            if (task.valid()) await append([stored]);
        },
    };
}

export function useEditImageReferenceCommands(ports: Ports, io = referenceIO) {
    const latest = useRef(ports);
    let captured: ReturnType<typeof createEditImageReferenceCommands> | undefined;
    useLayoutEffect(() => {
        latest.current = ports;
        captured = createEditImageReferenceCommands(() => latest.current, io);
    });
    return {
        appendEditImageUploadedRefs: (urls: string[]) => captured?.appendEditImageUploadedRefs(urls) ?? Promise.resolve(),
        handleEditImageRefPaste: (text: string) => captured?.handleEditImageRefPaste(text) ?? Promise.resolve(false),
        handleEditImageSelectAssetAtMention: (item: AssetAtMentionItem) => captured?.handleEditImageSelectAssetAtMention(item) ?? Promise.resolve(),
    };
}
