import { describe, expect, it } from 'vitest';
import { studioHomeQuestionScrollTop } from './StudioHomeConversationLocator';

describe('homepage Harness turn navigation', () => {
    it('lands a question 24px below its own scrollport without using an independent preview', () => {
        const scroll = { scrollTop: 640, scrollHeight: 2000, clientHeight: 400, getBoundingClientRect: () => ({ top: 100 } as DOMRect) };
        expect(studioHomeQuestionScrollTop(scroll, { getBoundingClientRect: () => ({ top: 300 } as DOMRect) })).toBe(816);
        expect(studioHomeQuestionScrollTop(scroll, { getBoundingClientRect: () => ({ top: -900 } as DOMRect) })).toBe(0);
        expect(studioHomeQuestionScrollTop(scroll, { getBoundingClientRect: () => ({ top: 5000 } as DOMRect) })).toBe(1600);
        expect(scroll.scrollTop).toBe(640);
    });
});
