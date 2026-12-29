/**
 * 画布 -Fal 模型 → Comfly /api/pricing 中的 model_name 映射
 * （Fal 走 /fal 路由，计费型号常与 config.modelName 不同）
 */

/** 画布 model id → pricing 基名（Fal 走 /fal 路由，计费型号常与 config.modelName 不同） */
export const FAL_CANVAS_MODEL_PRICING_BASE: Record<string, string> = {
  'nano-banana-fal': 'nano-banana',
  'gemini-3.1-flash-image-preview-fal': 'gemini-3.1-flash-image-preview',
  'gemini-nano-banana-2.1-fal': 'gemini-nano-banana-2.1',
  'nano-banana-3-fal': 'nano-banana-3',
  'gemini-3.1-flash-lite-image-fal': 'gemini-3.1-flash-lite-image',
  'nano-banana-2-fal': 'gemini-3-pro-image-preview',
  'gpt-image-2-fal': 'gpt-image-2',
  'gpt-image-2.5-sunburst-fal': 'gpt-image-2.5-sunburst',
  'gpt-image-2.5-flare-fal': 'gpt-image-2.5-flare',
  'gpt-image-2.6-sunburst-fal': 'gpt-image-2.6-sunburst',
  'gpt-image-2.6-flare-fal': 'gpt-image-2.6-flare',
  'muse-image-fal': 'muse-image',
  'mai-image-2.5-pro-fal': 'mai-image-2.5-pro',
  'fibo-2-generate-fal': 'fibo-2-generate',
  'grok-imagine-image-fal': 'grok-imagine-image',
  'grok-imagine-image-quality-fal': 'grok-imagine-image-quality',
  'grok-imagine-image-2.0-fal': 'grok-imagine-image-2.0',
  'qwen-image-3-fal': 'qwen-image-3',
  'minimax-h3-image-fal': 'minimax-h3-image',
  'kling-v4-image-fal': 'kling-v4-image',
  'kling-v4-long-image-fal': 'kling-v4-long-image',
  'z-image-turbo-fal': 'z-image-turbo',
  'moss-image-fal': 'moss-image',
  'seedream-5.0-lite-fal': 'seedream-5.0-lite',
  'seedream-5.0-pro-fal': 'seedream-5.0-pro',
  'seedream-5.0-pro-us-fal': 'seedream-5.0-pro',
  'seedream-5.5-fal': 'seedream-5.5',
  'sora-2-fal': 'sora-2',
  'sora-2-pro-fal': 'sora-2-pro',
  'google-veo3-fal': 'veo3.1',
  'google-veo3.1-pro-fal': 'veo3.1-pro',
  'google-veo3.1-fast-fal': 'veo3.1-fast',
  'google-veo3.1-lite-fal': 'veo3.1-lite',
  'gemini-omini-flash-fal': 'gemini-omni-flash',
  'gemini-omini-flash-1.2-fal': 'gemini-omni-flash-1.2',
  'grok-3-fal': 'grok-video-3',
  'grok-1.5-video-fal': 'grok-imagine-video-1.5',
  'grok-imagine-video-fal': 'grok-imagine-video',
  'grok-voice-fal': 'grok-voice',
  'qwen-audio-3-tts-fal': 'qwen-audio-3-tts',
  'qwen-audio-3.1-tts-plus-fal': 'qwen-audio-3.1-tts-plus',
  'qwen-audio-3.1-tts-flash-fal': 'qwen-audio-3.1-tts-flash',
  'heygen-voice-fal': 'heygen-voice',
  'heygen-voice-turbo-fal': 'heygen-voice-turbo',
  'gemini-3.1-flash-tts-fal': 'gemini-3.1-flash-tts',
  'gemini-3.8-flash-tts-fal': 'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts-fal': 'gemini-3.8-flash-lite-tts',
  'seed-audio-1.0-fal': 'seed-audio-1.0',
  'seed-audio-1.5-fal': 'seed-audio-1.5-text-to-audio',
  'seed-audio-1.5-video-translation-fal': 'seed-audio-1.5-video-translation',
  'elevenlabs-music-v2.5-fal': 'elevenlabs-music-v2.5',
  'elevenlabs-music-v2-fal': 'elevenlabs-music-v2',
  'minimax-music-2.5-fal': 'minimax-music-2.5',
  'minimax-music-2.6-fal': 'minimax-music-2.6',
  'minimax-speech-02-hd-fal': 'minimax-speech-02-hd',
  'minimax-speech-02-turbo-fal': 'minimax-speech-02-turbo',
  'minimax-speech-2.6-hd-fal': 'minimax-speech-2.6-hd',
  'minimax-speech-2.6-turbo-fal': 'minimax-speech-2.6-turbo',
  'minimax-speech-2.8-hd-fal': 'minimax-speech-2.8-hd',
  'minimax-speech-2.8-turbo-fal': 'minimax-speech-2.8-turbo',
  'minimax-voice-clone-fal': 'minimax-voice-clone',
  'minimax-voice-design-fal': 'minimax-voice-design',
  'kling-v2-5-turbo-fal': 'kling-video-v2-5-turbo',
  'kling-video-v2-6-fal': 'kling-video-v2-6',
  'kling-v3-fal': 'kling-video-v3',
  'kling-native-4k-fal': 'kling-video-o3-4k',
  'kling-o3-standard-fal': 'kling-video-o3',
  'kling-o3-fal': 'kling-video-o3-pro',
  'kling-o1-standard-fal': 'kling-video-o1',
  'kling-o1-fal': 'kling-video-o1-pro',
  'kling-4.0-fal': 'kling-video-v4',
  'minimax-h3-max-fal': 'minimax-h3-max',
  'wan-3.0-fal': 'wan-3.0-prime',
  'happy-horse-fal': 'happy-horse',
  'happy-wan-prime-fal': 'happy-wan-prime',
  'happy-wan-extend-fal': 'happy-wan-prime-extend-video',
  'vidu-q3-mix-fal': 'vidu-q3-mix',
  'vidu-q3-turbo-fal': 'vidu-q3-turbo',
  'vidu-q3-pro-fal': 'vidu-q3-pro',
  'vidu-q4-fal': 'vidu-q4',
  'seedance-2.0-fal': 'seedance-2.0',
  'seedance-2.5-fal': 'seedance-2.5',
  'seedance-2.5-fal-draft': 'seedance-2.5',
  'seedance-2.5-flash-fal': 'seedance-2.5-flash',
  'seedance-2.6-fal': 'seedance-2.6',
  'seedance-2.0-fast-fal': 'seedance-2.0-fast',
  'seedance-2.0-mini-fal': 'seedance-2.0-mini',
  'flux-3-fal': 'flux-3',
  'google-virtual-try-on-fal': 'google-virtual-try-on',
  'bria-fibo-edit-1.5-virtual-try-on-fal': 'bria-fibo-edit-1.5-virtual-try-on',
  'bria-fibo-edit-1.5-edit-fal': 'bria-fibo-edit-1.5-edit',
  'bria-fibo-edit-1.5-product-holding-fal': 'bria-fibo-edit-1.5-product-holding',
  'bria-fibo-2-edit-fal': 'bria-fibo-2-edit',
  'id-v2v-fal': 'id-v2v',
};

/** 画布 config.id → pricing 基名（modelName 尚未收录 /api/pricing 时的 fallback） */
export const CANVAS_MODEL_ID_PRICING_BASE: Record<string, string> = {
  'seedance-2.0-mini-sdols': 'doubao-seedance-2-0-260128',
  'seedance-2.5-sdols': 'doubao-seedance-2-0-260128',
  'seedance-2.6-sdols': 'doubao-seedance-2.6',
  'seedance-2.6-flash-sdols': 'doubao-seedance-2.6-flash',
};

/** config.modelName → pricing model_name（直连 API / 历史命名与 /api/pricing 不一致） */
export const COMFLY_API_MODEL_PRICING_ALIASES: Record<string, string> = {
  'bria/fibo-2/generate': 'fibo-2-generate',
  // Kling 直连 API（Fal 版已在 FAL_CANVAS_MODEL_PRICING_BASE）
  'kling-v2-5-turbo': 'kling-video-v2-5-turbo',
  'kling-v2-6': 'kling-video-v2-6',
  'kling-v3': 'kling-video-v3',
  'kling-v3-omni': 'kling-video-v3-omni',
  'kling/v4': 'kling-video-v4',
  'kling/v4/text-to-image': 'kling-v4-image',
  'kling/v4/image-to-image': 'kling-v4-image',
  'kling/v4/long-image': 'kling-v4-long-image',
  // Veo 3.1 原版 components 与 Fal/定价基名
  'veo3.1-components': 'veo3.1',
  // Grok Video Fal modelName
  'grok-imagine-video': 'grok-video-3',
  'xai/grok-imagine-video/v1.5/text-to-video': 'grok-imagine-video-1.5',
  'xai/grok-imagine-video/text-to-video': 'grok-imagine-video',
  'bytedance/seedance-2.5/flash': 'seedance-2.5-flash',
  'bytedance/seedance-2.6': 'seedance-2.6',
  'alibaba/happy-horse': 'happy-horse',
  'alibaba/happy-wan/prime': 'happy-wan-prime',
  'alibaba/happy-wan/prime/extend-video': 'happy-wan-prime-extend-video',
  'fal-ai/vidu/q3/reference-to-video/mix': 'vidu-q3-mix',
  'fal-ai/vidu/q3/text-to-video/turbo': 'vidu-q3-turbo',
  'fal-ai/vidu/q3/image-to-video/turbo': 'vidu-q3-turbo',
  'fal-ai/vidu/q3/text-to-video': 'vidu-q3-pro',
  'fal-ai/vidu/q3/image-to-video': 'vidu-q3-pro',
  'fal-ai/vidu/q4/reference-to-video': 'vidu-q4',
  'fal-ai/vidu/q4/image-to-video': 'vidu-q4',
  'xai/grok-voice': 'grok-voice',
  'alibaba/qwen-audio-3-tts': 'qwen-audio-3-tts',
  'alibaba/qwen-audio-3.1-tts/plus': 'qwen-audio-3.1-tts-plus',
  'alibaba/qwen-audio-3.1-tts/flash': 'qwen-audio-3.1-tts-flash',
  'heygen/heygen-voice': 'heygen-voice',
  'heygen/heygen-voice/turbo': 'heygen-voice-turbo',
  'fal-ai/gemini-3.1-flash-tts': 'gemini-3.1-flash-tts',
  'google/gemini-omni-flash/v1.2': 'gemini-omni-flash-1.2',
  'google/gemini-3.8-flash-tts': 'gemini-3.8-flash-tts',
  'google/gemini-3.8-flash-lite-tts': 'gemini-3.8-flash-lite-tts',
  'bytedance/seed-audio-1.0': 'seed-audio-1.0',
  'bytedance/seed-audio-1.5/text-to-audio': 'seed-audio-1.5-text-to-audio',
  'bytedance/seed-audio-1.5/video-dubbing': 'seed-audio-1.5-video-dubbing',
  'bytedance/seed-audio-1.5/stem-separation': 'seed-audio-1.5-stem-separation',
  'bytedance/seed-audio-1.5/video-translation': 'seed-audio-1.5-video-translation',
  'elevenlabs/music/v2.5': 'elevenlabs-music-v2.5',
  'elevenlabs/music/v2': 'elevenlabs-music-v2',
  'fal-ai/minimax-music/v2.5': 'minimax-music-2.5',
  'fal-ai/minimax-music/v2.6': 'minimax-music-2.6',
  'fal-ai/minimax/speech-02-hd': 'minimax-speech-02-hd',
  'fal-ai/minimax/speech-02-turbo': 'minimax-speech-02-turbo',
  'fal-ai/minimax/speech-2.6-hd': 'minimax-speech-2.6-hd',
  'fal-ai/minimax/speech-2.6-turbo': 'minimax-speech-2.6-turbo',
  'fal-ai/minimax/speech-2.8-hd': 'minimax-speech-2.8-hd',
  'fal-ai/minimax/speech-2.8-turbo': 'minimax-speech-2.8-turbo',
  'fal-ai/minimax/voice-clone': 'minimax-voice-clone',
  'fal-ai/minimax/voice-design': 'minimax-voice-design',
  // Nano Banana 历史 modelName / Fal 渠道
  'nano-banana-2': 'nano-banana-pro',
  'google/nano-banana-2.1': 'gemini-nano-banana-2.1',
  // Gemini 2.5 Flash 官（config 带 -preview 后缀）
  'gemini-2.5-flash-image-preview': 'gemini-2.5-flash-image',
  // Seedance 2.0 Mini（定价表尚未单独收录时，暂按满血版估算）
  'doubao-seedance-2.0-mini': 'doubao-seedance-2-0-260128',
  // Seedream 5.0 Pro API（第三方 model=seedream-v5-pro，定价表收录前按 5.0 估算）
  'seedream-v5-pro': 'doubao-seedream-5-0-260128',
};

export function isFalCanvasModelId(configId: string | undefined | null): boolean {
  const id = String(configId || '').trim();
  return id.endsWith('-fal') || id in FAL_CANVAS_MODEL_PRICING_BASE;
}

/** 将 config.modelName（如 openai/gpt-image-2）规范为 pricing 可查的名称 */
export function normalizePricingLookupModelName(modelName: string): string {
  let name = String(modelName || '').trim();
  if (!name) return name;
  if (name.startsWith('openai/')) {
    name = name.slice('openai/'.length);
  }
  if (name.startsWith('fal-ai/')) {
    name = name.slice('fal-ai/'.length).replace(/\//g, '-');
  }
  if (name.startsWith('xai/')) {
    name = name.slice('xai/'.length).replace(/\//g, '-');
  }
  if (name.startsWith('google/')) {
    name = name.slice('google/'.length).replace(/\//g, '-');
  }
  if (name.startsWith('meta/')) {
    name = name.slice('meta/'.length).replace(/\//g, '-');
  }
  if (name.startsWith('microsoft/')) {
    name = name.slice('microsoft/'.length).replace(/\//g, '-');
  }
  if (name.startsWith('alibaba/')) {
    name = name.slice('alibaba/'.length).replace(/\//g, '-');
  }
  if (name.startsWith('heygen/')) {
    name = name.slice('heygen/'.length).replace(/\//g, '-');
  }
  if (name.startsWith('blackforestlabs/')) {
    name = name.slice('blackforestlabs/'.length).replace(/\//g, '-');
  }
  return name;
}

export function resolveFalCanvasPricingBaseName(
  configId: string | undefined | null,
  configuredModelName: string | undefined | null,
): string | null {
  const id = String(configId || '').trim();
  if (CANVAS_MODEL_ID_PRICING_BASE[id]) {
    return CANVAS_MODEL_ID_PRICING_BASE[id];
  }
  if (FAL_CANVAS_MODEL_PRICING_BASE[id]) {
    return FAL_CANVAS_MODEL_PRICING_BASE[id];
  }
  const modelName = String(configuredModelName || '').trim();
  if (modelName && COMFLY_API_MODEL_PRICING_ALIASES[modelName]) {
    return COMFLY_API_MODEL_PRICING_ALIASES[modelName];
  }
  if (!isFalCanvasModelId(id)) return null;
  const normalized = normalizePricingLookupModelName(modelName);
  return normalized || null;
}

/** UI 分辨率 → pricing 后缀（按 Comfly 定价表） */
export function pricingResolutionSuffixes(uiResolution: string | undefined | null): string[] {
  const r = String(uiResolution ?? '').trim();
  const out: string[] = [];
  if (r === '512px') out.push('-512px');
  if (r === '2K') out.push('-2k');
  if (r === '4K') out.push('-4k');
  if (r === '8K') out.push('-8k');
  return out;
}
