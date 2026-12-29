import type { CanvasNode, Connection, HistoryItem } from '../../types';

export interface ApiConfig {
    id: string;
    type: string;
    provider?: string;
    modelName?: string;
    key?: string;
    url?: string;
}

export interface GenerationParams {
    node: CanvasNode;
    prompt: string;
    currentModel: string;
    apiKey: string;
    baseUrl: string;
    ratio: string;
    resolution: string;
    refImages: string[];
    hasReferenceImage: boolean;
    isVideoGeneration: boolean;
    isMidjourney: boolean;
    isJimeng: boolean;
    isNanoBanana2: boolean;
    config: ApiConfig | undefined;
}

export interface GenerationCallbacks {
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    getConnectedImageForInput: (nodeId: string, inputType: string) => string | null;
    generateId: () => string;
    connections: Connection[];
    nodes: CanvasNode[];
}

export interface PollContext {
    taskId: string;
    nodeId: string;
    baseUrl: string;
    apiKey: string;
    currentModel: string;
    isMidjourney: boolean;
    isVideoGeneration: boolean;
    mjMode: string;
    callbacks: GenerationCallbacks;
}
