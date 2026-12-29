import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export class StaleProjectImport extends Error {}
export const IMPORT_CANCELLED_MESSAGE = '操作已取消';
/** 取消/切项目不是资源失败，不能回退到下一条拷贝或 Blob 路径。 */
export function isProjectImportAborted(error: unknown): boolean {
    return error instanceof StaleProjectImport
        || (error instanceof Error && error.message === IMPORT_CANCELLED_MESSAGE);
}
/** Request identity and document identity are independent (including null → null replacement). */
export function createProjectImportRequests(document?: GenerationDocumentSession) {
    let revision = 0;
    return {
        cancel() { revision++; },
        begin() {
            const own = ++revision;
            let lease = document?.lease();
            const isCurrent = () => own === revision && (!lease || lease.isCurrent());
            return {
                isCurrent,
                assertCurrent() { if (!isCurrent()) throw new StaleProjectImport('项目导入已失效'); },
                // Only call immediately after our synchronous document replacement.
                adoptCommittedDocument() { if (own === revision) lease = document?.lease(); },
            };
        },
    };
}

