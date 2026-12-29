import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    copyMarkdownCodeBlockFromEvent,
    copyTextToClipboard,
    readMarkdownCodeBlockCopyText,
} from '../copyTextToClipboard';

function makeCopyButton(codeText: string, label = '复制') {
    const span = { textContent: label, dataset: {} as Record<string, string> };
    const code = { textContent: codeText };
    const card = {
        querySelector: (sel: string) => (sel === 'code' ? code : null),
    };
    const btn: {
        closest: (sel: string) => unknown;
        querySelector: (sel: string) => unknown;
    } = {
        closest: (sel: string) => {
            if (sel === '[data-chat-block-copy]') return btn;
            if (sel === '.chat-md-code-card') return card;
            return null;
        },
        querySelector: (sel: string) => (sel === 'span' ? span : null),
    };
    return { btn, span };
}

describe('readMarkdownCodeBlockCopyText', () => {
    it('reads unescaped text from the code card next to the copy button', () => {
        const { btn } = makeCopyButton('A professional 2D anime typography design sheet');
        expect(readMarkdownCodeBlockCopyText(btn as unknown as EventTarget)).toBe(
            'A professional 2D anime typography design sheet',
        );
    });

    it('returns null when the click is not on a copy button', () => {
        const el = { closest: () => null };
        expect(readMarkdownCodeBlockCopyText(el as unknown as EventTarget)).toBeNull();
    });
});

describe('copyTextToClipboard', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('copies via execCommand before clipboard.writeText so Tauri keeps the user gesture', async () => {
        const writeText = vi.fn(async () => {
            throw new Error('not allowed');
        });
        const exec = vi.fn().mockReturnValue(true);
        const ta = {
            value: '',
            style: {} as Record<string, string>,
            setAttribute: vi.fn(),
            focus: vi.fn(),
            select: vi.fn(),
            setSelectionRange: vi.fn(),
            remove: vi.fn(),
        };
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        vi.stubGlobal('document', {
            body: { appendChild: vi.fn() },
            createElement: vi.fn(() => ta),
            execCommand: exec,
        });

        await copyTextToClipboard('hello prompt');

        expect(exec).toHaveBeenCalledWith('copy');
        expect(writeText).not.toHaveBeenCalled();
        expect(ta.value).toBe('hello prompt');
    });
});

describe('copyMarkdownCodeBlockFromEvent', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('copies the code card text and flashes 已复制', async () => {
        const { btn, span } = makeCopyButton('grid layout');
        vi.stubGlobal('document', {
            body: { appendChild: vi.fn() },
            createElement: vi.fn(() => ({
                value: '',
                style: {},
                setAttribute: vi.fn(),
                focus: vi.fn(),
                select: vi.fn(),
                setSelectionRange: vi.fn(),
                remove: vi.fn(),
            })),
            execCommand: vi.fn().mockReturnValue(true),
        });
        vi.stubGlobal('window', { getSelection: () => null, setTimeout: () => 0 });

        expect(copyMarkdownCodeBlockFromEvent(btn as unknown as EventTarget)).toBe(true);
        await Promise.resolve();
        expect(span.textContent).toBe('已复制');
    });
});
