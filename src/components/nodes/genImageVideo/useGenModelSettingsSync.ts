import { useEffect, useLayoutEffect, useRef } from 'react';
import type { GenImageVideoNodeInlineProps } from './types/genImageVideoNodeTypes';
import { genModelSettingsPatch } from './genModelSettingsPatch';

type Options = Pick<GenImageVideoNodeInlineProps, 'node' | 'updateNode'> & { currentModel: string };
/** 模型兼容修正与全局参数事件；不持有菜单或生成任务状态。 */
export function useGenModelSettingsSync(options: Options) {
    const { node, updateNode, currentModel } = options;
    const committed = useRef(options);
    useLayoutEffect(() => { committed.current = options; });
    useEffect(() => {
        if ((node.settings as Record<string, unknown> | undefined)?._isSharedPreviewNode) return;
        const patch = genModelSettingsPatch(node, currentModel);
        if (patch) updateNode(node.id, { settings: { ...node.settings, ...patch } });
    }, [node.id, node.type, node.settings, currentModel, updateNode]);
    useEffect(() => {
        const onUpdate = (event: Event) => {
            const detail = (event as CustomEvent<{ modelId: string; settings: { resolution: string; ratio: string } }>).detail;
            const { node: latest, updateNode: write } = committed.current;
            if ((latest.settings as Record<string, unknown> | undefined)?._isSharedPreviewNode) return;
            const model = String(latest.settings?.model || (latest.type === 'gen-image' ? 'qwen-image-edit' : 'sora-2'));
            if (detail.modelId !== model) return;
            write(latest.id, { settings: { ...latest.settings, resolution: detail.settings.resolution, ratio: detail.settings.ratio } });
        };
        window.addEventListener('modelSettingsUpdated', onUpdate);
        return () => window.removeEventListener('modelSettingsUpdated', onUpdate);
    }, []);
}
