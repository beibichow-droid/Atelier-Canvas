import type { GenerationNodeWrites, GenerationWriteGuard } from '../../app/generation/generationNodeWriteTypes';
import { requireCurrentGenerationDocument } from '../../app/generation/generationDocumentSession';
import { bumpNodeGenerationEpoch, clearPollingCancelledForNode, isCurrentNodeGenerationEpoch,
    recordTaskGenerationEpoch } from './generationTaskLifecycle';

/** 文档租约 + 节点 epoch。Codex 旁路没有 write controller，只拿这份身份闸门。 */
export function beginGenerationIdentity(sourceId: string, currentDocument: GenerationWriteGuard) {
    requireCurrentGenerationDocument(currentDocument, '启动生成');
    const generationEpoch = bumpNodeGenerationEpoch(sourceId);
    clearPollingCancelledForNode(sourceId);
    const isLatest = () => isCurrentNodeGenerationEpoch(sourceId, generationEpoch);
    return {
        generationEpoch,
        isLatest,
        isCurrent: () => currentDocument() && isLatest(),
        recordTask: (taskId: string) => recordTaskGenerationEpoch(taskId, generationEpoch),
    };
}

/** 主生成与分镜批量共享一次尝试身份，历史任务仍各自保留原 taskId。 */
export function beginGenerationRunWrites(sourceId: string, currentDocument: GenerationWriteGuard,
    bind: (guard: GenerationWriteGuard, sourceId: string, isLatest: () => boolean) => GenerationNodeWrites, targetIds: string[] = []) {
    const identity = beginGenerationIdentity(sourceId, currentDocument);
    const writes = bind(identity.isCurrent, sourceId, identity.isLatest);
    for (const id of targetIds) writes.claimTarget(id);
    return { ...writes, generationEpoch: identity.generationEpoch, recordTask: identity.recordTask };
}
