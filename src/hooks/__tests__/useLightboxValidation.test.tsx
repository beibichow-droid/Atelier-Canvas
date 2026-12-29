import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { useLightboxValidation } from '../useLightboxValidation';

function runValidation(item: Partial<LightboxItem> | null, open = true): LightboxItem | null {
    let result: LightboxItem | null = null;
    function Harness() {
        result = useLightboxValidation(item, open);
        return null;
    }
    renderToStaticMarkup(<Harness />);
    return result;
}

describe('useLightboxValidation', () => {
    const base = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/';
    const thumb = `${base}thumbnails/1798357870344-x6pthfey-598880-3-e4t0hhxno_0-list.jpg`;
    const original = `${base}images/1798357870344-x6pthfey-598880-3-e4t0hhxno_0.png`;

    it('enters pending-oss://resolving instead of promoting a thumbnails/ cover when OSS original is not yet ready', () => {
        const validated = runValidation({
            id: '598880-3-e4t0hhxno',
            type: 'image',
            url: '',
            thumbnailUrl: thumb,
            _ossThumbnailUrl: thumb,
            _globalOssUrlOnly: true,
            ossUploaded: false,
        });

        expect(validated).toMatchObject({
            id: '598880-3-e4t0hhxno',
            url: 'pending-oss://resolving',
            thumbnailUrl: thumb,
            _ossThumbnailUrl: thumb,
            _globalOssUrlOnly: true,
            _ossLightboxPending: true,
        });
    });

    it('accepts an images/ bare original fallback when url is empty', () => {
        const validated = runValidation({
            id: '598880-3-e4t0hhxno',
            type: 'image',
            url: '',
            thumbnailUrl: thumb,
            _ossRemoteUrl: original,
            _globalOssUrlOnly: true,
            ossUploaded: true,
        });

        expect(validated).toMatchObject({
            url: original,
            originalUrl: original,
        });
        expect(validated?._ossLightboxPending).toBeUndefined();
    });
});
