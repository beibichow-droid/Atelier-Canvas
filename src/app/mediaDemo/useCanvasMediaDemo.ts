import { useCallback, useMemo } from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { buildDemoLightboxItem, collectDemoPlaylistFromNodes } from '../../utils/collectDemoPlaylist';

interface Options {
    nodes: CanvasNode[];
    groups: NodeGroup[];
    selectedNodeIds: Set<string>;
    setLightboxItem(item: LightboxItem): void;
    setLightboxOpen(open: boolean): void;
    toastError(message: string): unknown;
}
export function useCanvasMediaDemo({ nodes, groups, selectedNodeIds, setLightboxItem, setLightboxOpen, toastError }: Options) {
    const selectedDemoNodes = useMemo(() => nodes.filter(node => selectedNodeIds.has(node.id)), [nodes, selectedNodeIds]);
    const openDemoLightboxForNodes = useCallback(
        (demoNodes: CanvasNode[]) => {
            const item = buildDemoLightboxItem(demoNodes);
            if (!item) {
                toastError('当前选中没有可演示的图片或视频');
                return;
            }
            setLightboxItem(item);
            setLightboxOpen(true);
        },
        [setLightboxItem, setLightboxOpen, toastError],
    );

    const handleDemoSelected = useCallback((nodeIds?: string[]) => {
        const ids = nodeIds && new Set(nodeIds);
        openDemoLightboxForNodes(ids ? nodes.filter(node => ids.has(node.id)) : selectedDemoNodes);
    }, [nodes, selectedDemoNodes, openDemoLightboxForNodes]);

    const canDemoSelected = useMemo(() => {
        return collectDemoPlaylistFromNodes(selectedDemoNodes).length > 0;
    }, [selectedDemoNodes]);

    const handleDemoGroup = useCallback(
        (groupId: string) => {
            const group = groups.find((g) => g.id === groupId);
            if (!group || group.nodeIds.length === 0) {
                toastError('当前分组没有可演示的图片或视频');
                return;
            }
            const idSet = new Set(group.nodeIds);
            openDemoLightboxForNodes(nodes.filter((n) => idSet.has(n.id)));
        },
        [groups, nodes, openDemoLightboxForNodes, toastError],
    );


    return { handleDemoSelected, canDemoSelected, handleDemoGroup };
}
