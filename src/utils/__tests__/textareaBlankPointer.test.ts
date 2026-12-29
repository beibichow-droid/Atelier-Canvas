import { describe, expect, it } from 'vitest';
import { isTextareaBlankHit, resolveAgentBodyBlankTextarea, type TextareaBlankHitLayout } from '../textareaBlankPointer';

function layout(partial: Partial<TextareaBlankHitLayout> = {}): TextareaBlankHitLayout {
    return {
        clientX: 100,
        clientY: 80,
        left: 0,
        top: 0,
        right: 200,
        bottom: 120,
        value: '',
        resize: 'vertical',
        offsetWidth: 200,
        clientWidth: 200,
        borderRight: 0,
        borderTop: 0,
        paddingTop: 12,
        scrollTop: 0,
        lastCharContentTop: 0,
        lineHeight: 24,
        ...partial,
    };
}

describe('isTextareaBlankHit', () => {
    it('treats an empty textarea (placeholder-only) as blank except the resize corner', () => {
        expect(isTextareaBlankHit(layout({ clientX: 100, clientY: 80 }))).toBe(true);
        expect(isTextareaBlankHit(layout({ clientX: 195, clientY: 115 }))).toBe(false);
    });

    it('does not treat the scrollbar track as blank', () => {
        expect(
            isTextareaBlankHit(
                layout({
                    clientX: 196,
                    clientY: 40,
                    clientWidth: 184,
                    offsetWidth: 200,
                }),
            ),
        ).toBe(false);
        expect(
            isTextareaBlankHit(
                layout({
                    clientX: 80,
                    clientY: 40,
                    clientWidth: 184,
                    offsetWidth: 200,
                }),
            ),
        ).toBe(true);
    });

    it('treats clicks below existing text as blank, and clicks on the first line as editing', () => {
        expect(
            isTextareaBlankHit(
                layout({
                    value: 'hello',
                    clientX: 20,
                    clientY: 8,
                    lastCharContentTop: 0,
                    lineHeight: 24,
                    paddingTop: 12,
                }),
            ),
        ).toBe(false);
        expect(
            isTextareaBlankHit(
                layout({
                    value: 'hello',
                    clientX: 20,
                    clientY: 90,
                    lastCharContentTop: 0,
                    lineHeight: 24,
                    paddingTop: 12,
                }),
            ),
        ).toBe(true);
    });

    it('keeps the native resize corner only when resize is enabled', () => {
        expect(isTextareaBlankHit(layout({ resize: 'none', clientX: 195, clientY: 115 }))).toBe(true);
        expect(isTextareaBlankHit(layout({ resize: 'vertical', clientX: 195, clientY: 115 }))).toBe(false);
    });

    it('returns false outside the textarea box', () => {
        expect(isTextareaBlankHit(layout({ clientX: -4, clientY: 40 }))).toBe(false);
        expect(isTextareaBlankHit(layout({ clientX: 40, clientY: 140 }))).toBe(false);
    });
});

describe('resolveAgentBodyBlankTextarea', () => {
    it('rejects non-agent nodes and non-element targets without touching the DOM', () => {
        expect(resolveAgentBodyBlankTextarea(null, 'custom-agent', 100, 80)).toBeNull();
        expect(resolveAgentBodyBlankTextarea(null, 'text-node', 100, 80)).toBeNull();
    });
});
