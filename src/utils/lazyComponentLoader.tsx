/**
 * 懒加载组件加载器
 * 用于延迟加载非关键组件，减少初始内存占用
 */

import React, { Suspense, ComponentType, ReactNode } from 'react';

export interface LazyComponentOptions {
    fallback?: ReactNode;
    delay?: number;
}

/**
 * 创建懒加载组件
 */
export function createLazyComponent<P extends object>(
    importFn: () => Promise<{ default: ComponentType<P> }>,
    options: LazyComponentOptions = {},
) {
    const Component = React.lazy(importFn);
    const fallbackElement = options.fallback ?? <div>Loading...</div>;

    return function LazyWrapped(props: P) {
        const Lazy = Component as unknown as ComponentType<P>;
        return (
            <Suspense fallback={fallbackElement}>
                <Lazy {...props} />
            </Suspense>
        );
    };
}

/**
 * 预加载组件（在空闲时加载）
 */
export function preloadComponent(
    importFn: () => Promise<{ default: ComponentType<object> }>,
) {
    if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(() => {
            importFn().catch(() => {
                // 静默处理预加载失败
            });
        });
    } else {
        setTimeout(() => {
            importFn().catch(() => {
                // 静默处理预加载失败
            });
        }, 2000);
    }
}

/**
 * 批量预加载组件
 */
export function preloadComponents(
    importFns: Array<() => Promise<{ default: ComponentType<object> }>>,
) {
    importFns.forEach((importFn) => {
        preloadComponent(importFn);
    });
}
