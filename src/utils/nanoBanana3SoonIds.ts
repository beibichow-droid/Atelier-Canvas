/** Soon gemini-nano-banana-3 纯常量，供 api.constants 与 gptImage26SoonIds 引用，避免循环导入 */
export const GEMINI_NANO_BANANA_3_SOON_MODEL_ID = 'gemini-nano-banana-3-soon';
export const GEMINI_NANO_BANANA_3_SOON_API_MODEL = 'gemini-nano-banana-3';

/** Soon 文档支持的 14 档比例（Auto 在请求时映射为 1:1） */
export const GEMINI_NANO_BANANA_3_SOON_RATIOS = [
    'Auto',
    '1:1',
    '1:4',
    '1:8',
    '2:3',
    '3:2',
    '3:4',
    '4:1',
    '4:3',
    '4:5',
    '5:4',
    '8:1',
    '9:16',
    '16:9',
    '21:9',
] as const;

/** Soon 文档支持的 4 档分辨率（Auto 在请求时映射为 1K） */
export const GEMINI_NANO_BANANA_3_SOON_RESOLUTIONS = ['Auto', '1K', '2K', '4K', '8K'] as const;

export function isGeminiNanoBanana3SoonModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GEMINI_NANO_BANANA_3_SOON_MODEL_ID;
}
