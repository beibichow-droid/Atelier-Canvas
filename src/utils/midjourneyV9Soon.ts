import { sharedEndpointId } from '../config/endpointConnections';
import { soonAccountApiOrigin } from './platformApi';
import { soonVideoRequestHeaders } from './soonVideoApi';

/**
 * Soon Midjourney-v9（https://soonstudio.ai/model/midjourney/midjourney-v9）：
 * - 提交：POST {soonOrigin}/v1/images/generations（JSON，model: "Midjourney-v9"）
 * - 轮询：GET {soonOrigin}/v1/images/tasks/{task_id}（同 API Key、同 x-studio-channel-group、x-studio-request-model: Midjourney-v9）
 * - 结果：SUCCESS 时读取 data.urls 全部图片（1K/2K 为 4 张，4K 为 1 张 ~6K）；data.url 仅首图
 * - 限制：
 *   - 完整 prompt 1–2048 字符；去掉链接与 --flags 后纯文本 ≤ 1024 字符
 *   - 禁止发送 --v / --niji / --fast / --relax / --turbo / --hd / --draft / --q
 *   - generate 最多 1 张公网 HTTPS 垫图放 images；4K 拒绝参考图与 --thinking
 *   - blend（action: "blend"）接受 2–5 张公网 HTTPS 图，aspect_ratio 仅 1:1 / 3:2 / 2:3，不传 prompt / quality
 *   - variation（action: "variation"）传 source_task_id + index (1–4)，不传 prompt / images / quality，不支持 4K 结果
 */
export const SOON_MJ_V9_API_MODEL = 'Midjourney-v9';
export const SOON_MJ_LEGACY_API_MODEL = 'Midjourney';

export const SOON_MJ_V9_QUALITIES = ['1K', '2K', '4K'] as const;
export type SoonMjV9Quality = (typeof SOON_MJ_V9_QUALITIES)[number];

export const SOON_MJ_V9_ACTIONS = ['generate', 'blend'] as const;
export type SoonMjV9Action = (typeof SOON_MJ_V9_ACTIONS)[number];

export const SOON_MJ_V9_GENERATE_RATIOS = [
    '1:1',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '16:9',
    '9:16',
    '21:9',
    '9:21',
    '5:4',
    '4:5',
    '2:1',
    '1:2',
] as const;

export const SOON_MJ_V9_RATIOS = ['Auto', ...SOON_MJ_V9_GENERATE_RATIOS] as const;

export const SOON_MJ_V9_BLEND_RATIOS = ['1:1', '3:2', '2:3'] as const;
export type SoonMjV9BlendRatio = (typeof SOON_MJ_V9_BLEND_RATIOS)[number];

export const SOON_MJ_V9_PROMPT_MAX_LENGTH = 2048;
export const SOON_MJ_V9_PLAIN_TEXT_MAX_LENGTH = 1024;
export const SOON_MJ_V9_GENERATE_MAX_IMAGES = 1;
export const SOON_MJ_V9_BLEND_MIN_IMAGES = 2;
export const SOON_MJ_V9_BLEND_MAX_IMAGES = 5;

export const SOON_MJ_V9_QUALITY_DESCRIPTIONS: Record<SoonMjV9Quality, string> = {
    '1K': '1K · standard（4 张 ~1K）',
    '2K': '2K · hd（4 张 ~2K）',
    '4K': '4K · 4k（1 张 ~6K，不支持参考图与 --thinking）',
};

export function isSoonStudioMjBaseUrl(baseUrl: string | undefined | null): boolean {
    return sharedEndpointId(String(baseUrl || '')) === 'soonstudio';
}

export function normalizeSoonMjV9Quality(raw: unknown): SoonMjV9Quality | undefined {
    const value = String(raw ?? '').trim().toLowerCase();
    if (!value) return undefined;
    if (value === '1k' || value === 'standard') return '1K';
    if (value === '2k' || value === 'hd') return '2K';
    if (value === '4k') return '4K';
    return undefined;
}

/** 解析 Soon Midjourney-v9 画质档位；默认 1K，兼容旧节点 mjV9Hd/mjHd → 2K。 */
export function resolveSoonMjV9Quality(
    settings?: Record<string, unknown> | null,
    opts?: { promptHadHd?: boolean },
): SoonMjV9Quality {
    const st = settings || {};
    const explicit = normalizeSoonMjV9Quality(st.mjV9Quality);
    if (explicit) return explicit;
    const fromResolution = normalizeSoonMjV9Quality(st.resolution);
    if (fromResolution) return fromResolution;
    if (st.mjV9Hd === true || (st.mjV9Hd === undefined && st.mjHd === true) || opts?.promptHadHd) {
        return '2K';
    }
    return '1K';
}

export function resolveSoonMjV9Action(settings?: Record<string, unknown> | null): SoonMjV9Action {
    return String(settings?.mjV9Action || '').trim().toLowerCase() === 'blend' ? 'blend' : 'generate';
}

export function soonMjV9SubmitUrl(baseUrl: string): string {
    return `${soonAccountApiOrigin(baseUrl)}/v1/images/generations`;
}

export function soonMjV9PollUrl(taskId: string, submitOrBaseUrl: string): string {
    return `${soonAccountApiOrigin(submitOrBaseUrl)}/v1/images/tasks/${encodeURIComponent(taskId)}`;
}

export function soonMjV9RequestHeaders(apiKey?: string, platformGroup?: unknown): Record<string, string> {
    return soonVideoRequestHeaders(SOON_MJ_V9_API_MODEL, apiKey, platformGroup);
}

/**
 * 清理 Soon Midjourney-v9 禁止的 flag：
 * --v / --version / --niji / --fast / --relax / --turbo / --hd / --sd / --draft / --q / --quality
 * 以及 V9 不支持的 --oref / --ow / --cref / --cw / --sv；将 --style raw 规范为 --raw。
 */
export function sanitizeSoonMjV9PromptText(value: string): string {
    return String(value || '')
        .replace(/(^|\s)--style\s+raw(?=\s|$)/gi, '$1--raw')
        .replace(
            /(?:^|\s)--(?:v|version|niji|q|quality|ow|cw|cref|oref|sv)(?=\s|$)(?:\s+(?!--)\S+)?/gi,
            '',
        )
        .replace(/(?:^|\s)--(?:fast|relax|turbo|hd|sd|draft)(?=\s|$)/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function promptHasSoonMjV9HdFlag(text: string): boolean {
    return /(?:^|\s)--hd(?=\s|$)/i.test(String(text || ''));
}

/** 解析 Soon Midjourney-v9 比例：13 档直发 aspect_ratio；Auto 回退 1:1；其余整数比例以 --ar 传入。 */
export function resolveSoonMjV9AspectRatio(
    ratio: string | undefined | null,
    action: SoonMjV9Action = 'generate',
    promptAlreadyHasAr = false,
): { aspectRatio: string; extraArFlag?: string } {
    const raw = String(ratio || '').trim().replace(/\s+/g, '');
    if (action === 'blend') {
        if ((SOON_MJ_V9_BLEND_RATIOS as readonly string[]).includes(raw)) {
            return { aspectRatio: raw };
        }
        return { aspectRatio: '1:1' };
    }
    if (!raw || raw.toLowerCase() === 'auto') {
        return { aspectRatio: '1:1' };
    }
    if ((SOON_MJ_V9_GENERATE_RATIOS as readonly string[]).includes(raw)) {
        return { aspectRatio: raw };
    }
    if (!promptAlreadyHasAr && /^\d+:\d+$/.test(raw)) {
        return { aspectRatio: '1:1', extraArFlag: `--ar ${raw}` };
    }
    return { aspectRatio: '1:1' };
}

const BOOLEAN_MJ_FLAGS = new Set(['raw', 'thinking', 'hd', 'sd', 'draft', 'fast', 'relax', 'turbo']);
const MULTI_VALUE_MJ_FLAGS = new Set(['no', 'sref']);

/** 估算去掉 URL 与 --flags（含参数值）后的纯文本字符长度（Soon 文档上限 1024）。 */
export function measureSoonMjV9PlainTextLength(fullPrompt: string): number {
    const tokens = String(fullPrompt || '').trim().split(/\s+/).filter(Boolean);
    const plain: string[] = [];
    let consumeMode: 'none' | 'one' | 'tile' | 'multi' = 'none';
    for (const token of tokens) {
        const flagMatch = token.match(/^--([a-zA-Z][\w-]*)$/);
        if (flagMatch) {
            const flag = flagMatch[1].toLowerCase();
            if (BOOLEAN_MJ_FLAGS.has(flag)) consumeMode = 'none';
            else if (flag === 'tile') consumeMode = 'tile';
            else if (MULTI_VALUE_MJ_FLAGS.has(flag)) consumeMode = 'multi';
            else consumeMode = 'one';
            continue;
        }
        if (consumeMode === 'tile') {
            consumeMode = 'none';
            if (/^[xy]$/i.test(token)) continue;
        } else if (consumeMode === 'one') {
            consumeMode = 'none';
            continue;
        } else if (consumeMode === 'multi') {
            continue;
        }
        if (/^https?:\/\/\S+$/i.test(token)) {
            continue;
        }
        plain.push(token);
    }
    return plain.join(' ').trim().length;
}

export function validateSoonMjV9PromptLength(fullPrompt: string): string | null {
    const trimmed = String(fullPrompt || '').trim();
    if (!trimmed) {
        return 'Soon Midjourney V9 提示词不能为空';
    }
    if (trimmed.length > SOON_MJ_V9_PROMPT_MAX_LENGTH) {
        return `Soon Midjourney V9 完整提示词不能超过 ${SOON_MJ_V9_PROMPT_MAX_LENGTH} 个字符（当前 ${trimmed.length}）`;
    }
    const plainLen = measureSoonMjV9PlainTextLength(trimmed);
    if (plainLen > SOON_MJ_V9_PLAIN_TEXT_MAX_LENGTH) {
        return `Soon Midjourney V9 纯文本提示词（不含链接和 --参数）不能超过 ${SOON_MJ_V9_PLAIN_TEXT_MAX_LENGTH} 个字符（当前 ${plainLen}）`;
    }
    return null;
}

export function isSoonMjV9SubmitEndpoint(url: string | undefined | null): boolean {
    const raw = String(url || '').trim();
    return Boolean(raw) && isSoonStudioMjBaseUrl(raw) && /\/v1\/images\/generations(?:\?|$)/i.test(raw);
}

/** 构造 Soon Midjourney-v9 Variation 请求（对 1K/2K 四图结果中的第 1–4 张做变体）。 */
export function buildSoonMjV9VariationRequest(params: {
    baseUrl: string;
    apiKey: string;
    platformGroup?: unknown;
    sourceTaskId: string;
    index: number;
}): {
    endpoint: string;
    headers: Record<string, string>;
    payload: {
        model: typeof SOON_MJ_V9_API_MODEL;
        action: 'variation';
        source_task_id: string;
        index: number;
    };
} {
    const sourceTaskId = String(params.sourceTaskId || '').trim();
    if (!sourceTaskId) {
        throw new Error('Soon Midjourney V9 变体需要提供已完成的 source_task_id');
    }
    const index = Math.trunc(Number(params.index));
    if (!Number.isInteger(index) || index < 1 || index > 4) {
        throw new Error('Soon Midjourney V9 变体 index 必须为 1 到 4 的整数');
    }
    return {
        endpoint: soonMjV9SubmitUrl(params.baseUrl),
        headers: soonMjV9RequestHeaders(params.apiKey, params.platformGroup),
        payload: {
            model: SOON_MJ_V9_API_MODEL,
            action: 'variation',
            source_task_id: sourceTaskId,
            index,
        },
    };
}
