/**
 * 统一解析模型品牌 Logo URL（含第三方门禁）。
 */
import { getChatModelLogoUrl } from './chatModelLogo';
import { getImageModelLogoUrl } from './imageModelLogo';
import { getMusicModelLogoUrl } from './musicModelLogo';
import { getVideoModelLogoUrl } from './videoModelLogo';
import { resolveRunningHubBrandText } from '../config/runningHubModels';
import { FLOW_IMAGE_MODELS, flowVideoModel } from '../config/flowWebModels';
import {
  shouldShowBrandModelLogo,
  type BrandLogoApiConfigLike,
} from './modelBrandLogoGate';

export type ModelBrandLogoKind = 'chat' | 'image' | 'video' | 'music';

export function resolveModelBrandLogoUrl(
  modelId: string | undefined | null,
  kind: ModelBrandLogoKind,
  isDark: boolean,
  options?: {
    config?: BrandLogoApiConfigLike;
    globalBaseUrl?: string;
    isHidden?: boolean;
  },
): string | null {
  if ((kind === 'image' && FLOW_IMAGE_MODELS.some(model => model.id === modelId)) || (kind === 'video' && flowVideoModel(modelId))) {
    return getImageModelLogoUrl('nano-banana', isDark);
  }
  if (!shouldShowBrandModelLogo(modelId, options)) return null;
  const id = resolveRunningHubBrandText(String(modelId || '').trim());
  if (kind === 'chat') return getChatModelLogoUrl(id, isDark);
  if (kind === 'video') return getVideoModelLogoUrl(id, isDark);
  if (kind === 'music') return getMusicModelLogoUrl(id, isDark);
  return getImageModelLogoUrl(id, isDark);
}
