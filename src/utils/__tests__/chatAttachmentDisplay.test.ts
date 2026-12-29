import { describe, expect, it } from 'vitest';
import {
    attachmentChipLabel,
    attachmentId,
    hasMentionTokens,
    isBoilerplateGenerationWrapUp,
    referencedFileIds,
    splitAttachments,
    tokenizeText,
} from '../chatAttachmentDisplay';

const img = (src: string, extra: { fileId?: string; fileName?: string } = {}) => ({
    src,
    type: 'image' as const,
    ...extra,
});

describe('chatAttachmentDisplay', () => {
    it('tokenizes node and file mention chips', () => {
        const segments = tokenizeText('画布节点：{{node_id:n1}} 视觉风格参考：{{file_ref:poster-asset}}');
        expect(segments).toEqual([
            { kind: 'text', text: '画布节点：' },
            { kind: 'mention', token: { kind: 'node_id', value: 'n1', raw: '{{node_id:n1}}' } },
            { kind: 'text', text: ' 视觉风格参考：' },
            { kind: 'mention', token: { kind: 'file_ref', value: 'poster-asset', raw: '{{file_ref:poster-asset}}' } },
        ]);
        expect(hasMentionTokens('画布节点：{{node_id:n1}}')).toBe(true);
        expect(hasMentionTokens('没有引用')).toBe(false);
    });

    it('keeps referenced attachments in the body and unreferenced ones for the thumb row', () => {
        const attachments = [
            img('https://cdn/x/style.png', { fileId: 'poster-asset', fileName: '风格' }),
            img('https://cdn/x/extra.png', { fileId: 'extra-asset', fileName: '未引用' }),
        ];
        const split = splitAttachments('视觉风格参考：{{file_ref:poster-asset}}', attachments);
        expect([...referencedFileIds('视觉风格参考：{{file_ref:poster-asset}}')]).toEqual(['poster-asset']);
        expect(split.referenced.map((item) => item.fileId)).toEqual(['poster-asset']);
        expect(split.unreferenced.map((item) => item.fileId)).toEqual(['extra-asset']);
        expect(attachmentId(attachments[0])).toBe('poster-asset');
        expect(attachmentChipLabel(attachments[0])).toBe('风格');
        expect(attachmentChipLabel(img('https://cdn/x/abcdef.png'))).toBe('ef.png');
    });

    it('detects the old generation wrap-up boilerplate', () => {
        expect(isBoilerplateGenerationWrapUp('已在画布提交生成，请稍候查看结果。')).toBe(true);
        expect(isBoilerplateGenerationWrapUp('画布节点：{{node_id:n1}}\n核心标题：这岛有幻兽')).toBe(false);
        expect(isBoilerplateGenerationWrapUp([
            '1. 海报1-飞碟磁怪',
            '',
            '画布节点：{{node_id:n1}}',
            '视觉风格参考：{{file_ref:style}}',
            '角色主体参考：{{file_ref:char}}',
            '设计看点与文案：',
            '核心标题：这岛有幻兽',
        ].join('\n'))).toBe(false);
    });
});
