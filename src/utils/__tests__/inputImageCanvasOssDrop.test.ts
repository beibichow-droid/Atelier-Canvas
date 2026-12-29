import { describe, expect, it } from 'vitest';
import {
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    isOssBareOriginalImageUrl,
    isOssListCoverObjectUrl,
    ossImagesPathFromUrl,
    ossThumbnailsPathFromMisplacedImagesUrl,
    resolveOssDisplayRemotePair,
} from '../globalOssMaterial';
import { buildInputImageCanvasDropFromOss } from '../inputImageCanvasDrop';

const THUMB =
    'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/1786783577626-29hkkxbq-image-list.webp';
const FAKE_ORIGINAL =
    'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/1786783577626-29hkkxbq-image-list.webp';
const ORIGINAL =
    'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/1786783577626-29hkkxbq-image.png';

describe('Agent OSS canvas drop: never invent images/…-list.webp', () => {
    it('detects list-cover objects on both thumbnails/ and misplaced images/', () => {
        expect(isOssListCoverObjectUrl(THUMB)).toBe(true);
        expect(isOssListCoverObjectUrl(FAKE_ORIGINAL)).toBe(true);
        expect(isOssListCoverObjectUrl(ORIGINAL)).toBe(false);
        expect(isOssBareOriginalImageUrl(FAKE_ORIGINAL)).toBe(false);
        expect(isOssBareOriginalImageUrl(ORIGINAL)).toBe(true);
        expect(isOssBareOriginalImageUrl(THUMB)).toBe(false);
    });

    it('rewrites misplaced images/…-list.webp back to thumbnails/', () => {
        expect(ossThumbnailsPathFromMisplacedImagesUrl(FAKE_ORIGINAL)).toBe(THUMB);
        expect(ossThumbnailsPathFromMisplacedImagesUrl(THUMB)).toBe(THUMB);
        expect(ossThumbnailsPathFromMisplacedImagesUrl(ORIGINAL)).toBe(ORIGINAL);
    });

    it('does not path-replace thumbnails/-list.webp into a 404 images/ object', () => {
        expect(ossImagesPathFromUrl(THUMB)).toBe(THUMB);
        expect(ossImagesPathFromUrl(THUMB)).not.toBe(FAKE_ORIGINAL);
    });

    it('pairs a thumbnails URL as display without a fake images/ original', () => {
        const pair = resolveOssDisplayRemotePair(THUMB);
        expect(pair.display).toBe(THUMB);
        expect(pair.remote).toBe('');
        expect(pair.remote).not.toBe(FAKE_ORIGINAL);
    });

    it('pairs a misplaced images/…-list.webp as thumbnails display', () => {
        const pair = resolveOssDisplayRemotePair(FAKE_ORIGINAL);
        expect(pair.display).toBe(THUMB);
        expect(pair.remote).toBe('');
    });

    it('keeps a real images/ original as remote', () => {
        const pair = resolveOssDisplayRemotePair(ORIGINAL);
        expect(pair.remote).toBe(ORIGINAL);
        expect(pair.remote.includes('-list.webp')).toBe(false);
    });

    it('drops onto canvas with thumbnails content and no fake _ossRemoteUrl', () => {
        const drop = buildInputImageCanvasDropFromOss(THUMB, FAKE_ORIGINAL);
        expect(drop.content).toBe(THUMB);
        expect(drop.settings[OSS_THUMBNAIL_URL_SETTING_KEY]).toBe(THUMB);
        expect(drop.settings[OSS_REMOTE_URL_SETTING_KEY]).toBeUndefined();
        expect(String(drop.content)).not.toMatch(/\/images\/.*-list\.webp/i);
    });

    it('drops a real original + thumbnail pair onto canvas', () => {
        const drop = buildInputImageCanvasDropFromOss(THUMB, ORIGINAL);
        expect(drop.content).toBe(THUMB);
        expect(drop.settings[OSS_REMOTE_URL_SETTING_KEY]).toBe(ORIGINAL);
        expect(drop.settings[OSS_THUMBNAIL_URL_SETTING_KEY]).toBe(THUMB);
    });
});
