/**
 * Video 模型 Logo - 用于视频节点底栏 / 下拉等
 * 即梦 / 字节官方亦显示品牌图。
 */

const LOGO_GEMINI = new URL('../../logo/gemini-color.webp', import.meta.url).href;
const LOGO_OPENAI_LIGHT = new URL('../../logo/openai.webp', import.meta.url).href;
const LOGO_OPENAI_DARK = new URL('../../logo/openai bai.webp', import.meta.url).href;
const LOGO_JIMENG = new URL('../../logo/jimeng-color.webp', import.meta.url).href;
const LOGO_GROK_LIGHT = new URL('../../logo/grok.webp', import.meta.url).href;
const LOGO_GROK_DARK = new URL('../../logo/grok bai.webp', import.meta.url).href;
const LOGO_DOUBAO = new URL('../../logo/doubao-color.webp', import.meta.url).href;
const LOGO_KLING = new URL('../../logo/kling-color.webp', import.meta.url).href;
const LOGO_VIDU = new URL('../../logo/vidu-color.webp', import.meta.url).href;
const LOGO_MJ_LIGHT = new URL('../../logo/midjourney.webp', import.meta.url).href;
const LOGO_MJ_DARK = new URL('../../logo/midjourney bai.webp', import.meta.url).href;
const LOGO_MINIMAX = new URL('../../logo/minimax-color.webp', import.meta.url).href;
const LOGO_METASO = new URL('../../logo/metaso.png', import.meta.url).href;
const LOGO_META = new URL('../../logo/meta.svg', import.meta.url).href;
const LOGO_QWEN = new URL('../../logo/qwen-color.webp', import.meta.url).href;
const LOGO_FLUX_LIGHT = new URL('../../logo/flux.webp', import.meta.url).href;
const LOGO_FLUX_DARK = new URL('../../logo/flux bai.webp', import.meta.url).href;
const LOGO_SAND_AI_LIGHT = new URL('../../logo/sand-ai.svg', import.meta.url).href;
const LOGO_SAND_AI_DARK = new URL('../../logo/sand-ai-bai.svg', import.meta.url).href;

export function getVideoModelLogoUrl(modelIdOrName: string, isDark: boolean): string | null {
  const id = (modelIdOrName || '').toLowerCase();
  if (!id) return null;

  // 即梦优先（含 jimeng-cli-seedance*）
  if (id.includes('jimeng')) return LOGO_JIMENG;

  if (id.includes('sora') || id.includes('openai')) {
    return isDark ? LOGO_OPENAI_DARK : LOGO_OPENAI_LIGHT;
  }
  if (id.includes('veo') || id.includes('gemini') || id.includes('omini') || id.includes('omni_flash') || id.includes('omni-flash')) {
    return LOGO_GEMINI;
  }
  if (id.includes('grok')) return isDark ? LOGO_GROK_DARK : LOGO_GROK_LIGHT;
  if (id.includes('vidu')) return LOGO_VIDU;
  if (id.includes('kling')) return LOGO_KLING;
  // 字节 Seedance / Seed Audio / 豆包
  if (id.includes('seedance') || id.includes('seed-audio') || id.includes('doubao')) {
    return LOGO_DOUBAO;
  }
  if (id.includes('mj-video') || id.includes('midjourney')) {
    return isDark ? LOGO_MJ_DARK : LOGO_MJ_LIGHT;
  }
  if (id.includes('metaso')) return LOGO_METASO;
  if (id.includes('muse-video') || id === 'muse video') return LOGO_META;
  if (id.includes('hailuo') || id.includes('minimax')) return LOGO_MINIMAX;
  // 阿里 Wan / Happy Horse
  if (id.includes('wan') || id.includes('happy-horse') || id.includes('happyhorse') || id.includes('happy horse')) return LOGO_QWEN;
  if (id.includes('flux') || id.includes('blackforestlabs')) {
    return isDark ? LOGO_FLUX_DARK : LOGO_FLUX_LIGHT;
  }
  if (id.includes('sand-ai') || id.includes('magi-2') || id === 'magi-2') {
    return isDark ? LOGO_SAND_AI_DARK : LOGO_SAND_AI_LIGHT;
  }

  return null;
}
