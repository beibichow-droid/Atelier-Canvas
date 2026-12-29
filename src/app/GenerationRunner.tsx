import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useGeneration } from '../hooks/useGeneration';
import type { GenerationBridgeApi, UseGenerationBridgeParams } from './generationBridgeTypes';
import type { GenerationDocumentSession } from './generation/generationDocumentSession';

export interface GenerationRunnerProps {
    params: UseGenerationBridgeParams;
    onReady: (api: GenerationBridgeApi) => void;
    document: GenerationDocumentSession;
}

/** 无 UI：挂载后运行 useGeneration，将 API 回传给 App 桥接层 */
export function GenerationRunner({ params, onReady, document }: GenerationRunnerProps) {
    const snapshot = useCallback(() => document.current().token, [document]);
    const token = useSyncExternalStore(document.subscribe, snapshot, snapshot);
    const isCanvasWriteCurrent = useMemo(() => () => document.current().ready && document.current().token === token, [document, token]);
    const api = useGeneration({ ...params, isCanvasWriteCurrent, documentSession: document });

    useEffect(() => {
        if (!isCanvasWriteCurrent()) return;
        onReady({
            generate: api.generate,
            runExpandImage: api.runExpandImage,
            runEditImage: api.runEditImage,
            generateChartBatch: api.generateChartBatch,
        });
    }, [api, onReady, isCanvasWriteCurrent]);

    return null;
}
