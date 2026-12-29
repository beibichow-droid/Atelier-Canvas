import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import { useDeferredGeneration } from '../../app/useDeferredGeneration';
import { createGenerationDocumentSession } from '../../app/generation/generationDocumentSession';

const nodes: CanvasNode[] = [], nodesMap = new Map<string, CanvasNode>();
export function usePhotoCraftGeneration(apiConfigs: ApiConfig[], globalApiKey: string, setHistory: Dispatch<SetStateAction<HistoryItem[]>>) {
    const [document] = useState(() => createGenerationDocumentSession());
    useEffect(() => { document.activate(); return () => document.dispose(); }, [document]);
    const generation = useDeferredGeneration({ apiConfigs, globalApiKey, setHistory, nodes, nodesMap, connections: [],
        setNodes: () => {}, updateNode: () => {}, getConnectedInputImages: () => [], getConnectedImageForInput: () => null,
        generateId: () => crypto.randomUUID(), canvasBackground: false }, document);
    return { ...generation, document };
}
