import { describe, expect, it } from 'vitest';
import {
    extractMjSplitImageUrls,
    extractResultUrls,
    isMjCompositeGridUrl,
    parseMjImageUrlList,
    resolveMjResultImageUrls,
} from '../helpers';

const SPLIT_URLS = [
    'https://imagine-cdn.youchuan.cn/26475317-e0b9-448b-bfd5-798127147eed_0_0.png',
    'https://imagine-cdn.youchuan.cn/26475317-e0b9-448b-bfd5-798127147eed_0_1.png',
    'https://imagine-cdn.youchuan.cn/26475317-e0b9-448b-bfd5-798127147eed_0_2.png',
    'https://imagine-cdn.youchuan.cn/26475317-e0b9-448b-bfd5-798127147eed_0_3.png',
];

const COMPOSITE_URL = 'https://ai.comfly.org/mj/image/1789462105427040';

const userPayload = {
    code: 1,
    status: 'SUCCESS',
    progress: '100%',
    image_url: COMPOSITE_URL,
    imageUrl: COMPOSITE_URL,
    image_urls: JSON.stringify(SPLIT_URLS.map((url) => ({ url }))),
};

describe('MJ image_urls 分图提取', () => {
    it('识别 Comfly 四宫格整图', () => {
        expect(isMjCompositeGridUrl(COMPOSITE_URL)).toBe(true);
        expect(isMjCompositeGridUrl(SPLIT_URLS[0])).toBe(false);
    });

    it('解析 JSON 字符串 image_urls', () => {
        expect(parseMjImageUrlList(userPayload.image_urls)).toEqual(SPLIT_URLS);
        expect(parseMjImageUrlList(SPLIT_URLS.map((url) => ({ url })))).toEqual(SPLIT_URLS);
    });

    it('优先取四张独立分图，丢掉四宫格整图', () => {
        expect(extractMjSplitImageUrls(userPayload)).toEqual(SPLIT_URLS);
        expect(resolveMjResultImageUrls(userPayload)).toEqual(SPLIT_URLS);
        expect(extractResultUrls(userPayload, false, true, { quiet: true })).toEqual(SPLIT_URLS);
    });

    it('没有 image_urls 时才回退整图', () => {
        expect(
            extractResultUrls(
                { status: 'SUCCESS', imageUrl: COMPOSITE_URL },
                false,
                true,
                { quiet: true },
            ),
        ).toEqual([COMPOSITE_URL]);
    });

    it('支持 camelCase imageUrls 数组', () => {
        expect(
            extractResultUrls(
                { status: 'SUCCESS', imageUrl: COMPOSITE_URL, imageUrls: SPLIT_URLS },
                false,
                true,
                { quiet: true },
            ),
        ).toEqual(SPLIT_URLS);
    });
});
