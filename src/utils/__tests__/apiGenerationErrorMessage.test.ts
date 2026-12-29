import { describe, expect, it } from 'vitest';
import {
    buildEmptyModelOutputMessage,
    buildLocalChatRequestFailureMessage,
    formatGenerationFailureAlert,
    generationHtmlErrorMessage,
    isRemoteImageExtractError,
    isUpstreamKeyUnavailable,
    localizeGenerationVendorErrorMessage,
    sanitizeGenerationApiErrorMessage,
} from '../apiGenerationErrorMessage';

describe('generation connection resets', () => {
    it('explains Windows 10054 during connect without exposing the request URL', () => {
        const raw = '桌面端代理请求失败: Request failed: error sending request for url (https://ai.comfly.org/v1/images/generations?async=true): client error (Connect): 远程主机强迫关闭了一个现有的连接。 (os error 10054)';
        for (const error of [raw, `API 请求失败：502 - ${raw}`]) {
            const message = sanitizeGenerationApiErrorMessage(error);
            expect(message).toContain('10054');
            expect(message).toContain('稍后重试');
            expect(message).not.toMatch(/https|key|令牌|分组/i);
        }
    });

    it('does not suggest immediate resubmission when the response was interrupted', () => {
        const message = sanitizeGenerationApiErrorMessage('Read body failed: 远程主机强迫关闭了一个现有的连接。 (os error 10054)');
        expect(message).toContain('任务记录');
        expect(sanitizeGenerationApiErrorMessage('任务 10054 已取消')).toBe('任务 10054 已取消');
    });
});

describe('generation gateway pages', () => {
    it('replaces a raw or wrapped Comfly page without showing markup or suggesting a Key change', () => {
        const page = '<!doctype html>\n<html lang="en"><head><title>comfly</title></head>';
        for (const raw of [page, `API 请求失败：404 - ${page}`, JSON.stringify({ error: { message: page } })]) {
            const message = sanitizeGenerationApiErrorMessage(raw);
            expect(message).toContain('Comfly');
            expect(message).toContain('网页');
            expect(message).not.toMatch(/<|key|令牌|分组/i);
        }
    });

    it('recognizes truncated pages without losing plain text errors', () => {
        expect(generationHtmlErrorMessage('<!doctype html>', 200)).toContain('网页（HTTP 200）');
        expect(generationHtmlErrorMessage('<html lang="en"><head>', 502)).toContain('网页（HTTP 502）');
        expect(formatGenerationFailureAlert('HTTP 502: <HTML lang="en"><head>')).toContain('网页');
        expect(sanitizeGenerationApiErrorMessage('参考图数量必须 < 15')).toBe('参考图数量必须 < 15');
    });
});

describe('upstream key errors', () => {
    it('explains a nested Fal 503 without exposing raw JSON or blaming image content', () => {
        const raw = `改图请求失败: 503 ${JSON.stringify({ code: 'fail_submit_task', message: JSON.stringify({ error: { message: 'No fal API key is available in the pool.', code: 'no_upstream_key' } }), data: null })}`;
        expect(isUpstreamKeyUnavailable(raw)).toBe(true);
        const message = sanitizeGenerationApiErrorMessage(raw);
        expect(message).toContain('服务商上游没有可用 Key');
        expect(message).toContain('切换模型或通道');
        expect(message).not.toContain('{');
        expect(isUpstreamKeyUnavailable('No fal API key is available in the pool.')).toBe(true);
        expect(isUpstreamKeyUnavailable('改图请求失败: 503 temporarily overloaded')).toBe(false);
        expect(isUpstreamKeyUnavailable('401 Invalid API key')).toBe(false);
    });
});

describe('local chat errors', () => {
    it('shows the missing projector fix through the final alert without cloud Key advice', () => {
        const body = JSON.stringify({ error: { code: 500, message: 'image input is not supported - hint: you may need to provide the mmproj' } });
        const alert = formatGenerationFailureAlert(buildLocalChatRequestFailureMessage(500, body));
        expect(alert).toContain('mmproj');
        expect(alert).toContain('重新启动对话服务');
        expect(alert).not.toMatch(/key|令牌|分组/i);
        expect(alert).not.toContain('"error"');
    });

    it('retains local server reasons for JSON, plain text and empty errors', () => {
        expect(buildLocalChatRequestFailureMessage(400, '{"error":{"message":"context size exceeded"}}')).toContain('context size exceeded');
        expect(buildLocalChatRequestFailureMessage(500, 'out of memory')).toContain('out of memory');
        expect(buildLocalChatRequestFailureMessage(503, '')).toContain('运行日志');
        expect(sanitizeGenerationApiErrorMessage('API 请求失败：500')).toContain('key');
    });

    it('explains GPU failures while retaining the original cause', () => {
        expect(buildLocalChatRequestFailureMessage(500, '{"error":{"message":"CUDA error: out of memory"}}')).toContain('显存不足');
        const error = formatGenerationFailureAlert(buildLocalChatRequestFailureMessage(500, 'CUDA error: no kernel image is available'));
        expect(error).toContain('驱动');
        expect(error).toContain('no kernel image');
        expect(error).not.toMatch(/key|令牌|分组/i);
    });
});

describe('isRemoteImageExtractError', () => {
    it('matches the Comfly / OSS gateway extract message', () => {
        expect(isRemoteImageExtractError('无法从远程提取图片')).toBe(true);
        expect(isRemoteImageExtractError('无法从远程提取图片 URL')).toBe(true);
        expect(isRemoteImageExtractError('Failed to fetch image from url')).toBe(true);
    });

    it('does not match unrelated generation errors', () => {
        expect(isRemoteImageExtractError('生成失败')).toBe(false);
        expect(isRemoteImageExtractError('API 请求失败：400')).toBe(false);
        expect(isRemoteImageExtractError('')).toBe(false);
    });
});

describe('localizeGenerationVendorErrorMessage', () => {
    it('maps Fal content-checker failures to Chinese', () => {
        expect(
            localizeGenerationVendorErrorMessage(
                'The content could not be processed because it contained material flagged by a content checker.',
            ),
        ).toBe('内容未通过安全审核，请修改提示词或参考图后重试');
        expect(
            sanitizeGenerationApiErrorMessage(
                'Thecontentcouldnotbeprocessedbecauseitcontainedmaterialflaggedbyacontentchecker.',
            ),
        ).toBe('内容未通过安全审核，请修改提示词或参考图后重试');
    });
});

describe('buildEmptyModelOutputMessage', () => {
    it('explains empty stream and maps the old throw text', () => {
        expect(buildEmptyModelOutputMessage()).toContain('content 是空的');
        expect(buildEmptyModelOutputMessage({ hadReasoning: true })).toContain('思考过程');
        expect(buildEmptyModelOutputMessage({ hadReasoningDelta: true })).toContain('思考过程');
        expect(sanitizeGenerationApiErrorMessage('AI 未返回有效内容')).toContain('content 是空的');
    });
});
