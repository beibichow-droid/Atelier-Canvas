/**
 * 复制纯文本到系统剪贴板。
 * Tauri WebView 里 navigator.clipboard.writeText 常失败或“成功但不写入”；
 * 必须先同步走 execCommand，否则 await 之后会丢掉用户手势，回退也会失败。
 */
export async function copyTextToClipboard(text: string, container?: HTMLElement): Promise<void> {
    const value = String(text ?? '');
    if (copyViaExecCommand(value, container)) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return;
    }
    throw new Error('copy failed');
}

function copyViaExecCommand(value: string, container?: HTMLElement): boolean {
    if (typeof document === 'undefined' || !document.body) return false;
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.width = '2em';
    ta.style.height = '2em';
    ta.style.padding = '0';
    ta.style.border = 'none';
    ta.style.outline = 'none';
    ta.style.boxShadow = 'none';
    ta.style.background = 'transparent';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    try {
        // Native modal dialogs make elements outside the dialog inert and unable to receive focus.
        (container || document.body).appendChild(ta);
        try {
            ta.focus({ preventScroll: true });
        } catch {
            ta.focus();
        }
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        ta.remove();
    }
}

/** 从 Markdown 代码块「复制」按钮取出未转义正文；不是该按钮则返回 null。 */
export function readMarkdownCodeBlockCopyText(target: EventTarget | null): string | null {
    const btn = (target as Element | null)?.closest?.('[data-chat-block-copy]');
    if (!btn) return null;
    const codeEl = btn.closest('.chat-md-code-card')?.querySelector('code');
    const text = codeEl?.textContent ?? '';
    return text.trim() ? text : null;
}

export function flashMarkdownCodeBlockCopied(target: EventTarget | null, ms = 1500): void {
    const btn = (target as Element | null)?.closest?.('[data-chat-block-copy]');
    const span = btn?.querySelector('span');
    if (!span) return;
    if (!span.dataset.copyLabel) span.dataset.copyLabel = span.textContent || '复制';
    span.textContent = '已复制';
    window.setTimeout(() => {
        span.textContent = span.dataset.copyLabel || '复制';
    }, ms);
}

/** 折叠或展开代码块。命中折叠按钮返回 true。 */
export function foldMarkdownCodeBlockFromEvent(target: EventTarget | null): boolean {
    const button = (target as Element | null)?.closest?.('[data-chat-block-fold]');
    const card = button?.closest('.chat-md-code-card');
    if (!button || !card) return false;
    const folded = card.classList.toggle('is-folded');
    button.setAttribute('aria-label', folded ? '展开代码' : '折叠代码');
    button.setAttribute('title', folded ? '展开代码' : '折叠代码');
    return true;
}

/** 复制代码块并闪「已复制」。命中复制按钮返回 true。 */
export function copyMarkdownCodeBlockFromEvent(target: EventTarget | null): boolean {
    const text = readMarkdownCodeBlockCopyText(target);
    if (!text) return false;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) sel.removeAllRanges();
    void copyTextToClipboard(text)
        .then(() => flashMarkdownCodeBlockCopied(target))
        .catch(() => undefined);
    return true;
}
