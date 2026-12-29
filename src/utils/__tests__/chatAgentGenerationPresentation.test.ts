import { describe, expect, it } from 'vitest';
import type { ChatAgentGenerationReceipt, ChatAgentReferenceAsset, ChatAgentToolStep } from '../../types';
import { collectAgentGenerationReceipts, collectGenerationReferenceGroups, formatQiaodoumayiGenerationBody, rewriteGenerationBodyAtMentions, splitGenerationPromptReferences } from '../chatAgentGenerationPresentation';
import { collectChatAgentReferenceAssetsByMessageId } from '../chatAgentReferenceAssets';
import { collectCanvasAtMentionItems } from '../canvasAtMentionItems';

const receipt: ChatAgentGenerationReceipt = {
    nodeId: 'result-1', title: '黑猫海报', prompt: '参考 @0-wv2 做海报',
    status: 'submitted', quantity: 1, referenceIndexes: [3, 1], referenceRoles: ['style', 'primary'],
};
const reference: ChatAgentReferenceAsset = {
    index: 3, sourceNodeId: '0-wv2', name: '固定海报', role: 'style',
    preview: 'https://example.com/poster.png', assetId: 'poster-asset',
};
const step = (extra: Partial<ChatAgentToolStep>): ChatAgentToolStep => ({
    id: 'step-1', tool: 'canvas', action: 'batch_actions', ok: true, summary: '已提交', ...extra,
});

describe('聊天生成卡片展示', () => {
    it('过滤空通用回执，也不为批量节点伪造额外卡片', () => {
        expect(collectAgentGenerationReceipts([step({ submittedNodeIds: ['result-1'] })])).toEqual([]);
        expect(collectAgentGenerationReceipts([step({ generation: { ...receipt, title: '图片生成', prompt: '' } })])).toEqual([]);
        expect(collectAgentGenerationReceipts([step({ generation: receipt, submittedNodeIds: ['result-1', 'result-2'] })])).toEqual([receipt]);
    });

    it('groups reference thumbnails by style and character for the completed-task card', () => {
        const groups = collectGenerationReferenceGroups(receipt, [reference, {
            index: 1, sourceNodeId: 'char-1', name: '角色', role: 'primary',
            preview: 'https://example.com/character.png', assetId: 'char-asset',
        }]);
        expect(groups.map((group) => group.label)).toEqual(['视觉风格参考', '参考图']);
        expect(groups[0].items[0]).toMatchObject({ name: '固定海报', src: reference.preview, sourceNodeId: '0-wv2' });
        expect(groups[1].items[0]).toMatchObject({ name: '角色', sourceNodeId: 'char-1' });
    });

    it('同节点的后续空回执不会抹掉真实提示词和名称', () => {
        const collected = collectAgentGenerationReceipts([
            step({ generation: receipt }),
            step({ generation: { ...receipt, title: '图片生成', prompt: '', referenceIndexes: [] } }),
        ]);
        expect(collected).toHaveLength(1);
        expect(collected[0]).toMatchObject({ title: receipt.title, prompt: receipt.prompt, referenceIndexes: [3, 1] });
    });

    it('完整节点 ID 不截成数字，优先使用当时的附件快照', () => {
        const parts = splitGenerationPromptReferences('参考 @0-wv2 的风格', receipt, [reference]);
        expect(parts).toEqual([
            { kind: 'text', text: '参考 ' },
            { kind: 'reference', raw: '@0-wv2', label: '固定海报', title: '固定海报', src: reference.preview, assetId: 'poster-asset', sourceNodeId: '0-wv2', fileRefId: 'poster-asset' },
            { kind: 'text', text: ' 的风格' },
        ]);
    });

    it('旧消息的节点引用可以从画布精确解析', () => {
        const parts = splitGenerationPromptReferences('@canvas-77411-0-abc', receipt, [], [{
            id: 'canvas-77411-0-abc', sourceCanvasNodeId: '77411-0-abc', name: '竖版参考',
            category: '从画布上选择', thumbnailUrl: 'https://example.com/vertical.png',
        }]);
        expect(parts[0]).toMatchObject({ kind: 'reference', title: '竖版参考', src: 'https://example.com/vertical.png', sourceNodeId: '77411-0-abc' });
    });

    it('数字引用按当前回执的参考顺序映射，中文与 img 写法一致', () => {
        for (const prompt of ['@1', '@图片1', '@img1']) {
            expect(splitGenerationPromptReferences(prompt, receipt, [reference])[0])
                .toMatchObject({ label: '固定海报', src: reference.preview, sourceNodeId: '0-wv2' });
        }
    });

    it('缺失引用不拿唯一的一张别的图冒充', () => {
        for (const prompt of ['@99', '@0-missing']) {
            expect(splitGenerationPromptReferences(prompt, receipt, [reference])[0])
                .toMatchObject({ label: '参考图缺失', src: '' });
        }
    });

    it('本地引用保留资源 ID，正文不改动', () => {
        expect(splitGenerationPromptReferences('@0-wv2', receipt, [{ ...reference, preview: undefined }], [{
            id: 'canvas-0-wv2', sourceCanvasNodeId: '0-wv2', name: '节点后来换成的新图',
            category: '从画布上选择', thumbnailUrl: 'https://example.com/new.png',
        }])[0]).toMatchObject({ assetId: 'poster-asset', src: '' });
        expect(splitGenerationPromptReferences('普通文字', receipt, [])).toEqual([{ kind: 'text', text: '普通文字' }]);
    });

    it('同名图片仍按引用顺序定位到各自来源，没有画布来源的附件不猜测目标', () => {
        const assets = [
            { ...reference, name: 'image.png' },
            { ...reference, index: 1, name: 'image.png', sourceNodeId: 'character-1' },
        ];
        const parts = splitGenerationPromptReferences('@1 @2', receipt, assets);
        expect(parts[0]).toMatchObject({ sourceNodeId: '0-wv2' });
        expect(parts[2]).toMatchObject({ sourceNodeId: 'character-1' });
        const [attachment] = splitGenerationPromptReferences('@1', receipt, [{ ...reference, sourceNodeId: undefined }]);
        expect(attachment).toMatchObject({ kind: 'reference', sourceNodeId: undefined });
    });

    it('旧附件没有节点 ID 时，按素材 ID 找到后来创建并改名的画布参考', () => {
        const parts = splitGenerationPromptReferences('@1', receipt, [{ ...reference, name: 'image.png', sourceNodeId: undefined }], [{
            id: 'canvas-imported-1', sourceCanvasNodeId: 'imported-1', name: '参考图3-橙黄拼贴',
            category: '从画布上选择', thumbnailUrl: 'blob:thumbnail', canvasAssetId: reference.assetId,
        }]);
        expect(parts[0]).toMatchObject({ label: 'image.png', sourceNodeId: 'imported-1', src: reference.preview });
    });

    it('素材 ID 不可用时只接受唯一图片地址，不用同名或多个匹配猜测', () => {
        const assets = [{ ...reference, sourceNodeId: undefined, assetId: undefined }];
        const canvas = {
            id: 'canvas-imported-1', sourceCanvasNodeId: 'imported-1', name: '新名称',
            category: '从画布上选择', thumbnailUrl: 'blob:thumbnail', canvasImageUrl: reference.preview,
        };
        expect(splitGenerationPromptReferences('@1', receipt, assets, [canvas])[0]).toMatchObject({ sourceNodeId: 'imported-1' });
        expect(splitGenerationPromptReferences('@1', receipt, assets, [canvas, { ...canvas, sourceCanvasNodeId: 'copy-1' }])[0])
            .toMatchObject({ sourceNodeId: undefined });
        expect(splitGenerationPromptReferences('@1', receipt, assets, [{ ...canvas, name: reference.name, canvasImageUrl: 'different.png' }])[0])
            .toMatchObject({ sourceNodeId: undefined });
    });

    it('有效来源 ID 优先，失效的旧 ID 可通过同一素材恢复定位', () => {
        const canvas = { id: 'canvas-imported-1', sourceCanvasNodeId: 'imported-1', name: '改名参考', category: '从画布上选择', thumbnailUrl: '', canvasAssetId: reference.assetId };
        expect(splitGenerationPromptReferences('@1', receipt, [reference], [canvas])[0]).toMatchObject({ sourceNodeId: 'imported-1' });
        expect(splitGenerationPromptReferences('@1', receipt, [reference], [canvas, { ...canvas, sourceCanvasNodeId: reference.sourceNodeId }])[0])
            .toMatchObject({ sourceNodeId: reference.sourceNodeId });
    });

    it('画布缩略图地址改变且已清理本地 ID 时仍可按导入前的原图地址定位', () => {
        const canvas = collectCanvasAtMentionItems([{
            id: 'imported-oss', type: 'input-image', nodeName: '参考图3-已改名',
            x: 0, y: 0, width: 100, height: 100, content: 'https://example.com/new-thumb.jpg',
            settings: { _codexSourceUrl: reference.preview },
        }]);
        expect(splitGenerationPromptReferences('@1', receipt, [{ ...reference, sourceNodeId: undefined, assetId: undefined }], canvas)[0])
            .toMatchObject({ sourceNodeId: 'imported-oss', src: reference.preview });
    });

    it('会话换图不会把旧节点身份与资源 ID 带到新图，旧快照不变', () => {
        const byMessage = collectChatAgentReferenceAssetsByMessageId([
            { id: 'u1', role: 'user', files: [{ name: '原图', type: 'image/png', preview: 'https://example.com/old.png', _assetId: 'old', _canvasNodeId: 'node-old' }] },
            { id: 'a1', role: 'assistant' },
            { id: 'u2', role: 'user', files: [{ name: '新图', type: 'image/png', preview: 'https://example.com/new.png' }] },
            { id: 'a2', role: 'assistant' },
        ]);
        expect(byMessage.get('a1')?.[0]).toMatchObject({ sourceNodeId: 'node-old', assetId: 'old' });
        expect(byMessage.get('a2')?.[0]?.sourceNodeId).toBeUndefined();
        expect(byMessage.get('a2')?.[0]?.assetId).toBeUndefined();
    });

    it('formats qiaodomayi body with node chips, file chips, and prompt highlights', () => {
        const body = formatQiaodoumayiGenerationBody(
            [{
                ...receipt,
                prompt: [
                    '核心标题：这岛有幻兽',
                    '副标题与代号：NO.087 砂岩晶蝎 / CANNON SCORPION',
                    '画面构图：低角度仰视的厚重压迫感。',
                ].join('\n'),
                referenceIndexes: [3, 1],
                referenceRoles: ['style', 'character'],
            }],
            [{ id: 'result-1', nodeName: '这岛有幻兽 - 砂岩晶蝎' }],
            [
                reference,
                { index: 1, sourceNodeId: 'char-1', name: '角色', role: 'character', preview: 'https://example.com/character.png', assetId: 'char-asset' },
            ],
        );
        expect(body).toContain('画布节点：{{node_id:result-1}}');
        expect(body).toContain('视觉风格参考：{{file_ref:poster-asset}}');
        expect(body).toContain('角色主体参考：{{file_ref:char-asset}}');
        expect(body).toContain('核心标题：这岛有幻兽');
        expect(body).toContain('画面构图：低角度仰视的厚重压迫感。');
        expect(body).not.toMatch(/已在画布提交生成/);
    });

    it('falls back to img-N tokens when the attachment has no stable id', () => {
        const body = formatQiaodoumayiGenerationBody(
            [{ ...receipt, referenceIndexes: [2], referenceRoles: ['style'] }],
            [{ id: 'result-1' }],
            [{ index: 2, name: '风格图', role: 'style' }],
        );
        expect(body).toContain('{{file_ref:img-2}}');
    });

    it('turns @1 in the prompt body into the same file chip as canvas @ mentions', () => {
        const body = rewriteGenerationBodyAtMentions(
            '右侧端坐着 @1 中的黑色大眼小猫',
            [{ ...receipt, referenceIndexes: [3], referenceRoles: ['primary'] }],
            [reference],
        );
        expect(body).toBe('右侧端坐着 {{file_ref:poster-asset}} 中的黑色大眼小猫');
        expect(formatQiaodoumayiGenerationBody(
            [{
                ...receipt,
                prompt: '画面构图：右侧端坐着 @1 中的黑色大眼小猫。',
                referenceIndexes: [3],
                referenceRoles: ['primary'],
            }],
            [{ id: 'result-1' }],
            [reference],
        )).toContain('画面构图：右侧端坐着 {{file_ref:poster-asset}} 中的黑色大眼小猫。');
    });
});
