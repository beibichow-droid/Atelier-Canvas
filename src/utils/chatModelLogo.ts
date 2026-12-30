/**
 * Chat 模型 Logo - 与 Chat 对话头像 / 模型下拉一致，支持暗色/亮色主题
 * 是否展示由 `shouldShowBrandModelLogo` 门禁（第三方；排除不常用）。
 */

const CHAT_LOGO_GEMINI = new URL('../../logo/gemini-color.webp', import.meta.url).href;
const CHAT_LOGO_OPENAI_LIGHT = new URL('../../logo/openai.webp', import.meta.url).href;
const CHAT_LOGO_OPENAI_DARK = new URL('../../logo/openai bai.webp', import.meta.url).href;
const CHAT_LOGO_DEEPSEEK = new URL('../../logo/deepseek-color.webp', import.meta.url).href;
const CHAT_LOGO_CLAUDE = new URL('../../logo/claudecode-color.webp', import.meta.url).href;
const CHAT_LOGO_MOONSHOT_LIGHT = new URL('../../logo/moonshot.webp', import.meta.url).href;
const CHAT_LOGO_MOONSHOT_DARK = new URL('../../logo/moonshot baise.webp', import.meta.url).href;
const CHAT_LOGO_GROK_LIGHT = new URL('../../logo/grok.webp', import.meta.url).href;
const CHAT_LOGO_GROK_DARK = new URL('../../logo/grok bai.webp', import.meta.url).href;
const CHAT_LOGO_MINIMAX = new URL('../../logo/minimax-color.webp', import.meta.url).href;
const CHAT_LOGO_ZHIPU = new URL('../../logo/zhipu-color.webp', import.meta.url).href;
const CHAT_LOGO_QWEN = new URL('../../logo/qwen-color.webp', import.meta.url).href;
const CHAT_LOGO_DOUBAO = new URL('../../logo/doubao-color.webp', import.meta.url).href;
const CHAT_LOGO_XIAOMI = new URL('../../logo/xiaomi-color.svg', import.meta.url).href;
const CHAT_LOGO_JEV = new URL('../../logo/jev.svg', import.meta.url).href;
const OPENROUTER_VENDOR_LOGOS: Record<string, string> = {
  meta: new URL('../../logo/meta.svg', import.meta.url).href,
  'meta-llama': new URL('../../logo/meta.svg', import.meta.url).href,
  microsoft: new URL('../../logo/microsoft.svg', import.meta.url).href,
  tencent: new URL('../../logo/hunyuan.svg', import.meta.url).href,
  nvidia: new URL('../features/apiAccess/logos/nvidia-transparent.png', import.meta.url).href,
  mistralai: new URL('../features/apiAccess/logos/mistral-transparent.png', import.meta.url).href,
  meituan: new URL('../features/apiAccess/logos/longcat-transparent.png', import.meta.url).href,
  fireworks: new URL('../features/apiAccess/logos/fireworks-transparent.png', import.meta.url).href,
  stepfun: new URL('../features/apiAccess/logos/stepfun-transparent.png', import.meta.url).href,
  perplexity: new URL('../features/apiAccess/logos/perplexity-transparent.png', import.meta.url).href,
  openrouter: new URL('../features/apiAccess/logos/openrouter-transparent.png', import.meta.url).href,
};

export function getChatModelLogoUrl(modelId: string, isDark: boolean): string | null {
  const id = (modelId || '').toLowerCase();
  if (!id) return null;
  if (id.startsWith('openrouter:')) {
    const vendor = id.slice('openrouter:'.length).split('/')[0];
    if (OPENROUTER_VENDOR_LOGOS[vendor]) return OPENROUTER_VENDOR_LOGOS[vendor];
  }

  if (id.includes('gemini') || id.includes('gemma') || id.startsWith('google:')) return CHAT_LOGO_GEMINI;
  if (
    id.includes('gpt') ||
    id.includes('openai') ||
    /(^|[^a-z0-9])(o1|o3|o4)([^a-z0-9]|$)/.test(id)
  ) {
    return isDark ? CHAT_LOGO_OPENAI_DARK : CHAT_LOGO_OPENAI_LIGHT;
  }
  if (id.includes('deepseek')) return CHAT_LOGO_DEEPSEEK;
  if (id.includes('claude')) return CHAT_LOGO_CLAUDE;
  if (id.includes('kimi') || id.includes('moonshot')) {
    return isDark ? CHAT_LOGO_MOONSHOT_DARK : CHAT_LOGO_MOONSHOT_LIGHT;
  }
  if (id.includes('grok')) return isDark ? CHAT_LOGO_GROK_DARK : CHAT_LOGO_GROK_LIGHT;
  if (id.includes('minimax')) return CHAT_LOGO_MINIMAX;
  if (id.includes('glm') || id.includes('zhipu')) return CHAT_LOGO_ZHIPU;
  if (id.includes('qwen')) return CHAT_LOGO_QWEN;
  if (id.includes('doubao') || id.includes('seed-2') || id.includes('seed_2')) {
    return CHAT_LOGO_DOUBAO;
  }
  if (id.includes('mimo') || id.includes('xiaomi')) return CHAT_LOGO_XIAOMI;
  if (id.includes('jev')) return CHAT_LOGO_JEV;

  // 未收录品牌图形时使用厂商字母标记，不冒用其他品牌的 Logo。
  if (id.startsWith('openrouter:')) {
    const initials = id.slice('openrouter:'.length).split('/')[0].replace(/[^a-z0-9]/g, '').slice(0, 2).toUpperCase();
    return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="12" y="17" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="700">${initials}</text></svg>`)}`;
  }

  return null;
}
