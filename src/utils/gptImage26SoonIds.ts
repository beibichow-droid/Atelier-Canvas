import { SEEDREAM_55_SOON_MODEL_ID, SEEDREAM_50_FLASH_SOON_MODEL_ID } from './seedreamSoonIds';
import { GEMINI_NANO_BANANA_3_SOON_MODEL_ID } from './nanoBanana3SoonIds';

/** Soon gpt-image-2.6 纯常量，供 api.constants 引用，避免与 soonVideoApi 循环导入 */
export const GPT_IMAGE_26_SOON_MODEL_ID = 'gpt-image-2.6-soon';
export const GPT_IMAGE_26_SOON_API_MODEL = 'gpt-image-2.6';
/** Soon gpt-image-2.6-1k（https://soonstudio.ai/model/openai/gpt-image-2-6-1k）：分辨率锁定 1K，单次 1 张，支持 quality auto/low */
export const GPT_IMAGE_26_1K_SOON_MODEL_ID = 'gpt-image-2.6-1k-soon';
export const GPT_IMAGE_26_1K_SOON_API_MODEL = 'gpt-image-2.6-1k';
export const GPT_IMAGE_26_1K_SOON_RATIOS = ['1:1', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5', '16:9', '9:16', '21:9', '9:21'];
/** Soon gpt-image-2.5-1k（https://soonstudio.ai/model/openai/gpt-image-2-5-1k）：分辨率锁定 1K，支持 quality */
export const GPT_IMAGE_25_1K_SOON_MODEL_ID = 'gpt-image-2.5-1k-soon';
export const GPT_IMAGE_25_1K_SOON_API_MODEL = 'gpt-image-2.5-1k';
/** Soon 尺寸下拉：比例或 auto（无 1K/2K/4K） */
export const GPT_IMAGE_26_SOON_RATIOS = ['Auto', '1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4', '5:4', '4:5', '21:9', '9:21', '3:1', '1:3'];

/** 仅在 API 渠道选中 Soon 网关时出现在模型列表里的模型 */
export const SOON_GATEWAY_ONLY_GEN_MODEL_IDS: readonly string[] = [
    GPT_IMAGE_26_SOON_MODEL_ID,
    GPT_IMAGE_26_1K_SOON_MODEL_ID,
    GPT_IMAGE_25_1K_SOON_MODEL_ID,
    SEEDREAM_55_SOON_MODEL_ID,
    SEEDREAM_50_FLASH_SOON_MODEL_ID,
    GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
];

export function isSoonGatewayOnlyGenModel(modelId: string | undefined | null): boolean {
    return SOON_GATEWAY_ONLY_GEN_MODEL_IDS.includes(String(modelId || '').trim());
}
