import { describe, expect, it } from 'vitest';
import { matchSceneMedia, publicImagePayload, type SceneMedia } from '../workspaceCanvasScene';

const items: SceneMedia[] = [
    { name: '奶龙', group: '道具/奶龙', path: '道具/奶龙/a.png', url: 'https://cdn.example/nailong.png' },
    { name: '胆子肥嘟嘟小袋鼠', group: '道具/胆子肥嘟嘟小袋鼠', path: '道具/袋鼠/a.png', url: 'https://cdn.example/kangaroo.png' },
    { name: '电子木鱼', group: '道具/电子木鱼', path: '道具/木鱼/a.png', url: 'https://cdn.example/muyu.png' },
    { name: '刚建岛办公室', group: '场景/刚建岛办公室', path: '场景/办公室/a.png', url: 'https://cdn.example/office.png' },
];

describe('matchSceneMedia', () => {
    it('keeps every asset named in the shot, including a partial prop name', () => {
        const shot = '刚建岛办公室里，奶龙把高温补贴递给肥嘟嘟。';
        expect(matchSceneMedia(items, shot).map(item => item.name)).toEqual(['奶龙', '胆子肥嘟嘟小袋鼠', '刚建岛办公室']);
    });

    it('does not pull in props the shot never mentions', () => {
        expect(matchSceneMedia(items, '只有奶龙出镜')).toEqual([items[0]]);
    });

    it('shows the thumbnail on the card and keeps the original for generation', () => {
        const payload = publicImagePayload({ type: 'input-image' }, 'https://cdn.example/images/a.png', '奶龙', 'https://cdn.example/thumbnails/a.webp');
        expect(payload.content).toBe('https://cdn.example/thumbnails/a.webp');
        expect(payload.settings).toMatchObject({ _ossRemoteUrl: 'https://cdn.example/images/a.png', _ossThumbnailUrl: 'https://cdn.example/thumbnails/a.webp', _ossUploading: false });
    });
});
