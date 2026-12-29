import { useEffect, useMemo, useRef, useState } from 'react';
import { useCanvasNodeQueryServices } from '../nodeServices/useCanvasNodeQueryServices';
import { useDeferredGeneration } from '../useDeferredGeneration';
import type { UseGenerationBridgeParams } from '../generationBridgeTypes';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { writeStudioCanvasBackground } from '../generation/canvasGenerationBackground';
import type { BackgroundGeneration } from './canvasAgentBackgroundDocument';

export type BackgroundGenerationPorts = Pick<UseGenerationBridgeParams, 'apiConfigs' | 'globalApiKey' | 'setHistory'>;
const generateId = () => crypto.randomUUID();
const ignoreNodeArrayWrite = () => {};

export function CanvasAgentBackgroundGeneration({ run, ports, done }: {
    run: BackgroundGeneration; ports: BackgroundGenerationPorts; done: () => void;
}) {
    const { nodes, connections, projectId } = run;
    const [document] = useState(() => {
        const session = createGenerationDocumentSession();
        session.commit(projectId, false);
        return session;
    });
    const nodesMap = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
    const queries = useCanvasNodeQueryServices({ nodesMap, connections, dataVersion: 0 });
    const { generate, generationRunner } = useDeferredGeneration({
        ...ports, nodes, nodesMap, connections, canvasBackground: false, backgroundProjectId: projectId,
        setNodes: ignoreNodeArrayWrite, updateNode: (id, patch) => { writeStudioCanvasBackground(projectId, id, patch); },
        getConnectedInputImages: queries.connections.getConnectedInputImages,
        getConnectedInputItems: queries.connections.getConnectedInputItems,
        getConnectedImageForInput: queries.connections.getConnectedImageForInput,
        generateId,
    }, document);
    const started = useRef(false);
    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void Promise.all(run.sources.map(async node => {
            try { await generate(node); }
            catch (error) {
                writeStudioCanvasBackground(projectId, node.id, { isGenerating: false, errorMsg: String(error) });
            }
        })).finally(done);
    }, [run, generate, projectId, done]);
    return generationRunner;
}
