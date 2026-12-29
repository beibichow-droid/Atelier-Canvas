import { describe, expect, it, vi } from 'vitest';
import { globLocalSkillFiles, localSkillPathExists } from '../localSkillWorkspace';
import {
    findLocalSkillImagePath,
    isSafeLocalSkillChatDisplayUrl,
    localSkillViewAssetId,
    pickLocalSkillOssDisplayUrl,
} from '../localSkillImageDisplay';

vi.mock('../localSkillWorkspace', { spy: true });

describe('localSkillImageDisplay', () => {
    it('keeps a stable cache id for the same workspace path', () => {
        const a = localSkillViewAssetId('E:\\干活\\动漫seedance-pv\\Image_6_1.png');
        const b = localSkillViewAssetId('E:/干活/动漫seedance-pv/Image_6_1.png');
        expect(a).toBe(b);
        expect(a.startsWith('lsview_')).toBe(true);
        expect(localSkillViewAssetId('E:/干活/动漫seedance-pv/Image_6_2.png')).not.toBe(a);
    });

    it('accepts canvas-style cache preview URLs and rejects workspace originals', () => {
        expect(
            isSafeLocalSkillChatDisplayUrl(
                'http://asset.localhost/C%3A/cache/thumbnails/preview_lsview_abc.jpg',
            ),
        ).toBe(true);
        expect(
            isSafeLocalSkillChatDisplayUrl(
                'http://asset.localhost/C:/Users/me/cache/local/lsview_abc.png',
            ),
        ).toBe(true);
        expect(
            isSafeLocalSkillChatDisplayUrl(
                'http://asset.localhost/E%3A%5C%E5%B9%B2%E6%B4%BB%5C%E5%8A%A8%E6%BC%ABseedance-pv%5CImage_6_1.png',
            ),
        ).toBe(false);
        expect(
            isSafeLocalSkillChatDisplayUrl(
                'http://asset.localhost/E:/干活/动漫seedance-pv/image.png?__qdm_retry=2',
            ),
        ).toBe(false);
    });

    it('accepts OSS public thumbnail URLs and matches attachment names', () => {
        const ossThumb =
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/Image_6_1.webp';
        expect(isSafeLocalSkillChatDisplayUrl(ossThumb)).toBe(true);
        expect(
            pickLocalSkillOssDisplayUrl('Image_6_1.png', [
                { name: 'Image_6_1.png', preview: ossThumb },
            ]),
        ).toBe(ossThumb);
        expect(
            pickLocalSkillOssDisplayUrl(
                'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/image.png',
            ),
        ).toBe(
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/image.png',
        );
    });

    it('falls back to an exact filename within the active workspace and rejects ambiguous results', async () => {
        const root = 'D:/work';
        const nested = 'productions/广告/05_关键帧/frame.png';
        vi.mocked(localSkillPathExists).mockImplementation(async path => path.replace(/\\/g, '/') === `${root}/${nested}`);
        vi.mocked(globLocalSkillFiles).mockResolvedValueOnce(['other/myframe.png', nested]);
        expect(await findLocalSkillImagePath(root, 'frame.png')).toBe(`${root}/${nested}`);
        vi.mocked(globLocalSkillFiles).mockResolvedValueOnce([nested, 'other/frame.png']);
        expect(await findLocalSkillImagePath(root, 'frame.png')).toBeNull();
    });
});
