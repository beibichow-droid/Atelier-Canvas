import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { GenerationBridgeApi, UseGenerationBridgeParams } from './generationBridgeTypes';
import { beginGenerationIdentity } from '../hooks/useGeneration/generationRunWrites';
import { CODEX_IMAGE_MODEL_ID, generateCodexImageForCanvas } from '../utils/codexCanvasGeneration';
import { createDeferredGenerationQueue } from './generation/deferredGenerationQueue';
import type { GenerationDocumentSession } from './generation/generationDocumentSession';

const LazyGenerationRunner = lazy(() =>
    import('./GenerationRunner').then((m) => ({ default: m.GenerationRunner })),
);

/**
 * 推迟加载 useGeneration 主模块，首屏 idle 后预拉取；
 * 用户提前点击生成时立即挂载并排队执行。
 */
export function useDeferredGeneration(params: UseGenerationBridgeParams, document: GenerationDocumentSession) {
    const [shouldMount, setShouldMount] = useState(false);

    const ensureMount = useCallback(() => {
        setShouldMount(true);
    }, []);

    const [queue] = useState(() => createDeferredGenerationQueue<GenerationBridgeApi>(document, ensureMount));
    const handleReady = useCallback((api: GenerationBridgeApi) => queue.ready(api), [queue]);
    useEffect(() => {
        const unsubscribe = document.subscribe(queue.cancelStale);
        return () => { unsubscribe(); queue.dispose(); };
    }, [document, queue]);

    useEffect(() => {
        let active = true;
        if (typeof requestIdleCallback === 'function') {
            const id = requestIdleCallback(() => { if (active) setShouldMount(true); }, { timeout: 4000 });
            return () => { active = false; if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id); };
        }
        const timer = window.setTimeout(() => setShouldMount(true), 2000);
        return () => clearTimeout(timer);
    }, []);

    const defer = useCallback(
        <T,>(run: (api: GenerationBridgeApi) => T) =>
            queue.run(run),
        [queue],
    );

    const generate = useCallback(
        (...args: Parameters<GenerationBridgeApi['generate']>) => {
            const node = args[0];
            const lease = document.lease();
            // Codex 不进主 generate() 适配器，但仍与主生成共用节点 epoch；写回走文档 updateNode，避免终态合并把进行中的节点写成结束。
            if (node?.type === 'gen-image' && node.settings?.model === CODEX_IMAGE_MODEL_ID) {
                const identity = beginGenerationIdentity(node.id, lease.isCurrent);
                return generateCodexImageForCanvas({
                    node,
                    updateNode: (id, patch) => { if (identity.isCurrent()) params.updateNode(id, patch); },
                    setHistory: params.setHistory,
                    generateId: params.generateId,
                    getConnectedInputImages: params.getConnectedInputImages,
                    getConnectedInputItems: params.getConnectedInputItems,
                });
            }
            lease.assertCurrent();
            return defer((api) => api.generate(...args));
        },
        [defer, document, params.updateNode, params.setHistory, params.generateId, params.getConnectedInputImages, params.getConnectedInputItems],
    );
    const runExpandImage = useCallback(
        (...args: Parameters<GenerationBridgeApi['runExpandImage']>) => {
            const lease = document.lease();
            lease.assertCurrent();
            return defer((api) => {
                lease.assertCurrent();
                return api.runExpandImage(...args);
            });
        },
        [defer, document],
    );
    const runEditImage = useCallback(
        (...args: Parameters<GenerationBridgeApi['runEditImage']>) => {
            const lease = document.lease();
            lease.assertCurrent();
            return defer((api) => {
                lease.assertCurrent();
                return api.runEditImage(...args);
            });
        },
        [defer, document],
    );
    const generateChartBatch = useCallback(
        (...args: Parameters<GenerationBridgeApi['generateChartBatch']>) => {
            const lease = document.lease();
            lease.assertCurrent();
            return defer((api) => {
                lease.assertCurrent();
                return api.generateChartBatch(...args);
            });
        },
        [defer, document],
    );

    const generationRunner = useMemo(() => {
        if (!shouldMount) return null;
        return (
            <Suspense fallback={null}>
                <LazyGenerationRunner params={params} onReady={handleReady} document={document} />
            </Suspense>
        );
    }, [shouldMount, params, handleReady, document]);

    return { generate, runExpandImage, runEditImage, generateChartBatch, generationRunner };
}
