import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SOURCES, parseInspirationSource } from './inspirationLibrary';
import { mergeYouMindCases, parseYouMindCases, parseYouMindVideo, resolveYouMindCaseVideo, resolveYouMindVideo, syncYouMindVideos, youmindVideoId } from './youmindSource';

const network = vi.hoisted(() => vi.fn());
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: network }));
const source = DEFAULT_SOURCES[0];
const row = { id: 11818, title: '腾云驾雾', content: 'original', translatedContent: '$b', author: { name: '作者' },
    sourceLink: 'https://x.com/author/status/123', videos: [{ sourceUrl: 'https://cdn.example.com/cloud.mp4', thumbnail: 'https://cdn.example.com/cloud.jpg' }] };
const prompt = '中文提示词\n保留完整内容和多行，不执行脚本。';
function page(rows: unknown[] = [row]) {
    const stream = `b:T${new TextEncoder().encode(prompt).length.toString(16)},${prompt}c:${JSON.stringify(['$', '$L1', null, { model: 'seedance-2.0', prompts: rows }])}\n`;
    // Real Next pages can split a text or JSON record across several script elements.
    const middle = Math.floor(stream.length / 2);
    return [stream.slice(0, middle), stream.slice(middle)].map(part => `<script>self.__next_f.push([1,${JSON.stringify(part)}])</script>`).join('');
}

describe('public YouMind video integration', () => {
    beforeEach(() => network.mockReset());
    it('reads split UTF-8 prompt records, keeps full text, and rejects missing/unsafe previews', () => {
        const items = parseYouMindCases(source, page([row, { ...row, id: 2, videos: [] }, { ...row, id: 3, nsfw: true },
            { ...row, id: 4, videos: [{ sourceUrl: 'javascript:bad.mp4', thumbnail: 'https://cdn.example.com/x.jpg' }] }]), '品牌 / 产品广告');
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({ prompt, video: row.videos[0].sourceUrl, url: row.sourceLink, tags: ['品牌 / 产品广告'] });
        expect(() => parseYouMindCases(source, '<html>login required</html>', '')).toThrow('保留');
    });
    it('preserves old case identities, prompt bodies and additional previously synced cases when enriching', () => {
        const fresh = parseYouMindCases(source, page(), '广告');
        const old = { ...fresh[0], id: 'youmind-seedance:original', prompt: '用户原来的正文', video: '', videoPage: 'https://youmind.com/zh-CN/seedance-2-0-prompts?id=11818' };
        const result = mergeYouMindCases([old], [...fresh, ...fresh]);
        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({ id: old.id, prompt: old.prompt, video: row.videos[0].sourceUrl });
        expect(mergeYouMindCases([], result)).toEqual(result);
        expect(mergeYouMindCases([{ ...old, videoPage: undefined }], fresh)[0].id).toBe(old.id);
    });
    it('resolves only public YouMind detail URLs and actual video sources', async () => {
        expect(youmindVideoId('https://youmind.com/zh-CN/video-prompts/cloud-11818')).toBe('11818');
        for (const url of ['https://evil.com/video-prompts/11818', 'https://youmind.com.evil.com/video-prompts/11818', 'https://youmind.com/admin?id=11818']) expect(youmindVideoId(url)).toBe('');
        expect(parseYouMindVideo('<script>"src":"https://cdn.example.com/unrelated.mp4"</script>')).toBe('');
        network.mockResolvedValueOnce(new Response('<video poster="https://cdn.example.com/a.jpg"><source src="https://cdn.example.com/cloud.mp4?x=1&amp;y=2" type="video/mp4"></video>'));
        const url = 'https://youmind.com/seedance-2-0-prompts?id=11818';
        const signal = new AbortController().signal;
        expect(await resolveYouMindVideo(url, signal, true)).toBe('https://cdn.example.com/cloud.mp4?x=1&y=2');
        await resolveYouMindVideo(url, signal);
        expect(network).toHaveBeenCalledTimes(1);
        expect(decodeURIComponent(network.mock.calls[0][0])).toContain('/zh-CN/video-prompts/11818');
    });
    it('discards late responses on close and does not cache a failed lookup', async () => {
        const controller = new AbortController();
        network.mockImplementationOnce(async () => { controller.abort(); return new Response('<video src="https://cdn.example.com/a.mp4"></video>'); });
        await expect(resolveYouMindVideo('https://youmind.com/video-prompts/70001', controller.signal)).rejects.toThrow();
        network.mockResolvedValueOnce(new Response('', { status: 503 }));
        await expect(resolveYouMindVideo('https://youmind.com/video-prompts/70001', new AbortController().signal)).rejects.toThrow('503');
        expect(network).toHaveBeenCalledTimes(2);
    });
    it('repairs older snapshots without videoPage using one metadata read and reuses the resolved address', async () => {
        const markdown = '## 所有提示词\n### 旧缓存案例\n#### 提示词\n```\n保持正文\n```\n[观看视频](https://youmind.com/seedance-2-0-prompts?id=70002)';
        const item = { ...parseInspirationSource(source, markdown)[0], videoPage: undefined };
        network.mockResolvedValueOnce(new Response(markdown)).mockResolvedValueOnce(new Response('<video src="https://cdn.example.com/legacy.mp4"></video>'));
        const signal = new AbortController().signal;
        expect(await resolveYouMindCaseVideo(item, source, signal)).toBe('https://cdn.example.com/legacy.mp4');
        await resolveYouMindCaseVideo(item, source, signal);
        expect(network).toHaveBeenCalledTimes(2);
    });
    it('syncs public category metadata with two requests maximum, no media downloads or authenticated pagination', async () => {
        let running = 0, peak = 0;
        network.mockImplementation(async () => {
            running++; peak = Math.max(peak, running);
            await new Promise(resolve => setTimeout(resolve, 1)); running--;
            return new Response(page());
        });
        const result = await syncYouMindVideos(source, [], [], new AbortController().signal);
        expect(result).toHaveLength(1); expect(peak).toBe(2); expect(network).toHaveBeenCalledTimes(10);
        expect(result[0].tags).toContain('品牌 / 产品广告');
        expect(network.mock.calls.every(([url, options]) => decodeURIComponent(url).includes('/seedance-2-0-prompts/explore') && options.credentials === 'omit')).toBe(true);
        network.mockRejectedValueOnce(new Error('offline'));
        await expect(syncYouMindVideos(source, result, result, new AbortController().signal)).rejects.toThrow('offline');
        expect(result).toHaveLength(1);
    });
});
