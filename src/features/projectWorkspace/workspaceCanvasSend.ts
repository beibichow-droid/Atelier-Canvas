import { buildLocalSkillDropNode } from '../../app/assetDrop/assetDropNodes';
import { parseCanvasSizeLabel } from '../../app/appPureHelpers';
import { OPENROUTER_SEEDANCE_25_MODEL_ID } from '../../config/openRouterVideoModels';
import type { CanvasNode, Connection } from '../../types';
import { buildReferenceStripFromConnections } from '../../utils/connectedReferenceStripUtils';
import { isOssListCoverObjectUrl, normalizeOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import { buildInputImageCanvasDropFromOss, type InputImageCanvasDropResult } from '../../utils/inputImageCanvasDrop';
import { isLocalSkillImageFile } from '../../utils/localSkillAssetKinds';
import { resolveLocalSkillImageForCanvas } from '../../utils/localSkillCanvasDrop';
import { createNode } from '../../utils/nodeFactory';
import { OSS_REMOTE_URL_SETTING_KEY } from '../../utils/ossNodeSettingsKeys';
import type { BoardSendItem, BoardSendPlan } from './workspaceBoardSend';
import { normalizeCreativeDeskVideoPayload } from './workspaceCanvasScene';
import { findWorkspaceCanvasCopy, workspaceCanvasCopies } from './workspaceDiskFiles';
import { mediaSize } from './workspaceMediaRatios';
import { workspaceRemoteMediaUrl } from './useWorkspaceMediaUrl';

/** 云端素材卡的 relPath 可能只是一个标识。只有真实图片文件才交给本地读取器。 */
export async function prepareWorkspaceCanvasImage(rootPath: string, { file, relPath }: BoardSendItem): Promise<InputImageCanvasDropResult> {
    const remote = workspaceRemoteMediaUrl(file, 'full');
    const thumb = workspaceRemoteMediaUrl(file, 'thumb');
    const source = { _localSkillSource: 'workspace', _localSkillRoot: rootPath, _localSkillPath: relPath };
    if (remote && !isOssListCoverObjectUrl(remote)) {
        return buildInputImageCanvasDropFromOss(thumb, remote, {
            nodeName: file.name,
            settings: { ...source, [OSS_REMOTE_URL_SETTING_KEY]: normalizeOssPublicHttpUrl(remote) },
        });
    }
    let drop: InputImageCanvasDropResult | null = null;
    try {
        if (file.relPath && isLocalSkillImageFile(file.relPath)) drop = await resolveLocalSkillImageForCanvas(rootPath, file.relPath);
    } catch (error) {
        throw new Error(`无法读取素材「${file.name}」：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!drop) throw new Error(`无法读取素材「${file.name}」`);
    return { ...drop, settings: { ...drop.settings, ...source } };
}

function category(group: string): number {
    const top = group.split('/')[0];
    if (/^(场景|scenes?)$/i.test(top)) return 0;
    if (/^(角色|人物|characters?)$/i.test(top)) return 1;
    if (/^(道具|props?)$/i.test(top)) return 2;
    return 3;
}

/** 只摆放新节点。每类单独占行，每行按最高卡片留出足够空间。 */
function layoutWorkspaceImages(items: Array<{ node: CanvasNode; group: string }>, left: number, top: number): void {
    const columnWidth = Math.max(0, ...items.map(({ node }) => node.width)) + 64;
    const sections = [0, 1, 2, 3].map(kind => items.filter(item => category(item.group) === kind)
        .sort((a, b) => a.group.localeCompare(b.group, 'zh')));
    let y = top;
    for (const section of sections) {
        for (let i = 0; i < section.length; i += 4) {
            const row = section.slice(i, i + 4);
            row.forEach(({ node }, column) => { node.x = left + column * columnWidth; node.y = y; });
            y += Math.max(...row.map(({ node }) => node.height)) + 80;
        }
        if (section.length) y += 100;
    }
}

/** 只按目标画布里的工作区来源复用节点，保留其位置和已有编辑。 */
export function buildWorkspaceCanvasSend(
    rootPath: string, plan: BoardSendPlan, images: ReadonlyMap<string, InputImageCanvasDropResult>,
    graph: { nodes: CanvasNode[]; connections: Connection[] }, generateId: () => string,
) {
    const existing = workspaceCanvasCopies(graph.nodes, rootPath);
    const nodes = [...graph.nodes];
    const connections = [...graph.connections];
    const x = nodes.length ? Math.max(...nodes.map(node => node.x + (node.width || 300))) + 240 : 0;
    const y = nodes.length ? Math.min(...nodes.map(node => node.y)) : 0;
    const placed = new Map<string, CanvasNode>();
    const byId = new Map(nodes.map(node => [node.id, node]));
    const newImages: Array<{ node: CanvasNode; group: string }> = [];
    for (const item of plan.items) {
        if (placed.has(item.relPath)) continue;
        const reused = byId.get(findWorkspaceCanvasCopy(existing, item.file) || '');
        if (reused) { placed.set(item.relPath, reused); continue; }
        const id = generateId();
        let node: CanvasNode;
        if (item.markdown !== undefined) {
            node = createNode(id, 'text-node', x, y, item.file.name, {
                text: item.markdown, textNodeComposerOpen: false, textNodeUserFormatted: true,
                _localSkillRoot: rootPath, _localSkillPath: item.relPath,
            }, nodes);
            Object.assign(node, { width: 320, height: 400, content: item.markdown, prompt: item.markdown });
        } else {
            const image = images.get(item.relPath);
            if (!image) throw new Error(`素材「${item.file.name}」已从目标画布移除，请重新发送`);
            node = buildLocalSkillDropNode(id, image, { x, y }, nodes);
            const pixels = parseCanvasSizeLabel(image.settings.imageSize);
            const cached = mediaSize(item.file.id);
            const size = pixels || (cached && { w: cached.width, h: cached.height });
            if (size) Object.assign(node, calcInputImageNodeDisplaySize(size.w, size.h, { maxLongEdge: 460 }));
            // 图片读完后也维持发送时的排版，预览在卡片内保持原比例。
            node.settings = { ...node.settings, hasCustomSize: true };
            if (item.prompt) {
                node.prompt = item.prompt;
                node.settings = { ...node.settings, _localSkillPrompt: item.prompt };
            }
            if (item.model) node.settings = { ...node.settings, model: item.model };
            newImages.push({ node, group: item.file.group });
        }
        nodes.push(node);
        placed.set(item.relPath, node);
    }
    layoutWorkspaceImages(newImages, x, y);
    let firstVideo: CanvasNode | undefined;
    let videosCreated = 0;
    if (plan.video) {
        const videoX = Math.max(x, ...nodes.map(node => node.x + node.width)) + 240;
        let videoY = y;
        for (const clip of plan.video.clips) {
            const path = `${clip.documentPath}#${clip.scene ? 'scene' : 'clip'}-${clip.number}`;
            const reused = byId.get(existing.get(path) || '');
            if (reused?.type === 'gen-video') { firstVideo ??= reused; continue; }
            const model = clip.model?.match(/\bopenrouter:[\w./-]+/i)?.[0]
                || (/OpenRouter/i.test(clip.model || '') && /Seedance\s*2\.5/i.test(clip.model || '')
                    ? OPENROUTER_SEEDANCE_25_MODEL_ID : clip.model);
            const payload = normalizeCreativeDeskVideoPayload({ ...clip, type: 'gen-video', model, mode: '全能参考' });
            const id = generateId();
            const wires = clip.imagePaths.map(imagePath => {
                const source = placed.get(imagePath);
                if (!source) throw new Error(clip.title + ' 有参考图未发送');
                return { id: generateId(), from: source.id, to: id };
            });
            const strip = buildReferenceStripFromConnections({ nodes, connections: wires, targetId: id });
            if (strip.referenceImages.length !== clip.imagePaths.length) {
                throw new Error(clip.title + ' 的参考图有重复或无法读取，请为每个 @图片 编号选一张不同的图片');
            }
            const node = createNode(id, 'gen-video', videoX, videoY, clip.title, {
                ...payload.settings as Record<string, unknown>, ...strip, seedance25WorkflowMode: 'auto', veoFramesMode: false,
                _localSkillRoot: rootPath, _localSkillPath: path,
            }, nodes);
            node.prompt = clip.prompt;
            nodes.push(node);
            connections.push(...wires);
            firstVideo ??= node;
            videosCreated++;
            videoY += node.height + 160;
        }
    }
    return {
        nodes, connections, anchor: firstVideo ?? placed.values().next().value,
        created: nodes.length - graph.nodes.length, linked: connections.length - graph.connections.length, videosCreated,
    };
}
