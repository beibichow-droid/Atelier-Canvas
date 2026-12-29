/** Sora 角色库：Comfly /sora/v1/characters 与 Fal fal-ai/sora-2/characters */

import type { ApiConfig } from '../config/api.types';
import { getDefaultSora2FalCharacterEndpoint } from './sora2VideoFal';

export type SoraCharacterChannel = 'auto' | 'comfly' | 'fal';

const SORA_CONFIG_ORDER: Record<SoraCharacterChannel, string[]> = {
    auto: ['sora-2-pro-fal', 'sora-2-fal', 'sora-2-pro', 'sora-2'],
    fal: ['sora-2-pro-fal', 'sora-2-fal', 'sora-2-pro', 'sora-2'],
    comfly: ['sora-2-pro', 'sora-2', 'sora-2-pro-fal', 'sora-2-fal'],
};

export function findSoraCharacterApiConfig(
    apiConfigs: ApiConfig[],
    channel: SoraCharacterChannel = 'auto',
): { config: ApiConfig; isFal: boolean } | null {
    for (const id of SORA_CONFIG_ORDER[channel]) {
        const config = apiConfigs.find((c) => c.type === 'Video' && c.id === id);
        if (config) {
            return { config, isFal: id.endsWith('-fal') };
        }
    }
    return null;
}

export function isFalSoraCharacterEndpoint(endpoint: string): boolean {
    return /fal-ai\/sora-2\/characters/i.test(endpoint);
}

export function resolveSoraCharacterEndpoint(
    baseUrl: string,
    isFal: boolean,
    customEndpoint?: string,
): string {
    const trimmed = String(customEndpoint || '').trim();
    if (trimmed) return trimmed;
    const root = (baseUrl || 'https://ai.comfly.org').replace(/\/+$/, '');
    return isFal ? getDefaultSora2FalCharacterEndpoint(root) : `${root}/sora/v1/characters`;
}

export function parseSoraCharacterCreateResponse(
    data: Record<string, unknown>,
): { id: string; name: string; imageUrl: string } | null {
    const id = String(data.id || '').trim();
    const name = String(data.name || data.username || '').trim();
    if (!id || !name) return null;
    const imageUrl = String(data.profile_picture_url || '');
    return { id, name, imageUrl };
}
