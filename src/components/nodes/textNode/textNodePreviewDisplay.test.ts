import { expect, it } from 'vitest';
import { resolveTextNodePreviewDisplay } from './TextNodeBodyPreview';

it('keeps the original skeleton animation while waiting for the first token', () => {
    expect(resolveTextNodePreviewDisplay({
        isAnalyzing: true,
        liveText: '',
        committedText: '旧正文',
    })).toEqual({ text: '', status: '', showSkeleton: true });
    expect(resolveTextNodePreviewDisplay({
        isAnalyzing: true,
        liveText: '',
        committedText: '',
        statusMessage: '正在生成…',
    })).toEqual({ text: '', status: '', showSkeleton: true });
});

it('streams Gemini / Chat 正文 as soon as tokens arrive', () => {
    expect(resolveTextNodePreviewDisplay({
        isAnalyzing: true,
        liveText: '机械皮鞋对准小幽灵',
        committedText: '旧正文',
    })).toEqual({ text: '机械皮鞋对准小幽灵', status: '', showSkeleton: false });
});

it('keeps the last stream frame if commit has not landed yet', () => {
    expect(resolveTextNodePreviewDisplay({
        isAnalyzing: false,
        liveText: '最终正文',
        committedText: '',
    })).toEqual({ text: '最终正文', status: '', showSkeleton: false });
});

it('keeps the skeleton during empty-content retry, then leaves the error on the node', () => {
    expect(resolveTextNodePreviewDisplay({
        isAnalyzing: true,
        liveText: '',
        committedText: '',
        statusMessage: '网关返回的 content 是空的。正在重试一次…',
    })).toEqual({
        text: '',
        status: '网关返回的 content 是空的。正在重试一次…',
        showSkeleton: true,
    });
    expect(resolveTextNodePreviewDisplay({
        isAnalyzing: false,
        liveText: '',
        committedText: '',
        statusMessage: '生成失败：网关已连通，但返回的 content 是空的。',
    })).toEqual({
        text: '',
        status: '生成失败：网关已连通，但返回的 content 是空的。',
        showSkeleton: false,
    });
});
