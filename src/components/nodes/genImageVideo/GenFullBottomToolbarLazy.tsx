import React, { useEffect, useState, type ComponentType } from 'react';
import type { GenFullToolbarApi } from './genFullToolbarApi';
import {
    GenFullBottomToolbarChrome,
    type GenFullBottomToolbarChromeProps,
} from './GenFullBottomToolbarChrome';

type ToolbarComponent = ComponentType<{ api: GenFullToolbarApi }>;

/**
 * 不用 React.lazy：即使 chunk 已在缓存里，lazy 首次 render 仍会 throw thenable，
 * 至少空一拍 Suspense fallback（壳期描边芯片 / 无比例图标），表现为「点开先闪图一再变图二」。
 * 模块级同步缓存：预取完成后，首次打开直接挂完整底栏。
 */
let ToolbarComp: ToolbarComponent | null = null;
let loadPromise: Promise<ToolbarComponent> | null = null;

function loadGenFullBottomToolbar(): Promise<ToolbarComponent> {
    if (!loadPromise) {
        loadPromise = import('./GenFullBottomToolbar').then((m) => {
            ToolbarComp = m.GenFullBottomToolbar;
            return m.GenFullBottomToolbar;
        });
    }
    return loadPromise;
}

/** 悬停 / 选中 / 空闲时预取底栏 chunk，避免首次打开提示词时解析掉帧 */
export function prefetchGenFullBottomToolbar(): void {
    void loadGenFullBottomToolbar();
}

export type GenFullBottomToolbarLazyProps = {
    api: GenFullToolbarApi;
    /** 与壳期占位同一套摘要，chunk 未就绪时继续显示文案而非空白 */
    chrome: GenFullBottomToolbarChromeProps;
};

/** full 模式或紧凑悬浮提示词展开时挂载；独立 chunk 减轻轻壳解析成本 */
export function GenFullBottomToolbarLazy({ api, chrome }: GenFullBottomToolbarLazyProps) {
    const [toolbar, setToolbar] = useState<ToolbarComponent | null>(() => ToolbarComp);

    useEffect(() => {
        if (ToolbarComp) {
            if (toolbar !== ToolbarComp) setToolbar(() => ToolbarComp);
            return;
        }
        let cancelled = false;
        void loadGenFullBottomToolbar().then((comp) => {
            if (!cancelled) setToolbar(() => comp);
        });
        return () => {
            cancelled = true;
        };
    }, [toolbar]);

    if (!toolbar) {
        return <GenFullBottomToolbarChrome {...chrome} />;
    }
    const Comp = toolbar;
    return <Comp api={api} />;
}

// 绘画/视频节点 chunk 一加载就并行拉底栏，用户点开时通常已同步就绪
prefetchGenFullBottomToolbar();
