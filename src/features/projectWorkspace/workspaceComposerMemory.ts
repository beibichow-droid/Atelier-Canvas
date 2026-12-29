import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';

export type ComposerReference = { id: string; name: string; kind: string; hint: string };

type Pending = {
    text: string;
    files: ChatPanelAttachmentFile[];
    references: ComposerReference[];
};

const empty = (): Pending => ({ text: '', files: [], references: [] });
const pending = new Map<string, Pending>();

function keep(item: Pending): boolean {
    return !!item.text || item.files.length > 0 || item.references.length > 0;
}

function update(key: string, patch: Partial<Pending>): void {
    const next = { ...(pending.get(key) || empty()), ...patch };
    if (keep(next)) pending.set(key, next);
    else pending.delete(key);
}

export function readComposerPending(key: string): Pending {
    return pending.get(key) || empty();
}

export function writeComposerText(key: string, text: string): void {
    update(key, { text });
}

export function writeComposerFiles(key: string, files: ChatPanelAttachmentFile[]): void {
    update(key, { files });
}

export function writeComposerReferences(key: string, references: ComposerReference[]): void {
    update(key, { references });
}
