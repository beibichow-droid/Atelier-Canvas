import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';

// See-through V3 semantic parts. The UI order is front to back; native results use inferred depth.
export const CHARACTER_PARTS = [
    ['headwear', '头饰'], ['front hair', '前发'], ['eyewear', '眼镜'], ['eyelash', '睫毛'],
    ['eyebrow', '眉毛'], ['irides', '虹膜'], ['eyewhite', '眼白'], ['nose', '鼻子'], ['mouth', '嘴部'],
    ['earwear', '耳饰'], ['ears', '耳朵'], ['face', '脸部'], ['neckwear', '颈饰'], ['neck', '颈部'],
    ['handwear', '手部及手套'], ['objects', '持有物'], ['topwear', '上衣'], ['bottomwear', '下装'],
    ['legwear', '腿部及袜子'], ['footwear', '鞋子'], ['back hair', '后发'], ['tail', '尾巴'], ['wings', '翅膀'],
] as const;
export type SeeThroughOptions = { resolution: number; steps: number; lowVram: boolean; splitSides: boolean };
export const DEFAULT_SEE_THROUGH: SeeThroughOptions = { resolution: 512, steps: 30, lowVram: true, splitSides: true };
export const SEE_THROUGH_CONFIG: ApiConfig = { id: 'atelier-see-through', provider: 'See-through（本地）', modelName: 'see-through', type: 'Image', key: '', url: 'http://127.0.0.1', localComfy: { providerId: 'atelier-see-through', model: 'see-through' } };
export const SEE_THROUGH_MODELS = [{ value: 'nf4', label: 'See-through · NF4 低显存' }, { value: 'bf16', label: 'See-through · 原版 bf16' }];
export type CharacterLayer = { id: string; name: string; url: string; assetId?: string; width: number; height: number; visible: boolean; history: HistoryItem };

export function characterPartLabel(tag: string): string {
    const aliases: Record<string, string> = { hairf: 'front hair', hairb: 'back hair', eyebg: 'eyewhite' };
    return CHARACTER_PARTS.find(([id]) => id === (aliases[tag] || tag))?.[1] || tag;
}

export function moveCharacterLayer(layers: CharacterLayer[], index: number, offset: number): CharacterLayer[] {
    const target = index + offset;
    if (target < 0 || target >= layers.length) return layers;
    const next = [...layers]; [next[index], next[target]] = [next[target], next[index]]; return next;
}
