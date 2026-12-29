import { sanitizeCanvasDisplayText } from '../../utils/canvasDisplayText';
import { getNodeTypeName } from '../../utils/nodeTypeNames';
import { tUi } from '../../i18n/uiLanguage';

/** Translate only recognized factory/type labels; never write a translated name into the node. */
export function localizeNodeHeaderLabel(node: { type: string; nodeName?: string }, label: string): string {
    const base = label.replace(/_\d+$/, '');
    const suffix = label.slice(base.length);
    const factoryName = getNodeTypeName(node.type);
    const aliases = CANONICAL_NODE_HEADER_ALIASES[node.type] || [];
    const isDefault = base === factoryName || aliases.includes(base) ||
        (!node.nodeName && base === '未命名节点') ||
        (node.type === 'input-image' && ['Upload', 'Image', 'Video', 'Audio', '文件', '上传', '图片', '视频', '音频', '首帧', '尾帧', '当前帧'].includes(base)) ||
        (node.type === 'director-3d' && ['智能搭建', '3D导演台'].includes(base));
    if (!isDefault) return label;
    const source: Record<string, string> = { Upload: '上传', Text: '文本', Image: '图片', Video: '视频', Audio: '音频', Music: '音乐', Speech: '语音' };
    return tUi(source[base] || base) + suffix;
}

/** 图片输入节点标签行：将 `3072×5504` 显示为 `3072 × 5504`（与参考 UI 一致） */
export function formatInputImageResolutionLabel(raw: string): string {
    const s = sanitizeCanvasDisplayText(raw);
    if (!s) return '';
    const m = s.match(/^(\d+)\s*[×xX]\s*(\d+)$/);
    return m ? `${m[1]} × ${m[2]}` : s;
}

/** 预览节点（含智能扩图）：`previewActualSize` 应为字符串，历史上可能误存为 `{ width, height }` */
export function formatPreviewNodeHeaderSizeLabel(previewActualSize: unknown, previewSize: unknown): string {
    const dimsFromObject = (v: unknown): { w: number; h: number } | null => {
        if (!v || typeof v !== 'object') return null;
        const o = v as Record<string, unknown>;
        const w = Number(o.width);
        const h = Number(o.height);
        if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { w, h };
        return null;
    };
    const fromObj = dimsFromObject(previewActualSize) ?? dimsFromObject(previewSize);
    if (fromObj) return `${fromObj.w} × ${fromObj.h}`;

    const raw =
        (typeof previewActualSize === 'string' && previewActualSize.trim()) ||
        (typeof previewSize === 'string' && previewSize.trim()) ||
        '';
    return raw ? formatInputImageResolutionLabel(raw) : '';
}

/** 预览节点出厂名「预览与拼图」及编号副本，不在画布标题上展示 */
export function isDefaultPreviewNodeTitle(nodeName: string | undefined): boolean {
    const name = sanitizeCanvasDisplayText(nodeName);
    if (!name) return true;
    return /^(预览与拼图)(_\d+)?$/.test(name);
}

/** 节点标题行：最多显示 maxChars 个字符（含标点），超出以 ... 结尾 */
export function formatNodeNameLabelDisplay(name: string, maxChars = 8): string {
    const raw = sanitizeCanvasDisplayText(name);
    if (!raw) return '未命名节点';
    const chars = Array.from(raw);
    if (chars.length <= maxChars) return raw;
    return `${chars.slice(0, maxChars).join('')}...`;
}

/** 图片输入节点标题：按素材类型显示 Upload / Image / Video / Audio */
type InputImageHeaderKind = 'empty' | 'image' | 'video' | 'audio';

export function resolveInputImageHeaderKind(node: {
    content?: string;
    settings?: Record<string, unknown>;
}): InputImageHeaderKind {
    const content = String(node.content || '').trim();
    if (!content) return 'empty';

    const settingsMedia = String(node.settings?.mediaType || '')
        .trim()
        .toLowerCase();
    // 音频特征优先于 content：分镜音乐节点的 content 是源视频 URL（/videos/），
    // 只看 content 会把它画成视频图标。
    const audioEvidence = Boolean(
        String(node.settings?.audioUrl || '').trim() ||
            node.settings?.shotBreakdownRole === 'music',
    );
    if (audioEvidence && settingsMedia !== 'image') return 'audio';
    if (settingsMedia === 'video' || settingsMedia === 'audio') {
        return settingsMedia;
    }

    if (
        content.startsWith('data:video') ||
        /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(content) ||
        /\/videos\//i.test(content)
    ) {
        return 'video';
    }
    if (
        content.startsWith('data:audio') ||
        /\.(mp3|wav|m4a|aac|flac)(\?|#|$)/i.test(content)
    ) {
        return 'audio';
    }

    const ossRemote = String(
        (node.settings as Record<string, unknown> | undefined)?.['_ossRemoteUrl'] || ''
    ).trim();
    if (
        ossRemote &&
        (/\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(ossRemote) || /\/videos\//i.test(ossRemote))
    ) {
        return 'video';
    }

    if (settingsMedia === 'image') return 'image';
    return 'image';
}

function inputImageHeaderTypeLabel(kind: InputImageHeaderKind): string {
    switch (kind) {
        case 'video':
            return 'Video';
        case 'audio':
            return 'Audio';
        case 'image':
            return 'Image';
        default:
            return 'Upload';
    }
}

/** 自动生成的默认名 / 文件名派生名 → 显示类型标签；首帧等业务名与用户自定义名保留 */
export function resolveInputImageHeaderLabel(node: {
    content?: string;
    prompt?: string;
    nodeName?: string;
    settings?: Record<string, unknown>;
}): string {
    const kind = resolveInputImageHeaderKind(node);
    const typeLabel = inputImageHeaderTypeLabel(kind);
    const name = sanitizeCanvasDisplayText(node.nodeName);
    if (!name) return typeLabel;

    const workflowKeep = new Set(['首帧', '尾帧', '当前帧']);
    if (workflowKeep.has(name)) return name;

    // 中英默认名折叠为当前类型标签；保留 Image_10 / 图片_3 等编号便于区分
    if (/^(文件|上传|Upload|File)$/i.test(name)) return typeLabel;
    if (/^(未命名节点|图片|视频|音频|Image|Video|Audio)$/i.test(name)) {
        return typeLabel;
    }
    if (/^(文件|上传|Upload|File)_\d+$/i.test(name)) return name;
    if (/^(未命名节点|图片|视频|音频|Image|Video|Audio)_\d+$/i.test(name)) {
        return name;
    }

    const stripExt = (fn: string) => fn.replace(/\.[^.]+$/, '');
    const videoFileName = String(node.settings?.videoFileName || '').trim();
    const musicTitle = String(node.settings?.musicTitle || '').trim();
    const prompt = String(node.prompt || '').trim();
    if (videoFileName && (name === videoFileName || name === stripExt(videoFileName))) {
        return typeLabel;
    }
    if (musicTitle && name === musicTitle) return typeLabel;
    if (prompt && (name === prompt || name === stripExt(prompt))) return typeLabel;

    // 有素材且名称仍像上传文件名时，优先展示类型 UI
    if (kind !== 'empty' && /\.(jpe?g|png|gif|webp|bmp|mp4|webm|mov|mp3|wav|m4a|aac|flac)$/i.test(name)) {
        return typeLabel;
    }

    return name;
}

/** 文本 / 绘画 / 视频 / 音频 / Agent：默认名（含旧中文与编号）显示英文类型标签 */
export const CANONICAL_NODE_HEADER_LABELS: Record<string, string> = {
    'text-node': 'Text',
    'gen-image': 'Image',
    'gen-video': 'Video',
    'gen-music': 'Audio',
    'gen-speech': 'Audio',
    'custom-agent': 'Agent',
};

const CANONICAL_NODE_HEADER_ALIASES: Record<string, readonly string[]> = {
    'text-node': ['Text', '文本', '文字'],
    'gen-image': ['Image', '图片', '绘画', '生成图片'],
    'gen-video': ['Video', '视频', '生成视频'],
    'gen-music': ['Audio', 'Music', '音乐', '音频'],
    'gen-speech': ['Audio', 'Speech', '语音', '音频'],
    'custom-agent': ['Agent', '自定义代理'],
};

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 远距轻壳标题：与完整节点标题同一套短标签（Image / 自定义名），
 * 不挂编辑、分辨率和图钉。
 */
export function resolveDenseOverviewHeaderLabel(node: {
    type: string;
    nodeName?: string;
    content?: string;
    prompt?: string;
    settings?: Record<string, unknown>;
}): string {
    if (node.type === 'director-3d') return tUi(node.settings?.smartBuild ? '智能搭建' : '3D导演台');
    if (node.type === 'preview' && isDefaultPreviewNodeTitle(node.nodeName)) return '';
    if (node.type === 'input-image') {
        return formatNodeNameLabelDisplay(localizeNodeHeaderLabel(node, resolveInputImageHeaderLabel(node)), 8);
    }
    const named = sanitizeCanvasDisplayText(node.nodeName);
    const roleOrMusic =
        sanitizeCanvasDisplayText(node.settings?.aiRoleName) ||
        sanitizeCanvasDisplayText(node.settings?.musicTitle) ||
        '';
    const canonical = resolveCanonicalNodeHeaderLabel(node);
    const full = localizeNodeHeaderLabel(node, named ? canonical || named : roleOrMusic || canonical || '未命名节点');
    if (node.type === 'gen-image' || node.type === 'gen-video') {
        return formatNodeNameLabelDisplay(full, 8);
    }
    return full;
}

export function resolveCanonicalNodeHeaderLabel(node: {
    type: string;
    nodeName?: string;
}): string | null {
    const typeLabel = CANONICAL_NODE_HEADER_LABELS[node.type];
    if (!typeLabel) return null;

    const name = sanitizeCanvasDisplayText(node.nodeName);
    if (!name) return typeLabel;

    const aliases = CANONICAL_NODE_HEADER_ALIASES[node.type] || [typeLabel];
    const pattern = new RegExp(
        `^(${aliases.map(escapeRegExp).join('|')})(_\\d+)?$`,
        'i'
    );
    if (!pattern.test(name)) return null;
    // 保留 Image_10 / 图片_3 等编号，便于区分多个同类节点（与上传侧可读性一致）
    if (/_\d+$/.test(name)) return name;
    return typeLabel;
}
