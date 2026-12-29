import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { NodeGroupId } from './nodeGroupMap';
import type { NodeContentGroupProps } from './types';

type NodeGroupComponent = ComponentType<NodeContentGroupProps>;

let loadedCoreNodesGroup: NodeGroupComponent | null = null;
let coreNodesGroupPromise: Promise<{ default: NodeGroupComponent }> | null = null;

/** 预取并缓存 CoreNodesGroup；就绪后 NodeContent 可同步挂载，跳过首次 React.lazy Suspense 等待 */
export function loadCoreNodesGroup(): Promise<{ default: NodeGroupComponent }> {
    if (!coreNodesGroupPromise) {
        coreNodesGroupPromise = import('./CoreNodesGroup')
            .then((m) => {
                loadedCoreNodesGroup = m.CoreNodesGroup;
                return { default: m.CoreNodesGroup };
            })
            .catch((err) => {
                coreNodesGroupPromise = null;
                throw err;
            });
    }
    return coreNodesGroupPromise;
}

export function getLoadedNodeGroupComponent(groupId: NodeGroupId): NodeGroupComponent | null {
    if (groupId === 'core') return loadedCoreNodesGroup;
    return null;
}

export const LazyCoreNodesGroup = lazy(loadCoreNodesGroup);
export const LazyStoryboardNodesGroup = lazy(() =>
    import('./StoryboardNodesGroup').then((m) => ({ default: m.StoryboardNodesGroup })),
);
export const LazyLegacyGenNodesGroup = lazy(() =>
    import('./LegacyGenNodesGroup').then((m) => ({ default: m.LegacyGenNodesGroup })),
);
export const LazyMediaEditNodesGroup = lazy(() =>
    import('./MediaEditNodesGroup').then((m) => ({ default: m.MediaEditNodesGroup })),
);
export const LazyIntegrationNodesGroup = lazy(() =>
    import('./IntegrationNodesGroup').then((m) => ({ default: m.IntegrationNodesGroup })),
);

export const LAZY_NODE_GROUP_COMPONENTS: Record<
    NodeGroupId,
    LazyExoticComponent<NodeGroupComponent>
> = {
    core: LazyCoreNodesGroup,
    storyboard: LazyStoryboardNodesGroup,
    legacy: LazyLegacyGenNodesGroup,
    media: LazyMediaEditNodesGroup,
    tools: LazyIntegrationNodesGroup,
};
