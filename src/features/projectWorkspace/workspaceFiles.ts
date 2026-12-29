import type { CanvasNode } from '../../types';
import type { GenerationRecordInfo } from './workspaceBoardSend';
import { getCanvasNodeThumbSyncUrl, getInputImageNodeMediaType, pickInputImageAudioPlayUrl, pickInputImageVideoPlayUrl } from '../../utils/canvasNodeThumbUrl';
import { getGenImageVideoOutputUrlAndAssetId } from '../../utils/genNodeOutputUrl';
import { isVideoUrl } from '../../utils/image';

/** 画布节点在工作台里的四种「项目文件」。文档 = 文字类节点，其余是媒体资源。 */
export type WorkspaceFileKind = 'document' | 'image' | 'video' | 'audio';

export type WorkspaceFile = {
    /** 画布节点为节点 ID；工作区文件为 `disk:<相对路径>`。 */
    id: string;
    kind: WorkspaceFileKind;
    name: string;
    source: 'canvas' | 'disk';
    nodeType?: CanvasNode['type'];
    /** 工作区文件的相对路径。 */
    relPath?: string;
    /** Harness 生成素材的记录文件（同目录 `<id>.json`，含提示词、模型、比例）。 */
    metaRelPath?: string;
    /** 成图还未写入工作区时，从同一条生成记录读取参数。 */
    generation?: GenerationRecordInfo;
    /** 云端成图有独立标识，落盘前后沿用同一个画布节点。 */
    canvasPath?: string;
    /** 已发送到画布的工作区文件：对应的画布节点（两边同一素材，只列一次）。 */
    canvasNodeId?: string;
    /** 文件栏分组标题：画布节点按画布分组，工作区文件按一级文件夹。 */
    group: string;
    /** 名称前的类型标签（Skill / 参考文档 / AI 生成）。 */
    tag?: string;
    /** 宫格/列表里的缩略图；文档为空。 */
    thumbUrl: string;
    /** 预览舞台用的原始地址；文档为空。 */
    mediaUrl: string;
    /** 文档摘要（前 120 字），宫格卡片用。 */
    excerpt: string;
    generated: boolean;
    uploaded: boolean;
};

type DocumentField = { read: (node: CanvasNode) => string; key: 'text' | 'content'; max: number; fallbackName: string };

/** 只有这两类节点按文档处理：它们的正文就是用户/Agent 写下的 Markdown 文本。 */
const DOCUMENT_FIELDS: Partial<Record<CanvasNode['type'], DocumentField>> = {
    'text-node': { read: node => String(node.settings?.text ?? node.prompt ?? ''), key: 'text', max: 200_000, fallbackName: '文字' },
    'novel-input': { read: node => String(node.settings?.content ?? node.prompt ?? ''), key: 'content', max: 10_000, fallbackName: '小说文本' },
};

/** 超过这个长度的文档不再渲染「易读」视图，直接给 Markdown 源文（与 Flova 的 50k 阈值一致）。 */
export const DOCUMENT_RENDER_THRESHOLD = 50_000;

export function isDocumentNode(node: CanvasNode | undefined | null): boolean {
    return !!node && !!DOCUMENT_FIELDS[node.type];
}

export function readDocumentContent(node: CanvasNode | undefined | null): string | null {
    const field = node ? DOCUMENT_FIELDS[node.type] : undefined;
    return field ? field.read(node!) : null;
}

export function documentMaxLength(node: CanvasNode): number {
    return DOCUMENT_FIELDS[node.type]?.max ?? 0;
}

/** 写回节点用的 settings 补丁；非文档节点返回 null。 */
export function documentSettingsPatch(node: CanvasNode, content: string): Partial<NonNullable<CanvasNode['settings']>> | null {
    const field = DOCUMENT_FIELDS[node.type];
    return field ? { [field.key]: content } : null;
}

const MEDIA_FALLBACK_NAMES: Record<Exclude<WorkspaceFileKind, 'document'>, [string, string]> = {
    image: ['图片', 'AI 绘画'],
    video: ['视频', 'AI 视频'],
    audio: ['音频', 'AI 音频'],
};

function resolveMedia(node: CanvasNode): { kind: Exclude<WorkspaceFileKind, 'document'>; url: string; generated: boolean } | null {
    if (node.type === 'input-image') {
        const kind = getInputImageNodeMediaType(node) ?? 'image';
        const content = typeof node.content === 'string' ? node.content.trim() : '';
        const fromSettings = typeof node.settings?.imageUrl === 'string' ? String(node.settings.imageUrl).trim() : '';
        const url = kind === 'video' ? pickInputImageVideoPlayUrl(node) || content
            : kind === 'audio' ? pickInputImageAudioPlayUrl(node) || content
                : content || fromSettings;
        return url ? { kind, url, generated: false } : null;
    }
    if (node.type === 'gen-image' || node.type === 'gen-video') {
        const url = getGenImageVideoOutputUrlAndAssetId(node)?.url;
        if (!url) return null;
        return { kind: node.type === 'gen-video' || isVideoUrl(url) ? 'video' : 'image', url, generated: true };
    }
    return null;
}

export const CANVAS_GROUP = '画布节点';

export function toWorkspaceFile(node: CanvasNode, group = CANVAS_GROUP): WorkspaceFile | null {
    const field = DOCUMENT_FIELDS[node.type];
    if (field) {
        const text = field.read(node);
        return {
            id: node.id, kind: 'document', nodeType: node.type, source: 'canvas', group,
            tag: node.type === 'novel-input' ? '小说文本' : '画布文档',
            name: node.nodeName?.trim() || field.fallbackName,
            thumbUrl: '', mediaUrl: '',
            excerpt: text.replace(/[#>*`_|-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120),
            generated: node.settings?.aiGenerated === true, uploaded: false,
        };
    }
    const media = resolveMedia(node);
    if (!media) return null;
    const [plain, generatedName] = MEDIA_FALLBACK_NAMES[media.kind];
    return {
        id: node.id, kind: media.kind, nodeType: node.type, source: 'canvas', group,
        tag: media.generated ? 'AI 生成' : undefined,
        name: node.nodeName?.trim() || (media.generated ? generatedName : plain),
        thumbUrl: media.kind === 'audio' ? '' : getCanvasNodeThumbSyncUrl(node) || media.url,
        mediaUrl: media.url, excerpt: '',
        generated: media.generated, uploaded: !media.generated,
    };
}

/** 画布节点按所在分组归类，没进分组的放在「画布节点」。 */
export function collectWorkspaceFiles(nodes: readonly CanvasNode[], groups: ReadonlyArray<{ name: string; nodeIds: string[] }> = []): WorkspaceFile[] {
    const groupOf = new Map<string, string>();
    for (const group of groups) for (const id of group.nodeIds) if (!groupOf.has(id)) groupOf.set(id, group.name?.trim() || CANVAS_GROUP);
    const files: WorkspaceFile[] = [];
    for (const node of nodes) {
        const file = toWorkspaceFile(node, groupOf.get(node.id) ?? CANVAS_GROUP);
        if (file) files.push(file);
    }
    return files;
}

/** 文件栏的分组：保持首次出现的顺序，组内文档在前、图片视频音频在后。 */
export function groupFilesByFolder(files: readonly WorkspaceFile[]): Array<{ key: string; title: string; source: WorkspaceFile['source']; files: WorkspaceFile[] }> {
    const groups = new Map<string, { key: string; title: string; source: WorkspaceFile['source']; files: WorkspaceFile[] }>();
    for (const file of files) {
        const key = `${file.source}:${file.group}`;
        let group = groups.get(key);
        if (!group) { group = { key, title: file.group, source: file.source, files: [] }; groups.set(key, group); }
        group.files.push(file);
    }
    const rank = (kind: WorkspaceFileKind) => KIND_ORDER.indexOf(kind);
    return [...groups.values()].map(group => ({ ...group, files: [...group.files].sort((a, b) => rank(a.kind) - rank(b.kind)) }));
}

const KIND_ORDER: WorkspaceFileKind[] = ['document', 'image', 'video', 'audio'];

export const WORKSPACE_KIND_LABELS: Record<WorkspaceFileKind, string> = {
    document: '文档', image: '图片', video: '视频', audio: '音频',
};


export function groupWorkspaceFiles(files: readonly WorkspaceFile[]): Array<{ kind: WorkspaceFileKind; files: WorkspaceFile[] }> {
    return KIND_ORDER
        .map(kind => ({ kind, files: files.filter(file => file.kind === kind) }))
        .filter(group => group.files.length > 0);
}

export function filterWorkspaceFiles(files: readonly WorkspaceFile[], query: string): WorkspaceFile[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return [...files];
    return files.filter(file => file.name.toLowerCase().includes(needle) || file.excerpt.toLowerCase().includes(needle)
        || (file.relPath ?? '').toLowerCase().includes(needle) || file.group.toLowerCase().includes(needle));
}

const RESOLUTION = /^\s*(\d+)\s*[xX×*]\s*(\d+)\s*$/;

/** 与 Flova 一样按优先级回退，并校验格式：不合规的值当作没有。 */
function coalesceResolution(...values: unknown[]): string {
    for (const value of values) {
        const match = typeof value === 'string' ? RESOLUTION.exec(value) : null;
        if (match && Number(match[1]) > 0 && Number(match[2]) > 0) return `${match[1]}×${match[2]}`;
    }
    return '';
}

/** 元信息药丸：模型 / 比例 / 尺寸 / 来源。没有的项不出现。 */
export function resourceMetadata(node: CanvasNode): Array<{ id: string; label: string }> {
    const settings = (node.settings ?? {}) as Record<string, unknown>;
    const pills: Array<{ id: string; label: string }> = [];
    // 优先配置 ID（settings.model），展示名由调用方换算。
    const model = String(settings.model || settings.modelName || '').trim();
    if (model && node.type !== 'input-image') pills.push({ id: 'model', label: model });
    const meta = node.videoMeta;
    const size = coalesceResolution(settings.resolution, settings.imageSize, settings.actualSize)
        || (meta && meta.w > 0 && meta.h > 0 ? `${meta.w}×${meta.h}` : '');
    if (size) pills.push({ id: 'size', label: size });
    else if (typeof settings.resolution === 'string' && settings.resolution.trim()) pills.push({ id: 'size', label: settings.resolution.trim() });
    const ratio = String(settings.ratio || '').trim();
    if (ratio && ratio.toLowerCase() !== 'auto') pills.push({ id: 'ratio', label: ratio });
    if (meta?.duration) pills.push({ id: 'duration', label: `${Math.round(meta.duration)}s` });
    if (node.type === 'input-image') pills.push({ id: 'upload', label: '用户上传' });
    return pills;
}
