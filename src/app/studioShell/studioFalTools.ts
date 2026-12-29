import type { HistoryItem } from '../../types';
import { FIBO2_EDIT_FAL_MODEL_ID, FIBO2_EDIT_FAL_MODEL_NAME } from '../../utils/fibo2EditFal';
import { BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID, VIRTUAL_TRY_ON_FAL_MODEL_ID, resolveVirtualTryOnFalModelName, type VirtualTryOnMode } from '../../utils/virtualTryOnFal';
import { ID_V2V_FAL_MODEL_ID, type IdV2vMode, type IdV2vResolution } from '../../utils/idV2vFal';

export type FalTool = 'product' | 'relight' | 'instruct';
export type FalAsset = { url: string; name: string };
export type FalToolRecipe = {
    model: string; mode: VirtualTryOnMode; relightMode: IdV2vMode; prompt: string;
    count: number; ratio: string; seed?: number; resolution: IdV2vResolution; frames: number;
    autoFrames: boolean; steps: number; guidance: number; strength: number; segmentation: string;
};
export type FalToolDraft = FalToolRecipe & { primary: FalAsset | null; references: FalAsset[]; mask: FalAsset | null; useHosting: boolean };
/** Reuse the Studio editor's thumbnail pills while retaining Fibo's wire format in drafts and history. */
export function fiboPromptToEditor(prompt: string): string {
    return prompt.replace(/<image_([1-9]\d*)>/g, '@$1');
}
export function fiboPromptFromEditor(prompt: string): string {
    return prompt.replace(/@(?:图片)?([1-9]\d*)/g, '<image_$1>');
}
export function removeFiboPromptImage(prompt: string, position: number): string {
    return prompt.replace(/<image_([1-9]\d*)>/g, (token, number) => {
        const index = Number(number);
        return index === position ? '' : position > 1 && index > position ? `<image_${index - 1}>` : token;
    });
}
export function createFalToolDraft(kind: FalTool): FalToolDraft {
    return { model: kind === 'instruct' ? FIBO2_EDIT_FAL_MODEL_ID : kind === 'product' ? VIRTUAL_TRY_ON_FAL_MODEL_ID : ID_V2V_FAL_MODEL_ID,
        mode: 'try-on', relightMode: 'relight', prompt: '', count: 1, ratio: 'Auto', seed: kind === 'relight' ? undefined : 5555,
        resolution: '720p', frames: 81, autoFrames: true, steps: 30, guidance: 5, strength: 1,
        segmentation: '', primary: null, references: [], mask: null, useHosting: false };
}
export function falToolModels(draft: FalToolDraft, kind: FalTool) {
    if (kind === 'instruct') return [{ id: FIBO2_EDIT_FAL_MODEL_ID, provider: 'Fibo 2.0 Edit', modelName: FIBO2_EDIT_FAL_MODEL_NAME }];
    if (kind === 'relight') return [{ id: ID_V2V_FAL_MODEL_ID, provider: 'ID-V2V', modelName: 'fal-ai/id-v2v' }];
    return [
        ...(draft.mode === 'try-on' ? [{ id: VIRTUAL_TRY_ON_FAL_MODEL_ID, provider: 'Google Virtual Try-On', modelName: 'google/virtual-try-on' }] : []),
        { id: BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID, provider: 'Bria FIBO Edit 1.5', modelName: resolveVirtualTryOnFalModelName(BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID, draft.mode) },
    ];
}
export function falToolInputError(kind: FalTool, draft: FalToolDraft): string {
    if (kind === 'instruct') return !draft.primary ? '添加原图' : draft.references.length > 3 ? '最多再添加 3 张参考图' : draft.mask && draft.references.length ? '蒙版只适用于单张原图，请先移除参考图或蒙版' : '';
    if (kind === 'relight') return !draft.primary ? '添加源视频' : !draft.references.length ? '添加光照参考图' : draft.relightMode === 'restyle' && !draft.prompt.trim() ? '描述想要重绘的视觉风格' : '';
    if (!draft.primary) return draft.mode === 'fibo-edit' ? '添加第一张参考图' : '添加人物图';
    if (draft.mode !== 'fibo-edit' && !draft.references.length) return draft.mode === 'product-holding' ? '添加产品图' : '添加服装图';
    if (draft.mode === 'try-on' && draft.model === VIRTUAL_TRY_ON_FAL_MODEL_ID && draft.references.length > 1) return 'Google 试穿仅支持 1 张服装图，请移除多余图片或选择 Bria';
    return '';
}
export function falToolRecipe(draft: FalToolDraft): FalToolRecipe {
    const { primary: _primary, references: _references, mask: _mask, useHosting: _hosting, ...recipe } = draft;
    return recipe;
}
export function isFalToolHistory(item: HistoryItem, kind: FalTool): boolean {
    if (item.studioTool) return item.studioTool === kind;
    if (kind === 'relight') return /Fal \/ fal-ai\/id-v2v/.test(item.modelName || '');
    if (kind === 'instruct') return /Fal \/ bria\/fibo-2\/edit/.test(item.modelName || '');
    return /Fal \/ (google\/virtual-try-on|bria\/fibo-edit)/.test(item.modelName || '');
}
