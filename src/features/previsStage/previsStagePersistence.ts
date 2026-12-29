import { parseDirector3DPersistedState, type Director3DPersistedState } from '../director3d/director3dPersistence';

export const PREVIS_STAGE_SETTING_KEY = '_previsStage';
export const PREVIS_STAGE_OPEN_EVENT = 'qiaodoumayi-open-previs-stage';
const MAX_CHAT = 40;
const MAX_PREVIEW_CHARS = 120_000;

export type PrevisChatEntry = {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    /** 执行结果说明，例如“3 个操作 · 1 个镜头” */
    meta?: string;
    error?: boolean;
    /** 该轮回复写入前的场景，用于“撤回这一步” */
    undoable?: boolean;
    imageUrl?: string;
};

/** 预演片场节点存档：场景沿用导演台格式，另存对话与卡片封面。 */
export interface PrevisStageDocument {
    version: 1;
    scene: Director3DPersistedState;
    chat: PrevisChatEntry[];
    /** 卡片封面（小尺寸 JPEG data URL） */
    previewUrl?: string;
}

const isEntry = (value: unknown): value is PrevisChatEntry => {
    if (!value || typeof value !== 'object') return false;
    const entry = value as PrevisChatEntry;
    return typeof entry.id === 'string' && (entry.role === 'user' || entry.role === 'assistant') && typeof entry.content === 'string';
};

export function parsePrevisStageDocument(raw: unknown): PrevisStageDocument | null {
    if (!raw || typeof raw !== 'object') return null;
    const doc = raw as Partial<PrevisStageDocument>;
    if (doc.version !== 1) return null;
    const scene = parseDirector3DPersistedState(doc.scene);
    if (!scene) return null;
    return {
        version: 1,
        scene,
        // 截图只在会话内展示，不进存档，避免节点数据膨胀。
        chat: (Array.isArray(doc.chat) ? doc.chat.filter(isEntry) : []).slice(-MAX_CHAT).map(({ imageUrl: _image, undoable: _undo, ...entry }) => entry),
        previewUrl: typeof doc.previewUrl === 'string' && doc.previewUrl.startsWith('data:image/') && doc.previewUrl.length <= MAX_PREVIEW_CHARS ? doc.previewUrl : undefined,
    };
}

export function toPrevisStageDocument(scene: Director3DPersistedState, chat: PrevisChatEntry[], previewUrl?: string): PrevisStageDocument {
    return {
        version: 1,
        // 截图历史属于导演台机位面板，预演片场不保留。
        scene: { ...scene, objects: scene.objects.map(o => o.kind === 'camera' && o.screenshots.length ? { ...o, screenshots: [] } : o) },
        chat: chat.slice(-MAX_CHAT).map(({ imageUrl: _image, undoable: _undo, ...entry }) => entry),
        ...(previewUrl && previewUrl.length <= MAX_PREVIEW_CHARS ? { previewUrl } : {}),
    };
}
