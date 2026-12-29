/** Soon Seedream 使用独立的 JSON 协议，不走方舟接口。 */
export const SEEDREAM_55_SOON_MODEL_ID = 'seedream-5.5-soon';
export const SEEDREAM_50_FLASH_SOON_MODEL_ID = 'seedream-5.0-flash-soon';
export const SEEDREAM_SOON_RESOLUTIONS = ['1K', '1.5K', '2K'];

export function isSeedreamSoonModel(modelId: string | undefined | null): boolean {
    return modelId === SEEDREAM_55_SOON_MODEL_ID || modelId === SEEDREAM_50_FLASH_SOON_MODEL_ID;
}
