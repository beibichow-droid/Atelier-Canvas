import type { RhAppLibraryItem } from '../../types';
import type { CanvasNodeContentRuntimeProps } from '../../components/nodes/CanvasNodeContentServices';
export type RhAppNodeSaveData = Parameters<NonNullable<CanvasNodeContentRuntimeProps['onSaveToRhLibrary']>>[0];
export type RhWorkflowNodeSaveData = Parameters<NonNullable<CanvasNodeContentRuntimeProps['onSaveWorkflowToLibrary']>>[0];

/** 同号应用与工作流独立更新；缺省 type 的历史条目仍视作应用。 */
export function upsertRhAppFromNode(previous: RhAppLibraryItem[], data: RhAppNodeSaveData, now: number): RhAppLibraryItem[] {
    const existing = previous.find((item) => item.type !== 'workflow' && item.webappId === data.webappId);
    const nextItem: RhAppLibraryItem = {
        id: existing?.id ?? `rh_app_${data.webappId}_${now}`,
        type: 'app',
        webappId: data.webappId,
        webappName: data.webappName,
        covers: data.covers || [],
        nodeInfoListTemplate: data.nodeInfoListTemplate,
        rhParamValues: data.rhParamValues || {},
        createdAt: existing?.createdAt ?? now,
    };
    if (existing) {
        return previous.map((item) => (item.type !== 'workflow' && item.webappId === data.webappId ? nextItem : item));
    }
    return [...previous, nextItem];
}

export function upsertRhWorkflowFromNode(previous: RhAppLibraryItem[], data: RhWorkflowNodeSaveData, now: number): RhAppLibraryItem[] {
    const existing = previous.find(
        (item) => item.type === 'workflow' && item.webappId === data.workflowId,
    );
    const nextItem: RhAppLibraryItem = {
        id: existing?.id ?? `rh_workflow_${data.workflowId}_${now}`,
        type: 'workflow',
        webappId: data.workflowId,
        webappName: data.customName || `工作流 ${data.workflowId}`,
        customName: data.customName,
        covers: data.covers || [],
        rhParamValues: data.rhComfyParamValues || {},
        comfyEditableParams: data.comfyEditableParams as RhAppLibraryItem['comfyEditableParams'],
        comfyRawWorkflowJson: data.comfyRawWorkflowJson,
        rhUseOverseas: data.rhUseOverseas,
        rhComfyUploadPreviews: data.rhComfyUploadPreviews,
        createdAt: existing?.createdAt ?? now,
    };
    if (existing) {
        return previous.map((item) =>
            item.type === 'workflow' && item.webappId === data.workflowId ? nextItem : item,
        );
    }
    return [...previous, nextItem];
}

