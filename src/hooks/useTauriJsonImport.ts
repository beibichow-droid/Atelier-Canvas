/** JSON import adapter: acquire, prepare, then use the shared document commit boundary. */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Character } from '../types';
import type { GenerationDocumentSession } from '../app/generation/generationDocumentSession';
import { prepareProjectImport, type PreparedProjectImport } from '../app/projectLifecycle/projectImportPreparation';
import { createImportObjectUrlSession, type ImportObjectUrlSession } from '../app/projectLifecycle/importObjectUrlSession';
import { createProjectImportRequests, StaleProjectImport } from '../app/projectLifecycle/projectImportRequest';
import { readProjectJsonFile } from '../app/projectLifecycle/readProjectJsonFile';
import { guardProjectOpenWrite } from '../app/projectLifecycle/projectOpenWriteGuard';

interface UseTauriJsonImportParams {
    importDocument: { session: GenerationDocumentSession; commit(data: PreparedProjectImport): void };
    setCharacterLibrary?: Dispatch<SetStateAction<Character[]>>;
}
export const useTauriJsonImport = ({ importDocument, setCharacterLibrary }: UseTauriJsonImportParams) => {
    const requests = useMemo(() => createProjectImportRequests(importDocument.session), [importDocument.session]);
    const objectUrlsRef = useRef<ImportObjectUrlSession | null>(null);
    useEffect(() => () => { requests.cancel(); objectUrlsRef.current?.dispose(); }, [requests]);
    const importFromJsonFile = useCallback(async (onProgress?: (progress: number, message: string) => void) => {
        const request = requests.begin();
        objectUrlsRef.current?.dispose();
        const objectUrls = createImportObjectUrlSession();
        objectUrlsRef.current = objectUrls;
        const report = (progress: number, message: string) => { if (request.isCurrent()) onProgress?.(progress, message); };
        try {
            report(5, '打开文件选择器...');
            const data = await readProjectJsonFile();
            if (data === null) return null;
            request.assertCurrent();
            const prepared = await prepareProjectImport(data, {
                assertCurrent: request.assertCurrent, progress: report,
                hydrate: async value => {
                    const { containsBase64Media, hydrateProjectData } = await import('../utils/blobSerialization');
                    request.assertCurrent();
                    return containsBase64Media(value) ? (await hydrateProjectData(value, 10, objectUrls.create)).data : value;
                },
                // Preserve this route's complete history and existing node/media semantics.
                processNode: async node => node, restoreHistory: async history => history,
                keepAllHistory: () => true, historyLimit: Infinity,
                yieldMain: () => new Promise(resolve => setTimeout(resolve, 0)),
            });
            request.assertCurrent();
            report(95, '正在提交项目...');
            importDocument.commit({ ...prepared, chatMode: 'merge' });
            objectUrls.adopt();
            request.adoptCommittedDocument();
            if (prepared.characterLibrary && setCharacterLibrary) {
                guardProjectOpenWrite(setCharacterLibrary, request.isCurrent)(prepared.characterLibrary);
            }
            report(100, '导入完成！');
            return { success: true, nodeCount: prepared.nodes.length, connectionCount: prepared.connections.length, historyCount: prepared.history?.length ?? 0 };
        } catch (error) {
            if (error instanceof StaleProjectImport || !request.isCurrent()) return null;
            throw error;
        } finally {
            objectUrls.dispose();
            if (objectUrlsRef.current === objectUrls) objectUrlsRef.current = null;
        }
    }, [importDocument, requests, setCharacterLibrary]);
    return { importFromJsonFile, cancelJsonImport: useCallback(() => {
        requests.cancel();
        objectUrlsRef.current?.dispose();
    }, [requests]) };
};
