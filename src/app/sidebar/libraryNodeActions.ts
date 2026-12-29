import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode, KlingSubject, RhAppLibraryItem } from '../../types';
import { createNode, getNodeDefaultSize } from '../../utils/nodeFactory';
import { isMinimaxH3RhWorkflowId } from '../../config/minimaxH3RunningHub';
import { showsKlingSubjectUiModel } from '../../config/api.constants';
import { syncMirroredCanvasSelectedNodeIds } from '../../utils/canvasSelectionGuard';

export type LibraryNodeBindings = {
    nodes: CanvasNode[];
    selectedNodeId: string | null;
    klingSubjectLibrary: KlingSubject[];
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    viewRef: MutableRefObject<{ x: number; y: number; zoom: number }>;
    canvasInnerViewport: { width: number; height: number };
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    toastSuccess: (message: string) => void;
    toastError: (message: string) => void;
};

/** Synchronous library-to-document actions; no visibility or panel-content state. */
export function createLibraryNodeActions(read: () => LibraryNodeBindings) {
    return {
        fillRhNode(item: RhAppLibraryItem) {
            const { nodes, selectedNodeId, updateNode, viewRef, canvasInnerViewport, generateId, setNodes, setSelectedNodeId, setSelectedNodeIds, selectedNodeIdsRef, toastSuccess } = read();
            const isWorkflow = (item.type || 'app') === 'workflow';
            const targetType = isWorkflow ? 'rh-comfy' : 'rh-app';
            const displayName = item.customName || item.webappName;
            const useOverseas = item.rhUseOverseas ?? isMinimaxH3RhWorkflowId(item.webappId);
            const selected = selectedNodeId
                ? nodes.find((n) => n.id === selectedNodeId && n.type === targetType)
                : undefined;
            const applyWorkflowSettings = (base: Record<string, unknown> | undefined) => ({
                ...base,
                workflowId: item.webappId,
                comfyEditableParams: item.comfyEditableParams,
                rhComfyParamValues: item.rhParamValues || {},
                comfyRawWorkflowJson: item.comfyRawWorkflowJson,
                rhUseOverseas: useOverseas,
                rhComfyUploadPreviews: item.rhComfyUploadPreviews || {},
            });
            const applyAppSettings = (base: Record<string, unknown> | undefined) => ({
                ...base,
                webappId: item.webappId,
                webappName: displayName,
                rhCovers: item.covers,
                nodeInfoListTemplate: item.nodeInfoListTemplate,
                rhParamValues: item.rhParamValues || {},
            });
            if (selected) {
                updateNode(selected.id, {
                    settings: isWorkflow
                        ? applyWorkflowSettings(selected.settings)
                        : applyAppSettings(selected.settings),
                });
                toastSuccess(`已将${isWorkflow ? '工作流' : '应用'} "${displayName}" 填充到节点`);
                return;
            }
            const currentView = viewRef.current;
            const z = currentView.zoom > 0 ? currentView.zoom : 1;
            const { w, h } = getNodeDefaultSize(targetType);
            const x = (canvasInnerViewport.width / 2 - currentView.x) / z - w / 2;
            const y = (canvasInnerViewport.height / 2 - currentView.y) / z - h / 2;
            const id = generateId();
            setNodes((prev) => {
                const newNode = createNode(
                    id,
                    targetType,
                    x,
                    y,
                    displayName,
                    isWorkflow ? applyWorkflowSettings({}) : applyAppSettings({}),
                    prev,
                );
                return [...prev, newNode];
            });
            setSelectedNodeId(id);
            setSelectedNodeIds(new Set([id]));
            selectedNodeIdsRef.current = new Set([id]);
            syncMirroredCanvasSelectedNodeIds(selectedNodeIdsRef.current);
            toastSuccess(`已创建 ${displayName}`);
        },
        sendKlingSubject(subjectId: string) {
            const { nodes, selectedNodeId, klingSubjectLibrary, updateNode, toastSuccess, toastError } = read();
            const matchSubjectNode = (n: { settings?: Record<string, unknown> }) =>
                showsKlingSubjectUiModel(String(n.settings?.model || ''));
            // 优先当前选中的可灵节点，否则取画布上任意可用节点
            const targetNode = selectedNodeId
                ? nodes.find((n) => n.id === selectedNodeId && matchSubjectNode(n))
                : nodes.find((n) => matchSubjectNode(n));
            
            if (targetNode) {
                const subject = klingSubjectLibrary.find(s => s.id === subjectId);
                if (subject) {
                    const subjects = (targetNode.settings?.klingSubjects as string[] || []);
                    const maxSubjects = 7;
                    if (subjects.length < maxSubjects && !subjects.includes(subjectId)) {
                        updateNode(targetNode.id, { 
                            settings: { ...targetNode.settings, klingSubjects: [...subjects, subjectId] } 
                        });
                        toastSuccess(`已将主体 "${subject.name}" 添加到节点`);
                    } else if (subjects.includes(subjectId)) {
                        toastError('该主体已添加到节点');
                    } else {
                        toastError(`最多只能添加 ${maxSubjects} 个主体`);
                    }
                }
            } else {
                toastError('请先选择一个可灵视频节点');
            }
        },
    };
}
