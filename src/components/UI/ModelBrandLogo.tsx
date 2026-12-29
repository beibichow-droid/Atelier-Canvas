/**
 * 第三方模型品牌 Logo；不常用 / 无映射时回退 fallback（Lucide 等）。
 */
import React from 'react';
import {
  resolveModelBrandLogoUrl,
  type ModelBrandLogoKind,
} from '../../utils/resolveModelBrandLogo';
import type { BrandLogoApiConfigLike } from '../../utils/modelBrandLogoGate';

export interface ModelBrandLogoProps {
  modelId?: string | null;
  kind: ModelBrandLogoKind;
  isDark: boolean;
  config?: BrandLogoApiConfigLike;
  globalBaseUrl?: string;
  isHidden?: boolean;
  size?: number;
  className?: string;
  fallback?: React.ReactNode;
}

export function ModelBrandLogo({
  modelId,
  kind,
  isDark,
  config,
  globalBaseUrl,
  isHidden,
  size = 13,
  className = '',
  fallback = null,
}: ModelBrandLogoProps) {
  const url = resolveModelBrandLogoUrl(modelId, kind, isDark, {
    config,
    globalBaseUrl,
    isHidden,
  });
  if (!url) return <>{fallback}</>;
  return (
    <span
      className={`model-brand-logo shrink-0 ${
        isDark ? 'model-brand-logo--dark' : 'model-brand-logo--light'
      } ${className}`.trim()}
      style={{
        width: size,
        height: size,
        ['--model-brand-logo' as string]: `url(${JSON.stringify(url)})`,
      }}
      aria-hidden
    />
  );
}
