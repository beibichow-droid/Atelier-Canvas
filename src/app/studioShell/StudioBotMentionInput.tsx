import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { extractGenNodePromptFromContentEditable } from '../../utils/genNodePromptContentEditable';
import { getCursorOffsetInGenPromptEditable, getPlainTextOffsetBeforeElement, readGenPromptSelectionOffsets, setGenPromptSelectionInEditable } from '../../utils/promptEditableCursor';
import { findChipToRemoveOnDeleteKey } from '../../utils/promptChipCaret';
import { BotAvatar } from './StudioBotAvatar';
import type { BotProfile } from './studioBots';

export function botMentionParts(text: string, members: BotProfile[]) {
    const names = [...members].sort((a, b) => b.name.length - a.name.length);
    const parts: Array<{ text: string; bot?: BotProfile; start: number }> = [];
    if (!names.length) return [{ text, start: 0 }];
    const re = new RegExp(`@(${names.map(bot => bot.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=$|[\\s，。,:：;；!！?？@])`, 'gi');
    let offset = 0;
    for (const match of text.matchAll(re)) {
        if (match.index! > offset) parts.push({ text: text.slice(offset, match.index), start: offset });
        parts.push({ text: match[0], start: match.index!, bot: names.find(bot => bot.name.toLocaleLowerCase() === match[1].toLocaleLowerCase()) });
        offset = match.index! + match[0].length;
    }
    if (offset < text.length) parts.push({ text: text.slice(offset), start: offset });
    return parts;
}

export function activeBotMention(text: string, cursor: number, members: BotProfile[]) {
    const prefix = text.slice(0, cursor), start = prefix.lastIndexOf('@');
    if (start < 0) return null;
    // A completed name is an atomic recipient; following prose never keeps its menu open.
    if (botMentionParts(text, members).some(part => part.bot && part.start === start && cursor >= start + part.text.length)) return null;
    const query = prefix.slice(start + 1);
    if (query.includes('\n') || query && !members.some(bot => bot.name.toLocaleLowerCase().startsWith(query.toLocaleLowerCase()))) return null;
    return { start, end: cursor, query };
}

export function StudioBotMentionInput({ value, members, editorRef, placeholder, onChange, onInspect, onBlur, onKeyDown, onCompositionStart, onCompositionEnd }: {
    value: string; members: BotProfile[]; editorRef: RefObject<HTMLDivElement>; placeholder: string;
    onChange: (text: string, cursor: number, composing?: boolean) => void; onInspect: (text: string, cursor: number) => void; onBlur: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void; onCompositionStart: () => void; onCompositionEnd: (event: React.CompositionEvent<HTMLDivElement>) => void;
}) {
    const composing = useRef(false);
    useLayoutEffect(() => {
        const el = editorRef.current; if (!el || composing.current) return;
        const parts = botMentionParts(value, members), tokens = parts.filter(part => part.bot);
        if (extractGenNodePromptFromContentEditable(el) === value && JSON.stringify([...el.querySelectorAll<HTMLElement>('[data-prompt-connector]')].map(chip => chip.dataset.connectorRaw)) === JSON.stringify(tokens.map(part => part.text))) return;
        const requested = el.dataset.botCursor; delete el.dataset.botCursor;
        const selection = requested !== undefined ? { start: Number(requested), end: Number(requested) } : document.activeElement === el ? readGenPromptSelectionOffsets(el) : null;
        const fragment = document.createDocumentFragment();
        for (const part of parts) {
            if (!part.bot) { fragment.append(document.createTextNode(part.text)); continue; }
            const chip = document.createElement('span');
            chip.contentEditable = 'false'; chip.className = 'studio-bot-mention-chip';
            chip.dataset.promptConnector = part.bot.id; chip.dataset.connectorRaw = part.text;
            chip.title = `${part.bot.name} · ${part.bot.role}`;
            chip.innerHTML = renderToStaticMarkup(<BotAvatar look={part.bot.avatar} size={21} />, { identifierPrefix: `bot-mention-${part.bot.id}-${part.start}-` });
            chip.append(document.createTextNode(part.bot.name)); fragment.append(chip);
        }
        if (value.endsWith('\n')) fragment.append(document.createTextNode('\u200b'));
        el.replaceChildren(fragment);
        if (selection) setGenPromptSelectionInEditable(el, selection.start, selection.end);
    }, [value, members, editorRef]);
    const sync = () => { const el = editorRef.current!; onChange(extractGenNodePromptFromContentEditable(el), getCursorOffsetInGenPromptEditable(el), composing.current); };
    const insert = (text: string) => {
        const el = editorRef.current!, current = extractGenNodePromptFromContentEditable(el), selection = readGenPromptSelectionOffsets(el);
        const start = selection.start < 0 ? current.length : selection.start, end = selection.end < 0 ? start : selection.end;
        const cursor = start + text.length;
        el.dataset.botCursor = String(cursor);
        onChange(current.slice(0, start) + text + current.slice(end), cursor);
    };
    return <div ref={editorRef} role="textbox" aria-multiline="true" aria-label="Bot 任务输入" className="studio-bot-mention-input" contentEditable suppressContentEditableWarning data-placeholder={placeholder}
        onInput={sync} onClick={() => onInspect(extractGenNodePromptFromContentEditable(editorRef.current!), getCursorOffsetInGenPromptEditable(editorRef.current!))} onBlur={onBlur}
        onCompositionStart={() => { composing.current = true; onCompositionStart(); }} onCompositionEnd={event => { composing.current = false; onCompositionEnd(event); sync(); }}
        onPaste={event => { if (event.defaultPrevented) return; event.preventDefault(); insert(event.clipboardData.getData('text/plain')); }}
        onCopy={event => { const selection = readGenPromptSelectionOffsets(editorRef.current!); if (selection.start >= 0 && selection.end > selection.start) { event.preventDefault(); event.clipboardData.setData('text/plain', value.slice(selection.start, selection.end)); } }}
        onCut={event => { const selection = readGenPromptSelectionOffsets(editorRef.current!); if (selection.start >= 0 && selection.end > selection.start) { event.preventDefault(); event.clipboardData.setData('text/plain', value.slice(selection.start, selection.end)); insert(''); } }}
        onKeyDown={event => {
            onKeyDown(event); if (event.defaultPrevented || event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') { event.preventDefault(); insert('\n'); }
            if (event.key === 'Backspace' || event.key === 'Delete') {
                const el = editorRef.current!, chip = findChipToRemoveOnDeleteKey(el, event.key);
                if (!chip) return;
                const start = getPlainTextOffsetBeforeElement(el, chip)!;
                event.preventDefault(); chip.remove(); onChange(extractGenNodePromptFromContentEditable(el), start);
                requestAnimationFrame(() => setGenPromptSelectionInEditable(el, start, start));
            }
        }} />;
}
