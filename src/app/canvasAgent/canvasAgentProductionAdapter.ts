import type { CanvasNode } from '../../types';
import type { CanvasAgentControllerBindings } from './canvasAgentControllerBindings';
import type { CanvasAgentMutationRuntime } from './canvasAgentActionRuntime';
import type { CanvasAgentRunGenerationRuntime } from './canvasAgentRunGenerationAction';
import { markCanvasAgentNodeGenerating } from './canvasAgentGenerationDispatch';
import { applyAgentPromptToGenNodeEditor } from '../../utils/genNodePromptContentEditable';
import { mergeChatAgentGenPrefsIntoSettings } from '../../utils/chatAgentGenPrefs';
import { hasProductionJobDispatcher, tryEnqueueActiveProductionGeneration } from '../../stores/productionJobQueueStore';
import { isHistoryItemActivelyGenerating, resolveHistoryRuntimeNodeId } from '../../utils/historyTaskLifecycle';
import { noteCanvasGenerationStarted } from '../../utils/projectOpenGenerationReconcile';
import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';

/** 3D 节点可单独使用连入的参考图，输入校验由 3D 生成流程负责。 */
export function resolveAgentGenerateNode(
    node: CanvasNode,
    liveNodes: CanvasNode[],
): (CanvasNode & { prompt: string }) | null {
    const live = liveNodes.find((item) => item.id === node.id);
    const prompt = String(node.prompt || live?.prompt || '').trim();
    if (node.type !== 'gen-3d' && prompt.length < 8) return null;
    return { ...(live || node), prompt };
}

/** Shared queue/visual adapter for create, series and run commands. */
export function createCanvasAgentProductionAdapter(
    bindings: CanvasAgentControllerBindings,
    mutations: CanvasAgentMutationRuntime,
    assertCurrent?: () => void,
    preserveGenerationSettings = false,
): CanvasAgentRunGenerationRuntime {
    const { production, session } = bindings;
    const generateOnCanvas = (node: CanvasNode) => {
        assertCurrent?.();
        const ready = resolveAgentGenerateNode(node, mutations.getNodes());
        if (!ready) return undefined;
        mutations.commitNodes((previous) =>
            previous.map((item) => (item.id === ready.id ? { ...item, prompt: ready.prompt } : item)),
        );
        bindings.flushStateRef.current();
        if (!bindings.background) applyAgentPromptToGenNodeEditor(ready.id, ready.prompt);
        return production.generate(ready);
    };
    return {
        mutations,
        hasActiveDispatch: (id) => production.dispatchRef.current.has(id),
        hasActiveHistoryTask: (id) => production.historyRef.current.some(
            (item) => resolveHistoryRuntimeNodeId(item) === id && item.status === 'generating' && isHistoryItemActivelyGenerating(item),
        ),
        tryEnqueue: (nodeId) => { assertCurrent?.(); return tryEnqueueActiveProductionGeneration({ nodeId,
            ...(preserveGenerationSettings ? { preserveGenerationSettings: true } : {}) }); },
        hasQueueDispatcher: bindings.background ? () => false : hasProductionJobDispatcher,
        addActiveDispatch: (id) => { production.dispatchRef.current.add(id); },
        removeActiveDispatch: (id) => { production.dispatchRef.current.delete(id); },
        noteGenerationStarted: noteCanvasGenerationStarted,
        setGeneratingVisual: bindings.background ? () => {} : setNodeGeneratingVisual,
        markNodeGenerating: (id) => markCanvasAgentNodeGenerating(mutations, id),
        scheduleDelay: (callback, delayMs) => { globalThis.setTimeout(callback, delayMs); },
        mergeGenerationPreferences: (settings) => mergeChatAgentGenPrefsIntoSettings(settings, session.preferencesRef.current),
        generate: generateOnCanvas,
        executeNode: (id) => { assertCurrent?.(); return production.executeNode(id); },
        assertCurrent,
        warn: (...args) => console.warn(...args),
        error: (...args) => console.error(...args),
    };
}
