import type { HistoryItem } from '../../types';
import type { SplitRegion } from '../../utils/layerSplit';
import {
    DEFAULT_SPLIT_OPTIONS,
    ONE_CLICK_LAYER_DEFAULT,
    type OneClickCutoutMode,
    type OneClickSplitMode,
    type OneClickSplitOption,
} from '../../utils/oneClickLayerSplit';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';

const IMAGE_MODEL_KEY = 'qiaodoumayi_one_click_layer_image_model';
const CHAT_MODEL_KEY = 'qiaodoumayi_one_click_layer_chat_model';
const IMAGE_GROUP_KEY = 'qiaodoumayi_one_click_layer_image_group';
const CHAT_GROUP_KEY = 'qiaodoumayi_one_click_layer_chat_group';
const B64_KEY = 'qiaodoumayi_one_click_layer_b64';

export type LayerSplitDraft = {
    imageUrl: string;
    imageName: string;
    naturalWidth: number;
    naturalHeight: number;
    mode: OneClickSplitMode;
    layerCount: number;
    options: OneClickSplitOption[];
    regions: SplitRegion[];
    picking: boolean;
    cutout: OneClickCutoutMode;
    imageModelId: string;
    chatModelId: string;
    imageGroup: string;
    chatGroup: string;
    /** 拆分层的参考图改走 Base64，不再上传图床。 */
    ossImageBase64: boolean;
};

export type LayerSplitJob = {
    groupId: string;
    status: string;
    progress: number;
};

export type LayerSplitRound = {
    id: string;
    time: number;
    items: HistoryItem[];
    running: boolean;
    failed: boolean;
    error?: string;
};

function readStored(key: string): string {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

export function rememberLayerSplitBase64(enabled: boolean): void {
    try { localStorage.setItem(B64_KEY, enabled ? '1' : '0'); } catch { /* ignore */ }
}

export function rememberLayerSplitChoice(key: 'imageModel' | 'chatModel' | 'imageGroup' | 'chatGroup', value: string): void {
    const storageKey = key === 'imageModel' ? IMAGE_MODEL_KEY : key === 'chatModel' ? CHAT_MODEL_KEY : key === 'imageGroup' ? IMAGE_GROUP_KEY : CHAT_GROUP_KEY;
    try { localStorage.setItem(storageKey, value); } catch { /* ignore */ }
}

export function createLayerSplitDraft(): LayerSplitDraft {
    return {
        imageUrl: '',
        imageName: '',
        naturalWidth: 0,
        naturalHeight: 0,
        mode: 'auto',
        layerCount: ONE_CLICK_LAYER_DEFAULT,
        options: DEFAULT_SPLIT_OPTIONS.map((option) => ({ ...option })),
        regions: [],
        picking: false,
        cutout: 'subject',
        imageModelId: readStored(IMAGE_MODEL_KEY),
        chatModelId: readStored(CHAT_MODEL_KEY),
        imageGroup: readStored(IMAGE_GROUP_KEY) || PLATFORM_GROUP_AUTO,
        chatGroup: readStored(CHAT_GROUP_KEY) || PLATFORM_GROUP_AUTO,
        ossImageBase64: (() => {
            try { return localStorage.getItem(B64_KEY) === '1'; } catch { return false; }
        })(),
    };
}

export function plannedLayerCount(draft: LayerSplitDraft): number {
    if (draft.mode === 'auto') return draft.layerCount;
    if (draft.mode === 'options') return draft.options.filter((option) => option.selected && option.label.trim()).length;
    return draft.regions.length;
}

export function isLayerSplitHistory(item: HistoryItem): boolean {
    if (item.studioTool === 'layer-split') return true;
    const prompt = item.prompt || '';
    return prompt.startsWith('图层拆分') || prompt.startsWith('一键分层');
}

export function layerSplitGroupKey(item: HistoryItem): string {
    if (item.layerSplitGroupId) return item.layerSplitGroupId;
    if (item.startTime) return `t:${item.startTime}`;
    return item.id;
}

/** 失败卡片只展示可读原因，避免整段网关 JSON 撑出界面。 */
export function layerSplitFailureText(raw?: string): string {
    const text = String(raw || '').trim();
    if (!text) return '';
    const start = text.indexOf('{');
    if (start >= 0) {
        try {
            const parsed = JSON.parse(text.slice(start)) as { error?: { message?: unknown }; message?: unknown };
            const message = parsed?.error?.message ?? parsed?.message;
            if (typeof message === 'string' && message.trim()) return message.trim();
        } catch { /* 解析失败就用原文，由卡片自己滚动 */ }
    }
    return text;
}

export function layerSplitLayerName(item: HistoryItem): string {
    const prompt = String(item.prompt || '');
    const parts = prompt.split('·').map((part) => part.trim()).filter(Boolean);
    if (parts.length > 1) return parts.slice(1).join(' · ');
    return '图层';
}

export function groupLayerSplitHistory(items: HistoryItem[]): LayerSplitRound[] {
    const map = new Map<string, HistoryItem[]>();
    for (const item of items) {
        if (!isLayerSplitHistory(item)) continue;
        const key = layerSplitGroupKey(item);
        const row = map.get(key) || [];
        row.push(item);
        map.set(key, row);
    }
    return [...map.entries()].map(([id, row]) => {
        const sorted = [...row].sort((a, b) => (a.layerSplitIndex ?? 0) - (b.layerSplitIndex ?? 0));
        const time = Math.min(...sorted.map((item) => item.startTime || item.timestamp || 0).filter((value) => value > 0), Number.MAX_SAFE_INTEGER);
        const running = sorted.some((item) => item.status === 'generating');
        const failed = !running && sorted.every((item) => item.status === 'failed' || !item.url);
        return {
            id,
            time: time === Number.MAX_SAFE_INTEGER ? 0 : time,
            items: sorted,
            running,
            failed,
            error: sorted.find((item) => item.errorMsg)?.errorMsg,
        };
    }).sort((a, b) => a.time - b.time);
}
