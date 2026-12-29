import type { ChatMessage } from '../../../types';

type Snapshot = Readonly<{ text: string; reply: ChatMessage | null; status: string }>;

/** Owned by one TextNode instance; subscribers are only its output and usage details. */
export function createTextNodeStream() {
    let snapshot: Snapshot = { text: '', reply: null, status: '' };
    const listeners = new Set<() => void>();
    const publish = (next: Snapshot) => {
        if (next.text === snapshot.text && next.reply === snapshot.reply && next.status === snapshot.status) return;
        snapshot = next;
        for (const listener of listeners) listener();
    };
    return {
        getSnapshot: () => snapshot,
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        setText(text: string) {
            publish({ ...snapshot, text, status: text.trim() ? '' : snapshot.status });
        },
        setStatus(status: string) { publish({ ...snapshot, status }); },
        setReply(reply: ChatMessage | null) { publish({ ...snapshot, reply }); },
    };
}
export type TextNodeStream = ReturnType<typeof createTextNodeStream>;
