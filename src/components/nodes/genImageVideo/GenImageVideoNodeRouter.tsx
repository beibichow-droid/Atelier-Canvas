import React, { useEffect, useState, type ComponentType } from 'react';
import type { GenImageVideoNodeInlineProps } from '../GenImageVideoNodeInline';
import { isCompactGenNode } from './isCompactGenNode';

type GenNodeEntryComponent = ComponentType<GenImageVideoNodeInlineProps>;

/**
 * 不用 React.lazy：即使 chunk 已在预热缓存里，lazy 首次 render 仍会 throw thenable，
 * 触发 Suspense 空等一拍。与 GenFullBottomToolbarLazy 对齐，使用模块级同步缓存，
 * 预热完成后轻壳 → 完整壳可在同一帧同步挂载，避免首击弹出提示词卡顿。
 */
let CompactGenComp: GenNodeEntryComponent | null = null;
let FullGenComp: GenNodeEntryComponent | null = null;
let compactGenPromise: Promise<GenNodeEntryComponent> | null = null;
let fullGenPromise: Promise<GenNodeEntryComponent> | null = null;

function loadCompactGen(): Promise<GenNodeEntryComponent> {
    if (!compactGenPromise) {
        compactGenPromise = import('./GenCompactImageVideoNodeEntry')
            .then((m) => {
                CompactGenComp = m.GenCompactImageVideoNodeEntry;
                return m.GenCompactImageVideoNodeEntry;
            })
            .catch((err) => {
                compactGenPromise = null;
                throw err;
            });
    }
    return compactGenPromise;
}

function loadFullGen(): Promise<GenNodeEntryComponent> {
    if (!fullGenPromise) {
        fullGenPromise = import('./GenFullImageVideoNodeEntry')
            .then((m) => {
                FullGenComp = m.GenFullImageVideoNodeEntry;
                return m.GenFullImageVideoNodeEntry;
            })
            .catch((err) => {
                fullGenPromise = null;
                throw err;
            });
    }
    return fullGenPromise;
}

/** 悬停/点按/画布空闲时并行预取完整壳 + 底栏 chunk，打破主 chunk → 底栏串行瀑布流 */
export function preloadGenImageVideoNodeChunks(): void {
    void loadCompactGen().catch(() => {});
    void loadFullGen().catch(() => {});
    void import('./GenFullBottomToolbarLazy')
        .then((m) => m.prefetchGenFullBottomToolbar())
        .catch(() => {});
}

/** 测试/诊断：当前紧凑壳是否已同步就绪 */
export function isCompactGenNodeChunkReady(): boolean {
    return CompactGenComp !== null;
}

type GenImageVideoNodeRouterProps = GenImageVideoNodeInlineProps;

export function GenImageVideoNodeRouter(props: GenImageVideoNodeRouterProps) {
    const isCompact = isCompactGenNode(props.node);
    const cachedComp = isCompact ? CompactGenComp : FullGenComp;
    const [loadedComp, setLoadedComp] = useState<GenNodeEntryComponent | null>(() => cachedComp);

    useEffect(() => {
        if (cachedComp) {
            if (loadedComp !== cachedComp) setLoadedComp(() => cachedComp);
            return;
        }
        let cancelled = false;
        const loader = isCompact ? loadCompactGen : loadFullGen;
        void loader()
            .then((comp) => {
                if (!cancelled) setLoadedComp(() => comp);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [isCompact, cachedComp, loadedComp]);

    const Comp = cachedComp ?? loadedComp;
    if (!Comp) return null;
    return <Comp {...props} />;
}
