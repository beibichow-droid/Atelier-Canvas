/** 去除背景节点：模型/渠道选择 */

export type RembgProviderId = 'fal' | 'nb3-segment';

export const REMBG_PROVIDER_OPTIONS: Array<{ id: RembgProviderId; label: string }> = [
    { id: 'fal', label: 'Fal Rembg' },
    { id: 'nb3-segment', label: 'Nano Banana 3 · Fal' },
];

export function normalizeRembgProvider(raw: unknown): RembgProviderId {
    const s = String(raw || '').trim();
    if (s === 'nb3-segment') return 'nb3-segment';
    return 'fal';
}

export function rembgProviderLabel(id: RembgProviderId): string {
    return REMBG_PROVIDER_OPTIONS.find((o) => o.id === id)?.label || id;
}

export function rembgNodeTitle(id: RembgProviderId): string {
    return id === 'nb3-segment' ? '指定对象抠图' : '去除背景';
}
