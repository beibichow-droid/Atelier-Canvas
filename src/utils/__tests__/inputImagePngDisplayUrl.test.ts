import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    getInputImageDisplayUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
} from '../globalOssMaterial';

function createInputImage(overrides: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'n1',
        type: 'input-image',
        x: 0,
        y: 0,
        width: 220,
        height: 220,
        ...overrides,
    } as CanvasNode;
}

describe('getInputImageDisplayUrl png alpha', () => {
    it('does not recurse when a png original and webp thumbnail both exist', () => {
        const node = createInputImage({
            content:
                'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp',
            settings: {
                [OSS_REMOTE_URL_SETTING_KEY]:
                    'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png',
                [OSS_THUMBNAIL_URL_SETTING_KEY]:
                    'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp',
            },
        });
        expect(() => getInputImageDisplayUrl(node)).not.toThrow();
        expect(getInputImageDisplayUrl(node).length).toBeGreaterThan(0);
    });
});
