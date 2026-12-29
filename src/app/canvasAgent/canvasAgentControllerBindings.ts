import type { RefObject } from 'react';
import type { CanvasNode, ViewState, HistoryItem } from '../../types';
import type { ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import type { ChatAgentImageAssetHint, resolveCanvasAgentInputImagePayload } from '../../utils/codexImageBridge';
import type { CanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';
import type { CanvasAgentPlatformGroupsCapability } from '../../utils/canvasAgentPlatformGroups';
import type { CreateCanvasAgentMutationRuntimeOptions } from './canvasAgentMutationRuntime';
import type { CanvasAgentRunGenerationRuntime } from './canvasAgentRunGenerationAction';
import type { CanvasAgentDirectorRuntime } from './canvasAgentDirectorActions';

interface RefValue<T> { current: T }

/** Application dependencies grouped by ownership, not propagated through the render tree. */
export interface CanvasAgentControllerBindings {
    background?: boolean;
    document: Pick<CreateCanvasAgentMutationRuntimeOptions,
        'nodesRef' | 'connectionsRef' | 'deferredNodeCommitQueuedRef' |
        'deferredConnectionCommitQueuedRef' | 'setNodes' | 'setConnections' | 'generateId'> & {
        deleteNodes: (ids: string[]) => boolean;
        preserveHistoryBeforeDeletion: (deleted: CanvasNode[], current: CanvasNode[]) => void;
        undoCanvas?: () => boolean;
        redoCanvas?: () => boolean;
    };
    viewport: {
        canvasRef: RefObject<HTMLElement>;
        viewRef: RefValue<ViewState>;
        commitView: (view: ViewState) => void;
        selectedNodeIdRef: RefValue<string | null>;
        selectNode: (id: string) => void;
        selectNodes: (ids: Set<string>) => void;
    };
    session: {
        preferencesRef: RefValue<ChatAgentGenPrefs>;
        platformGroupsRef: RefValue<CanvasAgentPlatformGroupsCapability>;
        redesignGateRef: RefValue<boolean>;
        forceNewRef: RefValue<boolean>;
        createdNodeIdsRef: RefValue<Set<string>>;
        layoutRef: RefValue<CanvasAgentAutoLayoutState>;
        imageAssetsRef: RefValue<ChatAgentImageAssetHint[]>;
        imageAssetCursorRef: Parameters<typeof resolveCanvasAgentInputImagePayload>[2];
    };
    production: {
        dispatchRef: RefValue<Set<string>>;
        historyRef: RefValue<HistoryItem[]>;
        generate: CanvasAgentRunGenerationRuntime['generate'];
        executeNode: CanvasAgentRunGenerationRuntime['executeNode'];
    };
    flushStateRef: RefValue<() => void>;
    director?: Omit<CanvasAgentDirectorRuntime, 'mutations' | 'getViewportCenter' | 'assertCurrent'>;
}
