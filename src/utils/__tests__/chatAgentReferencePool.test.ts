import { describe, expect, it } from 'vitest';
import {
    applyReferencePoolToAssets,
    formatReferencePoolPrompt,
    groundPromptWithReferencePool,
    isGenericCanvasNodeName,
    markReferencePoolConsumed,
    pickReferencePoolSubject,
    referencePoolCardMeta,
    sanitizeReferencePool,
    upsertChatAgentReferencePool,
} from '../chatAgentReferencePool';

describe('chatAgentReferencePool', () => {
    it('tags messy filenames from look-ahead instead of using 111.jpg', () => {
        const pool = upsertChatAgentReferencePool({
            assets: [
                { assetId: 'a1', name: '111.jpg', url: 'https://cdn.example/a1.jpg', source: 'this_turn' },
                { assetId: 'a2', name: 'IMG_8842.PNG', url: 'https://cdn.example/a2.jpg', source: 'this_turn' },
            ],
            pixelFacts: [
                '图1名称：手绘贺岁猫',
                '建议职责：次要-视觉',
                '是否采用：是',
                '米色底、红色针织帽、酒瓶',
                '图2名称：蓝白唐装宝宝',
                '建议职责：主要-主体',
                '是否采用：是',
                '圆脸、蓝白盘扣衣',
                '主要任务：百日宴邀请函',
            ].join('\n'),
            standingBrief: { primaryTask: '百日宴邀请函', primaryRefs: '', secondaryRefs: '' },
        });
        expect(pool).toHaveLength(2);
        expect(pool[0]).toMatchObject({
            refId: 'R1',
            title: '手绘贺岁猫',
            role: 'style',
            rank: 'secondary',
        });
        expect(pool[0].usage).toContain('次要风格/版式');
        expect(pool[0].facts).toContain('米色底');
        expect(pool[1]).toMatchObject({
            refId: 'R2',
            title: '蓝白唐装宝宝',
            role: 'character',
            rank: 'primary',
        });
        expect(formatReferencePoolPrompt(pool)).toContain('R1 手绘贺岁猫');
        expect(formatReferencePoolPrompt(pool)).toContain('【视觉】取自手绘贺岁猫');
        expect(formatReferencePoolPrompt(pool)).toContain('【主体】取自蓝白唐装宝宝');
        expect(formatReferencePoolPrompt(pool)).toContain('锚点·主要');
        expect(formatReferencePoolPrompt(pool)).not.toContain('111.jpg');
    });

    it('keeps earlier tagged refs when a new style image arrives', () => {
        const previous = upsertChatAgentReferencePool({
            assets: [{ assetId: 'baby', name: 'photo.jpg', source: 'this_turn' }],
            pixelFacts: '图1名称：蓝白唐装宝宝\n建议职责：主要-主体\n是否采用：是',
            standingBrief: { primaryTask: '百日宴邀请函', primaryRefs: '', secondaryRefs: '' },
        });
        const next = upsertChatAgentReferencePool({
            previous,
            assets: [
                { assetId: 'style', name: 'ref.jpg', source: 'this_turn' },
                { assetId: 'baby', name: 'photo.jpg', source: 'history' },
            ],
            pixelFacts: '图1名称：手绘贺岁猫\n建议职责：次要-视觉\n是否采用：是',
            standingBrief: { primaryTask: '百日宴邀请函', primaryRefs: '', secondaryRefs: '' },
        });
        expect(next[0].title).toBe('手绘贺岁猫');
        expect(next[0].refId).toBe('R1');
        expect(next[1]).toMatchObject({
            assetId: 'baby',
            title: '蓝白唐装宝宝',
            role: 'character',
            refId: 'R2',
        });
    });

    it('does not keep image.png as a title and overlays pool names onto agent assets', () => {
        const previous = upsertChatAgentReferencePool({
            assets: [
                { assetId: 'a1', name: 'image.png', source: 'this_turn' },
                { assetId: 'a2', name: 'image.png', source: 'this_turn' },
            ],
        });
        expect(previous.map((item) => item.title)).toEqual(['参考1', '参考2']);
        const tagged = upsertChatAgentReferencePool({
            previous,
            assets: [
                { assetId: 'a1', name: 'image.png', source: 'this_turn' },
                { assetId: 'a2', name: 'image.png', source: 'this_turn' },
            ],
            pixelFacts: [
                '图1名称：抽象画面',
                '建议职责：次要-视觉',
                '是否采用：是',
                '图2名称：趴桌白狗',
                '建议职责：主要-主体',
                '是否采用：是',
            ].join('\n'),
            standingBrief: { primaryTask: '海报', primaryRefs: '', secondaryRefs: '' },
        });
        expect(tagged[0]).toMatchObject({ title: '抽象画面', rank: 'secondary', role: 'style' });
        expect(tagged[1]).toMatchObject({ title: '趴桌白狗', rank: 'primary', role: 'character' });
        expect(applyReferencePoolToAssets([
            { index: 1, name: 'image.png', assetId: 'a1', role: 'primary' },
            { index: 2, name: 'image.png', assetId: 'a2', role: 'primary' },
        ], tagged).map((item) => item.name)).toEqual(['抽象画面', '趴桌白狗']);
    });

    it('grounds gen_image prompts with Qiaodoumayi cite lines and marks this-turn consume', () => {
        const pool = upsertChatAgentReferencePool({
            assets: [
                { assetId: 'a1', name: '111.jpg', source: 'this_turn' },
                { assetId: 'a2', name: 'photo.jpg', source: 'this_turn' },
            ],
            pixelFacts: [
                '图1名称：手绘贺岁猫',
                '建议职责：次要-视觉',
                '是否采用：是',
                '米色底、红色针织帽',
                '图2名称：蓝白唐装宝宝',
                '建议职责：主要-主体',
                '是否采用：是',
            ].join('\n'),
            standingBrief: { primaryTask: '百日宴邀请函', primaryRefs: '', secondaryRefs: '' },
        });
        expect(pickReferencePoolSubject(pool)).toBe('蓝白唐装宝宝');
        expect(isGenericCanvasNodeName('海报1')).toBe(true);
        expect(isGenericCanvasNodeName('百日宴邀请函-近景')).toBe(false);
        const grounded = groundPromptWithReferencePool(
            '做一张竖版百日宴邀请函，婴儿居中。',
            [{ refId: 'R1', use: 'style' }, { refId: 'R2', use: 'character' }],
            pool,
        );
        expect(grounded).toContain('【视觉】取自手绘贺岁猫：米色底、红色针织帽');
        expect(grounded).toContain('【主体】取自蓝白唐装宝宝');
        expect(groundPromptWithReferencePool(grounded, [{ refId: 'R1', use: 'style' }], pool))
            .toBe(grounded);
        const consumed = markReferencePoolConsumed(pool, [{ refId: 'R2', use: 'character' }]);
        expect(consumed?.[0].consumed).toBe(false);
        expect(consumed?.[1]).toMatchObject({
            consumed: true,
            consumedUsage: '本轮主体：蓝白唐装宝宝',
        });
        expect(referencePoolCardMeta(consumed![1])).toContain('锚点');
        expect(referencePoolCardMeta(consumed![1])).toContain('本轮采用');
    });

    it('keeps originals on url and only stores thumbnail previews', () => {
        const original = 'https://cdn.example/canvas-materials/images/cat.png';
        const thumb = 'https://cdn.example/canvas-materials/thumbnails/cat.webp';
        const fromOriginal = upsertChatAgentReferencePool({
            assets: [{
                assetId: 'a1',
                name: 'cat.png',
                url: original,
                displayUrl: original,
                source: 'this_turn',
            }],
        });
        expect(fromOriginal[0].preview).toBeUndefined();
        expect(fromOriginal[0].url).toBe(original);
        const fromThumb = upsertChatAgentReferencePool({
            assets: [{
                assetId: 'a1',
                name: 'cat.png',
                url: original,
                displayUrl: thumb,
                source: 'this_turn',
            }],
        });
        expect(fromThumb[0].preview).toBe(thumb);
        expect(fromThumb[0].url).toBe(original);
        expect(sanitizeReferencePool([{
            assetId: 'a1',
            title: '黑猫涂口红',
            preview: original,
            url: original,
        }])?.[0]).toMatchObject({ preview: undefined, url: original });
    });

    it('drops data URLs and junk rows when sanitizing', () => {
        expect(sanitizeReferencePool([
            { assetId: 'ok', title: '贺岁猫', preview: 'https://cdn.example/ok.jpg', role: 'style', rank: 'secondary' },
            { assetId: 'bad', preview: 'data:image/png;base64,xxxx' },
            { title: 'no-id' },
        ])).toEqual([
            expect.objectContaining({
                assetId: 'ok',
                title: '贺岁猫',
                preview: 'https://cdn.example/ok.jpg',
                role: 'style',
            }),
            expect.objectContaining({
                assetId: 'bad',
                preview: undefined,
            }),
        ]);
    });
});
