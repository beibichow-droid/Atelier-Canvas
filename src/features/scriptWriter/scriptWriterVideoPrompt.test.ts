import { describe, expect, it } from 'vitest';
import type { Episode, ExtractionResult } from '../../hooks/useScriptWriter';
import { collectScriptOutputs, videoClipOutputs } from './scriptWriterTransfer';
import { buildScriptCanvasNodes } from '../../app/studioShell/scriptWriterCanvasSend';
import { buildRhythmRequest, buildVideoPromptRequest, clampVideoDuration, packSceneBeats, parseSceneBeats, planVideoClips, storyboardPictures, takeVideoPrompt, type SceneBeat } from './scriptWriterVideoPrompt';

const extraction: ExtractionResult = {
    characters: [{ id: 'hero', name: '小满', role: '主角', description: '短发，浅色衬衣', visualPrompt: '小满肖像' }],
    scenes: [{ id: 'tower', name: '灯塔', description: '风化石阶', visualPrompt: '灯塔空镜' }],
    props: [],
};

function episode(count: number): Episode {
    return {
        id: 'ep', index: 1, title: '来信', content: '小满：我会回来。',
        expandedScript: 'SCENE 1\n小满推开门。',
        emotionKeywords: ['期待'],
        scenes: Array.from({ length: count }, (_, index) => ({
            sceneNumber: index + 1,
            location: index === 0 ? '灯塔' : `海岸${index + 1}`,
            content: `S${index + 1} 小满望向海面。`,
        })),
    };
}

describe('video prompt planning', () => {
    it('keeps each Seedance 2.0 clip inside one scene and the chosen duration', () => {
        const plan = planVideoClips(episode(3), 'sd2.0', 12);
        expect(plan.map(clip => clip.sceneNumbers)).toEqual([[1], [2], [3]]);
        expect(plan.every(clip => clip.durationSeconds === 12 && clip.heading.includes('总时长 12s'))).toBe(true);
        expect(plan[0].heading).toBe('Clip 1 场1 总时长 12s');
        expect(clampVideoDuration('sd2.0', 40)).toBe(15);
        expect(clampVideoDuration('sd2.0', 1)).toBe(4);
    });

    it('packs consecutive scenes for Seedance 2.5 without passing 30 seconds', () => {
        const plan = planVideoClips(episode(5), 'sd2.5', 30);
        expect(plan).toHaveLength(1);
        expect(plan[0].sceneNumbers).toEqual([1, 2, 3, 4, 5]);
        expect(plan[0].shotDurations.reduce((sum, item) => sum + item, 0)).toBe(30);
        expect(plan[0].heading).toBe('Clip 1 场1-5 总时长 30s');
        const paired = planVideoClips(episode(2), 'sd2.5', 16);
        expect(paired[0].heading).toBe('Clip 1 场1+2 总时长 16s');
        expect(paired[0].shotDurations).toEqual([8, 8]);
    });

    it('uses a first frame for one H3 picture and references when several share 15 seconds', () => {
        expect(planVideoClips(episode(1), 'h3', 10)[0].format).toBe('first-frame');
        const plan = planVideoClips(episode(4), 'h3', 15);
        expect(plan.map(clip => [clip.format, clip.sceneNumbers.length, clip.durationSeconds])).toEqual([
            ['reference', 3, 15],
            ['first-frame', 1, 15],
        ]);
        expect(plan[1].frames[0].h3Tag).toBe('<Picture 1>');
        expect(clampVideoDuration('h3', 40)).toBe(30);
        expect(planVideoClips(episode(1), 'h3', 30)[0].durationSeconds).toBe(30);
        expect(plan[1].frames[0].imageTag).toBe('@图片1');
    });

    it('puts the screenplay, storyboard copy and chosen ratio into the model request', () => {
        const sd = buildVideoPromptRequest({ model: 'sd2.5', durationSeconds: 15, ratio: '9:16', outline: '全剧大纲', episode: episode(2), extraction, style: '胶片' });
        expect(sd.system).toContain('不得超过 30 秒');
        expect(sd.system).toContain('纯音乐、无人声');
        expect(sd.user).toContain('小满：我会回来。');
        expect(sd.user).toContain('S1 小满望向海面。');
        expect(sd.user).toContain('画幅：9:16');
        expect(sd.user).toContain('@图片1');
        expect(sd.user).toContain('锁定：灯塔、小满');
        const h3 = buildVideoPromptRequest({ model: 'h3', durationSeconds: 10, ratio: '16:9', outline: '', episode: episode(1), extraction });
        expect(h3.system).toContain('integrated_multimodal_description');
        expect(h3.system).toContain('non_diegetic_music');
        expect(h3.user).toContain('写法：首帧');
        const sd20 = buildVideoPromptRequest({ model: 'sd2.0', durationSeconds: 8, ratio: '16:9', outline: '', episode: episode(2) });
        expect(sd20.system).toContain('一条只许一场');
        expect(sd20.plan).toHaveLength(2);
    });

    it('accepts only a review, one prompt per clip, and a music prompt', () => {
        const plan = planVideoClips(episode(1), 'h3', 10);
        const text = `## 审阅\n灯塔和小满由分镜图锁定。\n\n## 视频提示词\n### ${plan[0].heading}\n首帧从石阶开始，小满望向海面，镜头抬到灯塔。\n\n## 背景音乐\n一段10秒的纯音乐、无人声，钢琴从远处进来，海风般的垫乐收住。`;
        const taken = takeVideoPrompt(text, plan);
        expect(taken.review).toContain('灯塔');
        expect(taken.clips[0].title).toBe(plan[0].heading);
        expect(taken.clips[0].prompt).not.toContain('Clip 1');
        expect(taken.clips[0].prompt).toContain('石阶');
        expect(taken.musicPrompt).toContain('纯音乐');
        const seedance = planVideoClips(episode(1), 'sd2.0', 8);
        const seedanceText = text.replace(plan[0].heading, seedance[0].heading);
        expect(takeVideoPrompt(seedanceText, seedance).clips[0].prompt.startsWith(seedance[0].heading)).toBe(true);
        const doubled = `## 审阅\n灯塔和小满由分镜图锁定。\n\n## 视频提示词\n### ${seedance[0].heading}\n${seedance[0].heading}\n${seedance[0].heading}\n首帧从石阶开始，小满望向海面，镜头抬到灯塔。\n\n## 背景音乐\n一段10秒的纯音乐、无人声，钢琴从远处进来，海风般的垫乐收住。`;
        expect(takeVideoPrompt(doubled, seedance).clips[0].prompt.split('\n').filter(line => line.includes('总时长'))).toHaveLength(1);
        expect(() => takeVideoPrompt('## 审阅\n有\n## 视频提示词\n### 太短\n## 背景音乐\n有配乐内容在这里。', plan)).toThrow('过短');
        expect(() => takeVideoPrompt(text.replace('## 背景音乐', '## 配乐'), plan)).toThrow('缺少');
    });

    it('keeps the video prompt and score with the episode when sending', () => {
        const ready = episode(1);
        ready.videoPrompt = { model: 'h3', durationSeconds: 10, ratio: '16:9', review: '核对过灯塔', clips: [{ title: 'Clip 1 场1 总时长 10s', prompt: '首帧从石阶抬到灯塔。', durationSeconds: 10, sceneNumbers: [1] }], musicPrompt: '纯音乐、无人声', createdAt: 1 };
        const outputs = collectScriptOutputs({ id: 'p', name: '海边', outline: '大纲', episodeCount: 1, createdAt: 1, updatedAt: 1, episodes: [ready] });
        expect(outputs.find(item => item.category === '视频')?.prompt).toContain('石阶');
        expect(outputs.find(item => item.category === '视频')?.refs).toEqual(['board:ep:1']);
        expect(outputs.find(item => item.category === '音乐')?.prompt).toBe('纯音乐、无人声');
        const readyBoard = buildScriptCanvasNodes([{ id: 'board:ep:1', title: 'S1', category: '分镜图', text: '画面', prompt: '画面' }], [], () => 'board-node');
        readyBoard.nodes[0].settings = { ...readyBoard.nodes[0].settings, generatedImages: [{ id: 'img', thumbUrl: 'http://thumb', fullUrl: 'http://full', createdAt: 1 }] };
        const emptyBoard = buildScriptCanvasNodes([{ id: 'board:ep:2', title: 'S2', category: '分镜图', text: '未出图', prompt: '未出图' }], [], () => 'empty-board');
        const clips = videoClipOutputs(ready, { ...ready.videoPrompt!, clips: [...ready.videoPrompt!.clips, { title: 'Clip 2 场2 总时长 10s', prompt: '第二镜从门口推进。', durationSeconds: 10, sceneNumbers: [2] }] });
        let seq = 0;
        const linked = buildScriptCanvasNodes(clips, [...readyBoard.nodes, ...emptyBoard.nodes], () => `video-${++seq}`);
        expect(linked.nodes.map(node => node.type)).toEqual(['gen-video', 'gen-video']);
        expect(linked.connections).toEqual([{ id: 'video-3', from: 'board-node', to: 'video-1' }]);
        expect(linked.nodes[1].settings?.duration).toBe('10s');
        const again = buildScriptCanvasNodes(clips.slice(0, 1), [...readyBoard.nodes, linked.nodes[0]], () => 'unused');
        expect(again.nodes[0].id).toBe('video-1');
    });

    it('lets the model join neighboring scenes and keeps a short beat from being rushed', () => {
        const beats: SceneBeat[] = [
            { sceneNumber: 1, speechSeconds: 8, actionSeconds: 4, seconds: 8, linkNext: true, note: '对白没说完' },
            { sceneNumber: 2, speechSeconds: 0, actionSeconds: 5, seconds: 5, linkNext: false, note: '出门' },
            { sceneNumber: 3, speechSeconds: 0, actionSeconds: 3, seconds: 3, linkNext: false, note: '特写' },
        ];
        const packed = packSceneBeats(episode(3), 'sd2.5', 15, beats);
        expect(packed.map(clip => [clip.sceneNumbers, clip.durationSeconds])).toEqual([[[1, 2], 13], [[3], 4]]);
        expect(packSceneBeats(episode(3), 'sd2.0', 15, beats).map(clip => clip.durationSeconds)).toEqual([8, 5, 4]);
        const text = '## 节奏\nS1 说话8 动作4 建议8 接 对白没说完\nS2 说话0 动作5 建议5 切 出门\n';
        expect(parseSceneBeats(text, [1, 2], 15)?.map(beat => beat.linkNext)).toEqual([true, false]);
        expect(parseSceneBeats(text, [1, 2, 3], 15)).toBeNull();
        const request = buildVideoPromptRequest({ model: 'sd2.5', durationSeconds: 15, ratio: '16:9', outline: '', episode: episode(3), beats });
        expect(request.user).toContain('不要把每条改回上限');
        expect(request.plan[0].shotDurations).toEqual([8, 5]);
        expect(buildRhythmRequest({ model: 'sd2.5', ceilingSeconds: 15, episode: episode(1), seen: [1] }).user).toContain('已附上成图');
        expect(storyboardPictures([{ type: 'gen-image', settings: { scriptRef: 'board:ep:1', generatedImages: [{ fullUrl: 'http://full', thumbUrl: 'http://thumb' }] } }], 'ep')).toEqual([{ sceneNumber: 1, url: 'http://full', thumbUrl: 'http://thumb', assetId: undefined }]);
        expect(storyboardPictures([{ type: 'gen-image', nodeName: 'S1 村口', content: 'https://img/board.jpg', settings: { scriptRef: 'board:ep:1' } }], 'ep')[0].url).toBe('https://img/board.jpg');
    });
});
