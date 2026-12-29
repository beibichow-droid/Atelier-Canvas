import { describe, expect, it, vi } from 'vitest';
import { requestStudioModelText } from '../../../app/studioShell/studioBotCompletion';
import { buildOpenRouterVideoPayload, OPENROUTER_SEEDANCE_25_MODEL_ID } from '../../../config/openRouterVideoModels';
import { readLocalSkillText } from '../../../utils/localSkillWorkspace';
import { planBoardSend } from '../workspaceBoardSend';
import { buildWorkspaceCanvasSend, prepareWorkspaceCanvasImage } from '../workspaceCanvasSend';
import { toDiskFile } from '../workspaceDiskFiles';
import { groupWorkspaceVideoShots, parseWorkspaceVideoPrompt } from '../workspaceVideoPrompt';
import { analyzeWorkspaceVideoPrompts, matchWorkspaceVideoReferences, workspaceVideoChatDocuments } from '../workspaceVideoPromptMatching';

vi.mock('../../../app/studioShell/studioBotCompletion', () => ({ requestStudioModelText: vi.fn() }));
vi.mock('../../../utils/localSkillWorkspace', { spy: true });
vi.mock('../workspaceHarnessStore', () => ({
    resolveWorkspaceModelId: (modelId: string) => modelId,
    workspaceChatModels: () => [{ id: 'workspace-chat', type: 'Chat' }],
}));

const settings = { modelId: 'workspace-chat', platformGroup: 'workspace-key', effort: 'low' } as const;

const markdown = [
    '# 《这岛有幻兽》Seedance 2.5 视频 Prompt · 两段直出',
    '| Clip 1 场1+2 | Seedance 2.5 · OpenRouter（' + OPENROUTER_SEEDANCE_25_MODEL_ID + '） | 全能参考 | 16:9 | 720p | 28s | false |',
    '| Clip 2 场3+4 | 同上 | 全能参考 | 16:9 | 720p | 28s | false |',
    '- Clip 2 ← 玻璃总部车间空景、岛主·马岛主、哥布林·老骨、幻兽·芽芽、满级孵化器',
    '## Clip 1 ｜ 刚建岛时 → 一年后（28s）',
    '**普通素材引用清单**：@图片1 = 草棚办公室（场景/草棚办公室·刚建岛时，空景图）；@图片2 = 岛主·马岛主（v2 参考图近似版）；@图片3 = 哥布林·老骨；@图片4 = 高温补贴红包；@图片5 = 铁皮集装箱办公室（场景/铁皮集装箱办公室·一年后，空景图）；@图片6 = 幻兽·芽芽',
    '~~~Plain Text',
    'Clip 1 场1+2 总时长 28s',
    '【场面调度】@图片1 中 @图片2 与 @图片3 面对 @图片4；切至 @图片5，@图片6 位于后方。',
    '~~~',
    '## Clip 2 ｜ 三年后 → 反转（28s）',
    '~~~Plain Text',
    'Clip 2 场3+4 总时长 28s',
    '【场面调度】@图片1 中，@图片2 与 @图片3 同框，@图片4 围在 @图片5 旁。',
    '~~~',
    '## 落盘自检',
].join('\n');

const imagePaths = [
    '场景/草棚办公室·刚建岛时/空景图.png', '角色/岛主/岛主v2.png', '角色/哥布林·老骨/正面.png',
    '道具/高温补贴红包/正面.png', '场景/铁皮集装箱办公室·一年后/空景图.png', '角色/幻兽·芽芽/正面.png',
    '场景/玻璃总部车间·三年后/空景图.png', '道具/满级孵化器/正面.png',
];
const images = imagePaths.map((path, index) => ({
    ...toDiskFile(path)!,
    mediaUrl: 'https://cdn.example/canvas-materials/images/' + index + '.png',
}));

describe('workspace Markdown video import', () => {
    it('creates two idle drafts with the document parameters and keeps all 11 reference positions', async () => {
        const parsed = parseWorkspaceVideoPrompt(markdown);
        expect(parsed.map(clip => clip.references.length)).toEqual([6, 5]);
        expect(parsed[0].prompt).not.toContain('普通素材引用清单');
        const variant = { ...toDiskFile('角色/岛主/himg-v1.png')!, generation: { prompt: '岛主 v1，旧版衣着', referencePaths: [] } };
        vi.mocked(requestStudioModelText).mockResolvedValueOnce('{"clips":[{"number":2,"images":[7,2,3,6,8]},{"number":1,"images":[1,2,3,4,5,6]}]}');
        const signal = new AbortController().signal;
        const clips = await matchWorkspaceVideoReferences(parsed, [...images, variant], settings, signal);
        expect(requestStudioModelText).toHaveBeenCalledWith(expect.objectContaining({ id: settings.modelId }), expect.any(String),
            expect.stringContaining('岛主 v1，旧版衣着'), { effort: 'low', platformGroup: 'workspace-key', structured: true, signal });
        expect(clips.map(clip => clip.imagePaths)).toEqual([imagePaths.slice(0, 6), [6, 1, 2, 5, 7].map(i => imagePaths[i])]);
        const plan = planBoardSend(images, new Map(), { clips: clips.map(clip => ({ ...clip, documentPath: 'prompts/05_视频Prompt_Seedance2.5.md' })) });
        const drops = new Map(await Promise.all(plan.items.map(async item => [item.relPath, await prepareWorkspaceCanvasImage('D:/创作台', item)] as const)));
        let counter = 0;
        const id = () => 'id-' + ++counter;
        const sent = buildWorkspaceCanvasSend('D:/创作台', plan, drops, { nodes: [], connections: [] }, id);
        expect(sent).toMatchObject({ created: 10, linked: 11, videosCreated: 2 });
        const drafts = sent.nodes.filter(node => node.type === 'gen-video');
        drafts.forEach((node, index) => {
            const urls = clips[index].imagePaths.map(path => images[imagePaths.indexOf(path)].mediaUrl);
            expect(node.prompt).toBe(parsed[index].prompt);
            expect(node.settings).toMatchObject({
                model: OPENROUTER_SEEDANCE_25_MODEL_ID, ratio: '16:9', resolution: '720p', duration: '28s',
                seedance25WorkflowMode: 'auto', referenceImages: urls, inputImageOrder: urls,
            });
            expect(node.settings?.isGenerating).toBeFalsy();
            expect(sent.connections.filter(edge => edge.to === node.id).map(edge => sent.nodes.find(source => source.id === edge.from)?.settings?._localSkillPath))
                .toEqual(clips[index].imagePaths);
            const request = buildOpenRouterVideoPayload({
                modelId: String(node.settings?.model), prompt: node.prompt!, referenceUrls: urls, seedance25WorkflowMode: String(node.settings?.seedance25WorkflowMode),
            });
            expect(request).not.toHaveProperty('frame_images');
            expect(request.input_references).toEqual(urls.map(url => ({ type: 'image_url', image_url: { url } })));
        });
        expect(buildWorkspaceCanvasSend('D:/创作台', plan, new Map(), sent, id)).toMatchObject({ created: 0, linked: 0, videosCreated: 0 });
    });

    it('keeps missing references in their original slots and rejects duplicate or unknown candidate IDs', async () => {
        const [clip] = parseWorkspaceVideoPrompt(markdown);
        const match = () => matchWorkspaceVideoReferences([clip], images, settings, new AbortController().signal);
        vi.mocked(requestStudioModelText).mockResolvedValueOnce('{"clips":[{"number":1,"images":[1,null,3,4,5,6]}]}');
        expect((await match())[0].imagePaths).toEqual([imagePaths[0], '', ...imagePaths.slice(2, 6)]);
        vi.mocked(requestStudioModelText).mockResolvedValueOnce('{"clips":[{"number":1,"images":[1,1,3,4,5,6]}]}');
        await expect(match()).rejects.toThrow('模型返回的匹配结果无效');
        vi.mocked(requestStudioModelText).mockResolvedValueOnce('{"clips":[{"number":1,"images":[1,99,3,4,5,6]}]}');
        await expect(match()).rejects.toThrow('模型返回的匹配结果无效');
    });

    it('rejects documents with missing @图片 slots before matching', () => {
        expect(() => parseWorkspaceVideoPrompt(markdown.replace('@图片6 = 幻兽·芽芽', ''))).toThrow('编号缺少对应素材');
    });

    it('uses the current chat’s plain Markdown drafts, skips backups and links the authored split under 30 seconds', async () => {
        const clipA = [
            '# Clip A ｜ 26s', '> 参数：Seedance 2.5 VIP｜9:16｜1080P｜时长 26s',
            '## 普通素材引用清单', '- `@图片1` = 草棚办公室', '- `@图片2` = 手机（非素材库，见描述表）',
            '- `@图片3` = 岛主', '## 参考主体引用清单', '无',
            '## 非素材库道具固定描述', '| 手机 | 屏幕裂开的旧手机 |',
            '## A · 表头', 'Clip A 总时长 26s',
            '## B · 场面调度', '草棚办公室@图片1，岛主@图片3 举起手机@图片2。',
            '## C · 镜头块', '「镜头1-1：岛主侧头。」', '## 本条收束态', '交接信息',
        ].join('\n');
        const clipB = [
            '# Clip B ｜ 31s', '## 普通素材引用清单', '- @图片1 = 草棚办公室', '- @图片2 = 岛主', '- @图片3 = 高温补贴红包',
            '## B · 场面调度', '草棚办公室场景中@图片1；镜头1-2 起，岛主@图片2 起身；镜头1-3 起，岛主拿起高温补贴红包@图片3。',
            '## C · 镜头块', '「镜头1-2：岛主起身。」', '「镜头1-3：岛主拿起红包。」', '禁止生成任何字幕。',
            '## 降级方案', '| B1 | 1-2～1-2 | 15s | 承接 A |', '| B2 | 1-3～1-3 | 16s | 承接 B1：岛主已起身；删去前一镜 |',
        ].join('\n');
        const prefix = 'productions/当前项目/03_视频提示词/';
        const docs = new Map([
            [prefix + 'ClipA.md', clipA], [prefix + 'ClipB.md', clipB],
            [prefix + '备查.md', clipA.replace('> 参数', '> 本文件为合并备查版。\n> 参数')],
            [prefix + '不完整.md', '# Clip C\n## 交接\n暂无提示词'], ['旧项目/ClipA.md', markdown],
            ['docs/交付清单.md', '# 交付清单'],
        ]);
        const chatDocuments = workspaceVideoChatDocuments([
            { id: 'old', role: 'assistant', timestamp: 1, content: '`旧项目/ClipA.md`' },
            { id: 'delivery', role: 'assistant', timestamp: 2, content: '用 `03_视频提示词/ClipA.md`、[B](03_视频提示词/ClipB.md) 和 `不完整.md`，`备查.md` 留档。' },
            { id: 'other', role: 'user', timestamp: 3, content: '参照 `docs/交付清单.md`。' },
        ]);
        vi.mocked(readLocalSkillText).mockImplementation(async (_root, path) => ({ content: docs.get(path)! }) as Awaited<ReturnType<typeof readLocalSkillText>>);
        vi.mocked(requestStudioModelText).mockReset().mockImplementation(async (_model, _system, input) => {
            const request = JSON.parse(input);
            if (request.documents) {
                expect(request.documents.map((doc: { path: string }) => doc.path)).toEqual([prefix + 'ClipA.md', prefix + 'ClipB.md']);
                return '{"documentIds":[1,2]}';
            }
            expect(request.clips.map((clip: { references: string[] }) => clip.references)).toEqual([
                ['草棚办公室', '岛主'], ['草棚办公室', '岛主'], ['草棚办公室', '岛主', '高温补贴红包'],
            ]);
            return '{"clips":[{"number":1,"images":[1,2]},{"number":2,"images":[1,2]},{"number":3,"images":[1,2,4]}]}';
        });
        const files = [...images, ...[...docs.keys()].map(path => toDiskFile(path)!)];
        const video = await analyzeWorkspaceVideoPrompts('D:/创作台', files, settings, new AbortController().signal, chatDocuments);
        expect(video?.skipped).toEqual(['不完整.md']);
        expect(video?.clips.map(clip => clip.duration)).toEqual(['26s', '15s', '16s']);
        expect(video?.clips[0].prompt).toContain('岛主@图片2 举起手机（屏幕裂开的旧手机）');
        expect(video?.clips[0].prompt).not.toContain('交接信息');
        expect(video?.clips[1].prompt).not.toContain('镜头1-3');
        expect(video?.clips[2].prompt).toContain('「镜头1-3：岛主拿起红包。」');
        const plan = planBoardSend(files, new Map(), video);
        const drops = new Map(await Promise.all(plan.items.map(async item => [item.relPath, await prepareWorkspaceCanvasImage('D:/创作台', item)] as const)));
        const sent = buildWorkspaceCanvasSend('D:/创作台', plan, drops, { nodes: [], connections: [] }, () => crypto.randomUUID());
        expect(sent).toMatchObject({ videosCreated: 3, linked: 7 });
        expect(sent.nodes.filter(node => node.type === 'gen-video').map(node => node.settings?.duration)).toEqual(['26s', '15s', '16s']);
    });

    it('imports one node per scene, preserving first frames and renumbering shared image references', async () => {
        const shot = (number: string, duration: number, reference: string) => [
            `## S${number}｜${duration}s｜厨房｜Seedance 2.5`,
            '附件顺序：`@图片1`＝首帧（v2 版）→ `@图片2`＝' + reference,
            '~~~text', '延续 @图片1 的机位，参考 @图片2 的外观。', '~~~',
        ].join('\n');
        const guide = ['# 总纲与资产包', '| S01 | 7s | a.jpg |', '| S02 | 6s | b.jpg |', '| S03 | 7s | c.jpg |', '| EN01 | 厨房 | 场景/厨房/room.jpg |'].join('\n');
        const docs = new Map([
            ['prompts/总纲.md', guide], ['prompts/SC02.md', ['# SC02 点火', '通用参数：16:9', shot('03', 7, '岛主·马岛主')].join('\n')],
            ['prompts/SC01.md', ['# SC01 来客｜S01–S02 视频提示词', '场次总时长：13s', '通用参数：16:9', shot('01', 7, 'EN01 厨房'), shot('02', 6, 'EN01 厨房')].join('\n')],
            ['prompts/旧草稿.md', shot('01', 7, '旧厨房')],
            ['角色/岛主/设定.md', '# 角色设定'],
        ]);
        const assets = ['场景/厨房/a.jpg', '场景/厨房/b.jpg', '场景/厨房/room.jpg', imagePaths[1], '场景/厨房/c.jpg'].map((path, i) => ({
            ...toDiskFile(path)!, mediaUrl: `https://cdn.example/images/scene-${i}.jpg`,
        }));
        vi.mocked(readLocalSkillText).mockImplementation(async (_root, path) => ({ content: docs.get(path)! }) as Awaited<ReturnType<typeof readLocalSkillText>>);
        vi.mocked(requestStudioModelText).mockReset().mockImplementation(async (_model, _system, input) => {
            const request = JSON.parse(input);
            if (request.documents) {
                expect(request.documents.map((doc: { path: string }) => doc.path)).toEqual(['prompts/SC02.md', 'prompts/SC01.md', 'prompts/旧草稿.md']);
                return '{"documentIds":[1,2]}';
            }
            expect(request.clips).toEqual([expect.objectContaining({ number: 3, fixedImages: [5, null] })]);
            return '{"clips":[{"number":3,"images":[1,4]}]}'; // 已确认的首帧不能被模型换掉。
        });
        const files = [...assets, ...[...docs.keys()].map(path => toDiskFile(path)!)];
        const video = await analyzeWorkspaceVideoPrompts('D:/创作台', files, settings, new AbortController().signal);
        expect(video?.clips.map(({ documentPath, imagePaths, duration, ratio }) => ({ documentPath, imagePaths, duration, ratio }))).toEqual([
            { documentPath: 'prompts/SC01.md', imagePaths: [assets[0].relPath, assets[2].relPath, assets[1].relPath], duration: '13s', ratio: '16:9' },
            { documentPath: 'prompts/SC02.md', imagePaths: [assets[4].relPath, assets[3].relPath], duration: '7s', ratio: '16:9' },
        ]);
        const plan = planBoardSend(files, new Map(), video);
        const drops = new Map(await Promise.all(plan.items.map(async item => [item.relPath, await prepareWorkspaceCanvasImage('D:/创作台', item)] as const)));
        const sent = buildWorkspaceCanvasSend('D:/创作台', plan, drops, { nodes: [], connections: [] }, () => crypto.randomUUID());
        expect(sent).toMatchObject({ created: 7, linked: 5, videosCreated: 2 });
        const drafts = sent.nodes.filter(node => node.type === 'gen-video');
        expect(drafts.map(node => node.settings?._localSkillPath)).toEqual(['prompts/SC01.md#scene-1', 'prompts/SC02.md#scene-3']);
        expect(drafts[0]).toMatchObject({ nodeName: 'SC01 来客 · 13s', settings: { duration: '13s', referenceImages: [assets[0].mediaUrl, assets[2].mediaUrl, assets[1].mediaUrl] } });
        expect(drafts[0].prompt).toMatch(/0–7s｜S01[^\n]*\n延续 @图片1 的机位，参考 @图片2[\s\S]*7–13s｜S02[^\n]*\n延续 @图片3 的机位，参考 @图片2/);
        expect(buildWorkspaceCanvasSend('D:/创作台', plan, new Map(), sent, () => crypto.randomUUID())).toMatchObject({ created: 0, linked: 0 });
    });

    it('cuts a long scene at the shot boundary and restarts the next node’s timeline', () => {
        const doc = '# SC03 夜景\n场次总时长 41s\n' + [20, 10, 11].map((duration, index) => (
            `## S0${index + 1}｜${duration}s\n附件顺序：@图片1＝首帧\n~~~text\n从 @图片1 开始。\n~~~\n`
        )).join('');
        const parsed = parseWorkspaceVideoPrompt(doc).map(clip => ({ ...clip, documentPath: 'prompts/SC03.md', imagePaths: [`${clip.number}.png`] }));
        const groups = groupWorkspaceVideoShots(doc, parsed);
        expect(groups.map(({ duration, imagePaths }) => ({ duration, imagePaths }))).toEqual([
            { duration: '30s', imagePaths: ['1.png', '2.png'] }, { duration: '11s', imagePaths: ['3.png'] },
        ]);
        expect(groups[0].prompt).toContain('【20–30s｜S02');
        expect(groups[1].prompt).toContain('【0–11s｜S03');
        expect(() => groupWorkspaceVideoShots(doc.replace('41s', '40s'), parsed)).toThrow('镜头合计 41 秒');
    });
});
