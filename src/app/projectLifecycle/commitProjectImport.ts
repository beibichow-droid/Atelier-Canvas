import type { PreparedProjectImport } from './projectImportPreparation';
import type { CanvasDocumentPorts, ClearCanvasOptions } from './clearCanvasDocument';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { Dispatch, SetStateAction } from 'react';
import type { HistoryItem, ChatSession, ViewState } from '../../types';
import { guardProjectOpenWrite } from './projectOpenWriteGuard';
import { getDisplayProjectName } from '../../utils/helpers';
import { mergeImportedChatSessions } from './mergeImportedChatSessions';

export interface ProjectImportCommitPorts {
    document: GenerationDocumentSession;
    clear(options: ClearCanvasOptions): void;
    collections: CanvasDocumentPorts;
    commitView(view: ViewState): void;
    readView(): ViewState;
    setHistoryFromStorage: Dispatch<SetStateAction<HistoryItem[]>>;
    setChatSessions: Dispatch<SetStateAction<ChatSession[]>>;
    setName(name: string): void;
    dismissEmpty(): void;
}
/** Clear invalidates old writers and manager identity; publish the prepared snapshot without any await. */
export function commitProjectImport(data: PreparedProjectImport, ports: ProjectImportCommitPorts) {
    const view = data.view ?? ports.readView();
    ports.clear({ toastMessage: null, preserveDisplayResources: true });
    const lease = ports.document.lease();
    const keys = ['nodes', 'connections', 'groups', 'canvasTextBoxes', 'canvasDoodleStrokes'] as const;
    for (const key of keys) (ports.collections[key].ref as { current: unknown }).current = data[key];
    for (const key of keys) {
        // Each union member uses its corresponding value; keep the key/value pair together.
        const port = ports.collections[key] as { set: Dispatch<SetStateAction<any[]>> };
        guardProjectOpenWrite(port.set, lease.isCurrent)(data[key]);
    }
    ports.commitView(view);
    // Import is a storage snapshot, not a user deletion of the previous global history window.
    if (data.history) guardProjectOpenWrite(ports.setHistoryFromStorage, lease.isCurrent)(data.history);
    if (data.chatSessions) guardProjectOpenWrite(ports.setChatSessions, lease.isCurrent)(
        data.chatMode === 'merge' ? previous => mergeImportedChatSessions(previous, data.chatSessions!) : data.chatSessions,
    );
    if (data.projectName) ports.setName(getDisplayProjectName(data.projectName));
    ports.dismissEmpty();
}
