import { describe, expect, it } from 'vitest';
import {
    canInlineOssPublicUrlForUnfetchableChat,
    chatPrefersInlineImagesForBaseUrl,
    isChatUpstreamFetchableOssImageUrl,
} from '../agentAliyunOssMedia';
import { DEEPSEEK_OFFICIAL_BASE_URL } from '../deepseekOfficial';
import { MIMO_OFFICIAL_BASE_URL } from '../mimoOfficial';

describe('isChatUpstreamFetchableOssImageUrl', () => {
    it('accepts Aliyun OSS and official Qiniu CDN hosts', () => {
        expect(
            isChatUpstreamFetchableOssImageUrl(
                'https://my-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/a.png',
            ),
        ).toBe(true);
        expect(
            isChatUpstreamFetchableOssImageUrl(
                'http://demo.qiniucdn.com/canvas-materials/images/a.png',
            ),
        ).toBe(true);
    });

    it('accepts configured Qiniu custom domains so Chat can send the OSS URL', () => {
        expect(
            isChatUpstreamFetchableOssImageUrl(
                'https://qiaodoumayijiang.online/canvas-materials/images/1788480911270-w7cymzmm-pet_3203.png',
            ),
        ).toBe(true);
    });

    it('inlines Chat images and videos for official DeepSeek / MiMo so their servers do not fetch our OSS', () => {
        expect(chatPrefersInlineImagesForBaseUrl(DEEPSEEK_OFFICIAL_BASE_URL)).toBe(true);
        expect(chatPrefersInlineImagesForBaseUrl(MIMO_OFFICIAL_BASE_URL)).toBe(true);
        expect(chatPrefersInlineImagesForBaseUrl('https://ai.comfly.org')).toBe(false);
    });

    it('uses a temporary OSS-to-base64 path in global OSS mode for official DeepSeek', () => {
        const ossUrl =
            'https://qiaodoumayijiang.online/canvas-materials/images/1788480911270-w7cymzmm-pet_3203.png';
        expect(
            canInlineOssPublicUrlForUnfetchableChat(ossUrl, {
                baseUrl: DEEPSEEK_OFFICIAL_BASE_URL,
                useOss: true,
            }),
        ).toBe(true);
        expect(
            canInlineOssPublicUrlForUnfetchableChat(ossUrl, {
                baseUrl: 'https://ai.comfly.org',
                useOss: true,
            }),
        ).toBe(false);
        expect(
            canInlineOssPublicUrlForUnfetchableChat('data:image/png;base64,AAA', {
                baseUrl: DEEPSEEK_OFFICIAL_BASE_URL,
                useOss: true,
            }),
        ).toBe(false);
    });
});
