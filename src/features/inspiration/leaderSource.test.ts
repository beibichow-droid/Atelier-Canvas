import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SOURCES, inspirationCanvasOutput } from './inspirationLibrary';
import { chooseLeaderPrompt, leaderCatalogUrl, leaderPlaybackUrl, parseLeaderCatalog, resolveLeaderPrompt, syncLeaderSource } from './leaderSource';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: fetchMock }));

const image = DEFAULT_SOURCES.find(entry => entry.id === 'leader-image')!;
const video = DEFAULT_SOURCES.find(entry => entry.id === 'leader-video')!;
const header = ['uuid', 'public', 'role', 'title', 'author', 'tags', 'model_tags', 'catalog', 'collections', 'timestamp', ['imgs', ['name', 'width', 'height']], 'prompt_origin', 'prompt_cn'];

describe('leader prompt catalog', () => {
    it('keeps public image and video cases, newest first, and points full text at meta.json', () => {
        const items = parseLeaderCatalog(image, [
            header,
            ['abc123', true, 'system', '秋季建筑', 'LeaderAI', ['建筑'], ['Nano Banana'], '01_建筑室内空间设计', false, 20, [['预览图.webp', 100, 100]], '短提示词', ''],
            ['hideme1', false, 'system', '隐藏案例', 'A', [], [], '01_建筑室内空间设计', false, 90, [['预览图.webp', 1, 1]], '不应出现', ''],
            ['bad../x', true, 'system', '坏路径', 'A', [], [], '其他', false, 10, [['../预览图.webp', 1, 1]], 'prompt', ''],
            ['poster01', true, 'system', '英文海报', 'Ada', ['海报'], ['GPT Image'], '06_平面设计视觉传达', false, 40, [['预览图.webp', 10, 10]], 'draw a poster...', '画一张海报'],
            ['adult01', true, 'system', '成人案例', 'A', ['NSFW'], [], '其他', false, 50, [['预览图.webp', 1, 1]], 'explicit porn', ''],
        ]);
        expect(leaderCatalogUrl(image)).toBe('https://cdn.leaderai.top/oss/moban-image/image_prompt/imgs_index.json');
        expect(items.map(item => item.title)).toEqual(['英文海报', '秋季建筑']);
        expect(items[1]).toMatchObject({
            id: 'leader-image:abc123', author: 'LeaderAI', prompt: '短提示词', tags: ['建筑室内空间设计', 'Nano Banana'],
            images: ['https://cdn.leaderai.top/oss/moban-image/image_prompt/imgs_src/a/abc123/%E9%A2%84%E8%A7%88%E5%9B%BE.webp'],
            promptSource: 'https://cdn.leaderai.top/oss/moban-image/image_prompt/imgs_src/a/abc123/meta.json',
            url: 'https://www.leaderai.top/#/preset-prompt-page', video: '',
        });
        expect(items[0].prompt).toBe('画一张海报');
        const clip = parseLeaderCatalog(video, [
            [...header, 'vids', 'vids_thumb'],
            ['clip0001', true, 'system', '追逐', 'Ada', [], ['Seedance 2.0'], '04_动漫游戏视觉与IP改编', false, 5, [['预览图.webp', 1, 1]], 'run...', '厨师在追逐', '预览流视频.mp4', '缩略视频.mp4'],
        ])[0];
        expect(leaderCatalogUrl(video)).toContain('/video_prompt/vids_index.json');
        expect(clip.video).toBe('https://cdn.leaderai.top/oss/moban-image/video_prompt/vids_src/c/clip0001/%E7%BC%A9%E7%95%A5%E8%A7%86%E9%A2%91.mp4');
        expect(leaderPlaybackUrl('https://cdn.leaderai.top/oss/moban-image/video_prompt/vids_src/m/id/%E9%A2%84%E8%A7%88%E6%B5%81%E8%A7%86%E9%A2%91-2.mp4')).toBe('https://cdn.leaderai.top/oss/moban-image/video_prompt/vids_src/m/id/%E7%BC%A9%E7%95%A5%E8%A7%86%E9%A2%91-2.mp4');
        expect(clip.tags).toEqual(['动漫游戏视觉与IP改编', 'Seedance 2.0']);
        expect(clip.url).toContain('type=video');
    });

    it('replaces a truncated index prompt with the full meta.json text before it can reach the canvas', async () => {
        const item = parseLeaderCatalog(image, [header, ['abc123', true, 'system', '秋季建筑', 'LeaderAI', [], ['Nano Banana'], '01_建筑', false, 1, [['预览图.webp', 1, 1]], '请将该图片...', '']])[0];
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ prompt_cn: '', prompt_origin: '请将该图片的季节变为秋季，叶子金黄色' })));
        const resolved = await resolveLeaderPrompt(item, new AbortController().signal);
        expect(resolved.prompt).toBe('请将该图片的季节变为秋季，叶子金黄色');
        expect(resolved.promptSource).toBeUndefined();
        expect(inspirationCanvasOutput(resolved).prompt).toBe(resolved.prompt);
        expect(chooseLeaderPrompt('中文全文', 'English full text')).toBe('中文全文');
        fetchMock.mockResolvedValueOnce(new Response('missing', { status: 404 }));
        expect(await resolveLeaderPrompt(item, new AbortController().signal)).toBe(item);
    });

    it('reads the gzip video catalog through the browser when the desktop proxy cannot decode it', async () => {
        const direct = vi.fn(async () => new Response(JSON.stringify([header, ['clip0001', true, 'system', '追逐', 'Ada', [], ['Seedance 2.0'], '04_动漫', false, 5, [['预览图.webp', 1, 1]], 'run', '追逐']])));
        vi.stubGlobal('fetch', direct);
        fetchMock.mockResolvedValueOnce(new Response('not-json', { status: 200, headers: { 'content-type': 'application/json' } }));
        try {
            const snapshot = await syncLeaderSource(video, new AbortController().signal);
            expect(snapshot.items[0]).toMatchObject({ title: '追逐', prompt: '追逐' });
            expect(String(direct.mock.calls[0][0])).toBe(leaderCatalogUrl(video));
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
