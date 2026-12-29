import { expect, it } from 'vitest';
import { isGenNodeFullResolutionThumbUrl } from '../canvasNodeThumbUrl';
import type { CanvasNode } from '../../types';
const node = (url: string): CanvasNode => ({ id: 'n', type: 'gen-image', content: url, x: 0, y: 0, width: 300, height: 300,
    settings: { _ossUrlOnlyMode: true, _ossThumbnailUrl: url } });
it.each([
    'https://bucket/thumbnails/a.webp',
    'https://bucket/images/a.png?x-oss-process=image/resize,w_512',
    'https://bucket/images/a.png?imageView2/2/w/512',
])('allows known thumbnail stored in content: %s', url => {
    expect(isGenNodeFullResolutionThumbUrl(node(url), url)).toBe(false);
});
it.each(['https://bucket/images/a.png', 'https://provider/result.png', 'data:image/png;base64,AAAA'])('still rejects full-size content: %s', url => {
    expect(isGenNodeFullResolutionThumbUrl(node(url), url)).toBe(true);
});

