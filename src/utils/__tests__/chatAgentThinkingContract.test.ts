import { describe, expect, it } from 'vitest';
import {
    formatThinkingContractBlock,
    resolveChatAgentVideoDepth,
    splitChatAgentDemandAtoms,
} from '../chatAgentThinkingContract';

describe('splitChatAgentDemandAtoms', () => {
    it('splits mixed inquire and modify without collapsing the message', () => {
        expect(splitChatAgentDemandAtoms('这里为什么突兀，帮我改成近景')).toEqual(['modify', 'inquire']);
    });

    it('treats a suggestion question as inquire only', () => {
        expect(splitChatAgentDemandAtoms('换成近景会不会更好？')).toEqual(['inquire']);
    });
});

describe('resolveChatAgentVideoDepth', () => {
    it('picks the shallowest matching video depth', () => {
        expect(resolveChatAgentVideoDepth('做个15秒赛博朋克视频')).toBe('clip');
        expect(resolveChatAgentVideoDepth('这视频讲的什么')).toBe('understand');
        expect(resolveChatAgentVideoDepth('完整反解这个视频')).toBe('reverse');
        expect(resolveChatAgentVideoDepth('按流程从大纲做成片')).toBe('film');
        expect(resolveChatAgentVideoDepth('帮我设计一张海报')).toBe('none');
    });
});

describe('formatThinkingContractBlock', () => {
    it('keeps the contract short and executable', () => {
        const block = formatThinkingContractBlock({ atoms: ['proceed'], videoDepth: 'clip' });
        expect(block).toContain('原子需求：proceed');
        expect(block).toContain('一段 · 一次提交 gen-video');
        expect(block).not.toContain('Phase');
    });
});
