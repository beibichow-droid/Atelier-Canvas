import { describe, expect, it } from 'vitest';
import { announceAgentWork, uniquifyAgentTaskKey } from '../chatAgentVoice';

describe('chatAgentVoice', () => {
    it('announces a cheap first step then the real work', () => {
        expect(announceAgentWork('看参考', '生成3张')).toBe('好的，先看参考，再生成3张。');
    });

    it('keeps later gen_image calls from reusing the first taskKey', () => {
        const used = new Set(['invitation']);
        expect(uniquifyAgentTaskKey('invitation', used)).toBe('invitation-2');
        expect(uniquifyAgentTaskKey('invitation', ['invitation', 'invitation-2'])).toBe('invitation-3');
        expect(uniquifyAgentTaskKey('', [], 1)).toBe('deliverable-1');
    });
});
