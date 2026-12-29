import { getGenPromptOffsetAtRangePoint, readGenPromptSelectionOffsets, setGenPromptSelectionInEditable } from './promptEditableCursor';
import { tUi } from '../i18n/uiLanguage';
import { stripPromptChipCaretZwsp } from './promptChipCaret';

export function findPromptWebLinks(text: string): Array<{ start: number; text: string; href: string }> {
    const links: Array<{ start: number; text: string; href: string }> = [];
    for (const match of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"'`\u200b，。；！？、（）【】「」“”]+/gi)) {
        let raw = match[0].replace(/[.,;:!?]+$/, '');
        while (/[)\]}]$/.test(raw)) {
            const close = raw.at(-1)!;
            const open = { ')': '(', ']': '[', '}': '{' }[close]!;
            if (raw.split(close).length <= raw.split(open).length) break;
            raw = raw.slice(0, -1).replace(/[.,;:!?]+$/, '');
        }
        try {
            const url = new URL(/^www\./i.test(raw) ? `https://${raw}` : raw);
            if (!url.hostname || url.username || url.password) continue;
            links.push({ start: match.index!, text: raw, href: url.href });
        } catch { /* 尚未输入完整的网址保持普通文本。 */ }
    }
    return links;
}

/** Decorate only text runs; keep reference chips and the stored prompt intact. */
export function refreshPromptWebLinks(root: HTMLElement): void {
    const selection = window.getSelection();
    // Never disturb a text selection or an active drag.
    if (selection && !selection.isCollapsed) return;
    const active = document.activeElement;
    const offsets = active === root ? readGenPromptSelectionOffsets(root) : null;
    const updates: Array<{ start: number; end: number; links: ReturnType<typeof findPromptWebLinks>; unlink: boolean }> = [];
    const visit = (parent: HTMLElement) => {
        let run: ChildNode[] = [];
        const flush = () => {
            if (!run.length) return;
            const text = run.map(node => stripPromptChipCaretZwsp(node.textContent || '')).join('');
            const links = findPromptWebLinks(text);
            let offset = 0;
            const existing = run.flatMap(node => {
                const start = offset;
                const text = stripPromptChipCaretZwsp(node.textContent || '');
                offset += text.length;
                return node instanceof HTMLAnchorElement ? [{ start, text, href: node.href }] : [];
            });
            if (JSON.stringify(existing) !== JSON.stringify(links)) {
                const start = getGenPromptOffsetAtRangePoint(root, parent, Array.from(parent.childNodes).indexOf(run[0]));
                updates.push({ start, end: start + text.length, links, unlink: existing.length > 0 });
            }
            run = [];
        };
        for (const node of Array.from(parent.childNodes)) {
            if (node.nodeType === Node.TEXT_NODE || node instanceof HTMLAnchorElement) {
                run.push(node);
            } else {
                flush();
                if (node instanceof HTMLElement && node.contentEditable !== 'false') visit(node);
            }
        }
        flush();
    };
    visit(root);
    if (!updates.length) return;
    // Browser editing commands preserve undo/redo; replacing text nodes discards typing history.
    const style = root.style as CSSStyleDeclaration & { webkitUserModify: string };
    const userModify = style.webkitUserModify;
    root.focus({ preventScroll: true });
    style.webkitUserModify = 'read-write';
    try {
        for (const update of updates.reverse()) {
            if (update.unlink) {
                setGenPromptSelectionInEditable(root, update.start, update.end);
                document.execCommand('unlink');
            }
            for (const link of update.links) {
                setGenPromptSelectionInEditable(root, update.start + link.start, update.start + link.start + link.text.length);
                document.execCommand('createLink', false, link.href);
            }
        }
        for (const anchor of root.querySelectorAll('a')) {
            anchor.dataset.promptUrl = 'true';
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            anchor.tabIndex = 0;
            anchor.draggable = false;
            anchor.title = tUi('打开链接');
        }
    } finally {
        style.webkitUserModify = userModify;
    }
    if (offsets && offsets.start >= 0) setGenPromptSelectionInEditable(root, offsets.start, offsets.end);
    else {
        selection?.removeAllRanges();
        if (active instanceof HTMLElement) active.focus({ preventScroll: true });
        if (document.activeElement === root) root.blur();
    }
}
