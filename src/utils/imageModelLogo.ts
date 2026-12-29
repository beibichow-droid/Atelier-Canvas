/**
 * Image 模型 Logo - 用于绘画节点底栏 / 下拉等
 * 谷歌官 / 阿里（Z-Image、Wan、Qwen、Abot）/ MiniMax / 字节 / 即梦 / 混元 3D / Tripo 均可映射。
 */

const LOGO_GEMINI = new URL('../../logo/gemini-color.webp', import.meta.url).href;
const LOGO_OPENAI_LIGHT = new URL('../../logo/openai.webp', import.meta.url).href;
const LOGO_OPENAI_DARK = new URL('../../logo/openai bai.webp', import.meta.url).href;
const LOGO_JIMENG = new URL('../../logo/jimeng-color.webp', import.meta.url).href;
const LOGO_QWEN = new URL('../../logo/qwen-color.webp', import.meta.url).href;
const LOGO_FLUX_LIGHT = new URL('../../logo/flux.webp', import.meta.url).href;
const LOGO_FLUX_DARK = new URL('../../logo/flux bai.webp', import.meta.url).href;
const LOGO_MJ_LIGHT = new URL('../../logo/midjourney.webp', import.meta.url).href;
const LOGO_MJ_DARK = new URL('../../logo/midjourney bai.webp', import.meta.url).href;
const LOGO_GROK_LIGHT = new URL('../../logo/grok.webp', import.meta.url).href;
const LOGO_GROK_DARK = new URL('../../logo/grok bai.webp', import.meta.url).href;
const LOGO_META = new URL('../../logo/meta.svg', import.meta.url).href;
const LOGO_BRIA = new URL('../../logo/briaai.svg', import.meta.url).href;
const LOGO_MICROSOFT = new URL('../../logo/microsoft.svg', import.meta.url).href;
const LOGO_DOUBAO = new URL('../../logo/doubao-color.webp', import.meta.url).href;
const LOGO_ZAI_LIGHT = new URL('../../logo/zai.webp', import.meta.url).href;
const LOGO_ZAI_DARK = new URL('../../logo/zai bai.webp', import.meta.url).href;
const LOGO_HUNYUAN = new URL('../../logo/hunyuan.svg', import.meta.url).href;
const LOGO_TRIPO = new URL('../../logo/tripo.svg', import.meta.url).href;
const LOGO_MOSS = new URL('../../logo/moss.svg', import.meta.url).href;
const LOGO_HEYGEN = new URL('../../logo/heygen.svg', import.meta.url).href;
const LOGO_MINIMAX = new URL('../../logo/minimax-color.webp', import.meta.url).href;

export function getImageModelLogoUrl(modelIdOrName: string, isDark: boolean): string | null {
  const id = (modelIdOrName || '').toLowerCase();
  if (!id) return null;
  if (id.includes('kling')) return new URL('../../logo/kling-color.webp', import.meta.url).href;

  // 即梦 CLI
  if (id.includes('jimeng')) return LOGO_JIMENG;

  // Nano Banana 系列与 Gemini 同品牌展示（不再用香蕉图标）
  if (id.includes('nano-banana') || id.includes('gemini')) return LOGO_GEMINI;
  // 阿里：Qwen / Wan / Abot World；Z-Image 用 zai 资源
  if (id.includes('qwen') || id.includes('wan') || id.includes('abot') || id.includes('alibaba')) return LOGO_QWEN;
  if (id.includes('z-image') || id.includes('zai')) {
    return isDark ? LOGO_ZAI_DARK : LOGO_ZAI_LIGHT;
  }
  if (
    id.includes('gpt-image') ||
    id.includes('gpt-4o-image') ||
    id.includes('openai') ||
    id === 'codex-image' ||
    id.includes('codex')
  ) {
    return isDark ? LOGO_OPENAI_DARK : LOGO_OPENAI_LIGHT;
  }
  if (id.includes('flux')) return isDark ? LOGO_FLUX_DARK : LOGO_FLUX_LIGHT;
  if (id.includes('midjourney') || id.includes('mj-v') || id === 'mj-v6') {
    return isDark ? LOGO_MJ_DARK : LOGO_MJ_LIGHT;
  }
  if (id.includes('grok')) return isDark ? LOGO_GROK_DARK : LOGO_GROK_LIGHT;
  if (id.includes('muse-image') || id.includes('muse-image-fal')) return LOGO_META;
  if (id.includes('fibo') || id.includes('bria')) return LOGO_BRIA;
  if (id.includes('mai-image') || id.includes('microsoft')) return LOGO_MICROSOFT;
  // 字节 Seedream / Seed Audio / 豆包
  if (id.includes('seedream') || id.includes('seed-audio') || id.includes('doubao')) {
    return LOGO_DOUBAO;
  }
  if (id.includes('heygen')) return LOGO_HEYGEN;
  if (id.includes('hailuo') || id.includes('minimax')) return LOGO_MINIMAX;
  if (id.includes('hunyuan')) return LOGO_HUNYUAN;
  if (id.includes('tripo')) return LOGO_TRIPO;
  if (id.includes('moss')) return LOGO_MOSS;

  return null;
}
