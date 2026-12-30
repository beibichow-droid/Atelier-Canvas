import { isKlingOfficialModel } from '../config/klingOfficial';
/**
 * 品牌 Logo 显示门禁：
 * - 第三方网关：显示
 * - OpenRouter：按底层模型品牌显示
 * - GPT Image 官 / 字节 / 即梦 / 谷歌官 / 阿里（Z-Image、Wan、Qwen）/ DeepSeek 官 / 小米 MiMo：官方亦显示
 * - 不常用（隐藏）：仍不显示，维持默认
 */
import { DEFAULT_BASE_URL } from '../config/api.constants';
import { isOpenAiImageOfficialModel } from '../config/officialImageModels';
import { isThirdPartyGatewayApiConfig } from './platformGroupTokens';
import { loadHiddenModelIdsFromLocalStorage } from './modelListDisplay';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isOpenAiOfficialModel } from '../config/openAiOfficialModels';
import { isGoogleOfficialModel } from '../config/googleOfficialModels';
import { isRunwareModel } from './runwareSoon';
import { isReplicateModel } from './replicate';
import { isRunningHubModel } from './runningHubApi';

export type BrandLogoApiConfigLike = {
  url?: string;
  id?: string;
  modelName?: string;
};

/** 字节系 + 即梦（不含阿里 Wan） */
function isByteDanceOrJimengFamily(modelId: string): boolean {
  const id = modelId.toLowerCase();
  return (
    id.includes('jimeng') ||
    id.includes('seedream') ||
    id.includes('seedance') ||
    id.includes('seed-audio') ||
    id.includes('doubao')
  );
}

/** 谷歌：Gemini / Veo / Nano Banana / Omini */
function isGoogleOfficialFamily(modelId: string): boolean {
  const id = modelId.toLowerCase();
  return (
    id.includes('gemini') ||
    id.includes('veo') ||
    id.includes('nano-banana') ||
    id.includes('omini') ||
    id.includes('omni_flash')
  );
}

/** 阿里：Z-Image / Wan / Qwen / Happy Horse / Abot World */
function isAlibabaFamily(modelId: string): boolean {
  const id = modelId.toLowerCase();
  return (
    id.includes('z-image') ||
    id.includes('zai') ||
    id.includes('wan-') ||
    id.includes('wan2') ||
    id.startsWith('wan') ||
    id.includes('qwen') ||
    id.includes('happy-horse') ||
    id.includes('happyhorse') ||
    id.includes('happy horse') ||
    id.includes('abot') ||
    id.includes('alibaba')
  );
}

/** 音乐：Suno */
function isSunoFamily(modelId: string): boolean {
  return modelId.toLowerCase().includes('suno');
}

/** DeepSeek 官渠与中转同用 deepseek-color */
function isDeepSeekFamily(modelId: string): boolean {
  return modelId.toLowerCase().includes('deepseek');
}

/** 小米 MiMo 官渠 */
function isXiaomiMimoFamily(modelId: string): boolean {
  const id = modelId.toLowerCase();
  return id.includes('mimo') || id.includes('xiaomi');
}

export function shouldShowBrandModelLogo(
  modelId: string | undefined | null,
  options?: {
    config?: BrandLogoApiConfigLike;
    globalBaseUrl?: string;
    /** 不传则读 localStorage「不常用」列表 */
    isHidden?: boolean;
  },
): boolean {
  const id = String(modelId || '').trim();
  if (!id) return false;

  const hidden =
    typeof options?.isHidden === 'boolean'
      ? options.isHidden
      : loadHiddenModelIdsFromLocalStorage().includes(id);
  if (hidden) return false;

  if (
    isOpenAiImageOfficialModel(id) || isKlingOfficialModel(id) || isGoogleOfficialModel(id) ||
    isOpenAiOfficialModel(id) || isOpenRouterModel(id) || isRunwareModel(id) || isRunningHubModel(id) || isReplicateModel(id) ||
    isByteDanceOrJimengFamily(id) ||
    isGoogleOfficialFamily(id) ||
    isAlibabaFamily(id) ||
    isSunoFamily(id) ||
    isDeepSeekFamily(id) ||
    isXiaomiMimoFamily(id)
  ) {
    return true;
  }

  if (options?.config) {
    return isThirdPartyGatewayApiConfig(
      options.config,
      options.globalBaseUrl || DEFAULT_BASE_URL,
    );
  }

  const lower = id.toLowerCase();
  if (lower.endsWith('-official')) return false;
  return true;
}
