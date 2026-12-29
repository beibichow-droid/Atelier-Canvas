/**
 * Soon 旧 Fal 队列地址识别与渠道头，零依赖。
 * tauriProxy 只需要这一个函数；若直接引用 geminiOmniFlashSoon，会经 Fal / GPT Image 模块
 * 一路连回 mediaHostingOss，形成循环导入。
 */

/** 与 geminiOmniFlashSoon 的 GEMINI_OMNI_FLASH_SOON_REQUEST_MODEL 保持一致 */
const GEMINI_OMNI_FLASH_SOON_REQUEST_MODEL = 'gemini-omni-1.2-flash';

export function isGeminiOmniFlashSoonQueueUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if (host !== 'soonstudio.ai' && !host.endsWith('.soonstudio.ai')) return false;
        const path = parsed.pathname;
        if (path === '/fal' || path.startsWith('/fal/')) return false;
        return path.includes('/google/gemini-omni-flash/');
    } catch {
        return false;
    }
}

/** 仅给旧的 Fal 队列地址补渠道头。/v1/videos 由提交和轮询自己带模型头。 */
export function withGeminiOmniFlashSoonChannel(url: string, options: RequestInit = {}): RequestInit {
    if (!isGeminiOmniFlashSoonQueueUrl(url)) return options;
    const headers = new Headers(options.headers);
    if (!headers.has('x-studio-channel-group')) {
        headers.set('x-studio-channel-group', 'default');
    }
    if (!headers.has('x-studio-request-model')) {
        headers.set('x-studio-request-model', GEMINI_OMNI_FLASH_SOON_REQUEST_MODEL);
    }
    return { ...options, headers };
}
