/**
 * Music / Speech 底栏品牌 Logo：
 * - Suno：亮色 suno.webp，暗色 suno baise.webp
 * - Elevenlabs：官方 11 符号（画布 mask 按亮/暗上色）
 * - Seed Audio（字节 Seed）：豆包 Logo（与 Seedance / Seedream 一致）
 */

const LOGO_SUNO_LIGHT = new URL('../../logo/suno.webp', import.meta.url).href;
const LOGO_SUNO_DARK = new URL('../../logo/suno baise.webp', import.meta.url).href;
const LOGO_ELEVENLABS = new URL('../../logo/elevenlabs.svg', import.meta.url).href;
const LOGO_DOUBAO = new URL('../../logo/doubao-color.webp', import.meta.url).href;
const LOGO_HEYGEN = new URL('../../logo/heygen.svg', import.meta.url).href;

export function getMusicModelLogoUrl(modelIdOrName: string, isDark: boolean): string | null {
  const id = (modelIdOrName || '').toLowerCase();
  if (!id) return null;

  if (id.includes('suno')) {
    return isDark ? LOGO_SUNO_DARK : LOGO_SUNO_LIGHT;
  }
  if (id.includes('elevenlabs')) {
    return LOGO_ELEVENLABS;
  }
  if (id.includes('heygen')) return LOGO_HEYGEN;
  // Seed Audio 1.0 → 豆包 UI
  if (id.includes('seed-audio')) {
    return LOGO_DOUBAO;
  }

  return null;
}
