import type { ApiConfig } from '../../../../config/api.types';
import { getRatiosForModel, getResolutionsForModel } from '../../../../config/api.constants';
import { getModelSettings } from '../../../../utils/modelSettingsMemory';
import { STORAGE_KEYS } from '../../../../config/nodeDefaults';
import { EDIT_IMAGE_RATIO_OPTIONS } from '../inputImageEditImagePrimitives';

export function getStoredEditImageModelId(): string | null {
    try {
        const id = localStorage.getItem(STORAGE_KEYS.EDIT_IMAGE_LAST_MODEL_ID);
        return id?.trim() || null;
    } catch {
        return null;
    }
}

export function storeEditImageModelId(id: string) {
    try {
        if (id) localStorage.setItem(STORAGE_KEYS.EDIT_IMAGE_LAST_MODEL_ID, id);
    } catch {
        /* quota / private mode */
    }
}

export function resolveEditImageDefaultModelId(configList: ApiConfig[]): string | undefined {
    const saved = getStoredEditImageModelId();
    if (saved && configList.some((c) => c.id === saved)) return saved;
    return (
        configList.find((c) => c.id === 'nano-banana-2') ||
        configList.find((c) => c.id === 'gemini-3.1-flash-image-preview') ||
        configList.find((c) => c.id === 'gpt-image-2') ||
        configList[0]
    )?.id;
}

/** 改图底栏：分辨率随模型选项校正（含记忆），避免默认写死 2K */
export function resolveEditImageUiResolution(modelId: string, preferred?: string | null): string {
    const opts = getResolutionsForModel(modelId);
    if (!opts.length) return '';
    const pref = String(preferred || '').trim();
    if (pref && opts.includes(pref)) return pref;
    const mem = getModelSettings(modelId);
    if (mem?.resolution && opts.includes(mem.resolution)) return mem.resolution;
    return opts[0];
}

/** 改图底栏：比例随模型选项校正（含记忆） */
export function resolveEditImageUiRatio(modelId: string, preferred?: string | null): string {
    const opts = getRatiosForModel(modelId);
    const list = opts?.length ? opts : [...EDIT_IMAGE_RATIO_OPTIONS];
    const pref = String(preferred || '').trim();
    if (pref && list.includes(pref)) return pref;
    const mem = getModelSettings(modelId);
    if (mem?.aspectRatio && list.includes(mem.aspectRatio)) return mem.aspectRatio;
    return list.includes('Auto') ? 'Auto' : list[0];
}

/** 改图悬浮面板外壳：实色对齐文字节点提示词输入框，不用磨砂 */
export function editImagePanelShellClass(isDark: boolean): string {
    return `overflow-visible rounded-[18px] border ${
        isDark
            ? 'border-zinc-800 bg-[#1f1f1f] text-zinc-100'
            : 'border-[rgba(0,0,0,0.18)] bg-white text-zinc-900'
    }`;
}

/** 绘画节点底栏 / 橡皮工具：统一下拉按钮样式 */
export function paintToolDropdownBtnClass(isDark: boolean): string {
    return `node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border whitespace-nowrap ${
        isDark
            ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
            : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
    }`;
}

type EditImageLayerSnapshotLike = {
    bounds: { x: number; y: number; width: number; height: number };
};

/** 撤销/重做快照：拷贝 bounds，避免后续拖动改到历史栈里的同一对象 */
export function cloneEditImageLayersSnapshot<T extends EditImageLayerSnapshotLike>(
    layers: T[],
): T[] {
    return layers.map((layer) => ({ ...layer, bounds: { ...layer.bounds } }));
}
