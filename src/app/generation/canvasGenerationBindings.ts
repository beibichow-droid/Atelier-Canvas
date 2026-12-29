import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import type { GenerationDocumentSession } from './generationDocumentSession';

export interface CanvasGenerationBindings {
    document: GenerationDocumentSession;
    nodesRef: { current: CanvasNode[] };
    dispatchRef: { current: Set<string> };
    preferencesRef: { current: ChatAgentGenPrefs };
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    generate: (node: CanvasNode) => unknown;
    noteStarted: (nodeId: string) => void;
    visual: (nodeId: string, active: boolean) => void;
    report: (...args: unknown[]) => void;
}
