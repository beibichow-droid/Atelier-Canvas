import { useState, useMemo, useEffect, useCallback } from 'react';
import type { CanvasNode } from '../../../../types';
import type { ApiConfig } from '../../../../config/api.types';
import { getResolutionsForModel } from '../../../../config/api.constants';
import { prepareEraserModelSettings } from './prepareEditImageModelSettings';
import { resolveEditImageUiResolution } from '../utils/inputImageEditImageHelpers';
/** Eraser model draft only; tool visibility, mask pixels and task publication retain their owners. */
export function useEraserModelSettings(
    node: Pick<CanvasNode, 'id' | 'settings'>,
    updateNode: (id: string, updates: Partial<CanvasNode>) => void,
    eraserImageConfigList: ApiConfig[],
    isEraserToolOpen: boolean,
) {
    const [eraserModelId, setEraserModelId] = useState<string>("");
    const [eraserRatio, setEraserRatio] = useState<string>("Auto");
    const [eraserResolution, setEraserResolution] = useState<string>("Auto");
    const [eraserGptImageQuality, setEraserGptImageQuality] = useState<string>("high");
    const [eraserGenSettings, setEraserGenSettings] = useState<Record<string, unknown>>({});
    useEffect(() => {
        if (!isEraserToolOpen)
            return;
        if (eraserModelId)
            return;
        const prefer = eraserImageConfigList.find((c) => c.id === "nano-banana-2") ||
            eraserImageConfigList[0];
        if (!prefer?.id)
            return;
        setEraserModelId(prefer.id);
        const newSettings = prepareEraserModelSettings(prefer.id, node.settings || {}, false);
        updateNode(node.id, { settings: newSettings });
        setEraserGenSettings(newSettings);
        // 擦除默认智适应：比例锁定 Auto，不跟模型记忆里的固定比例
        setEraserRatio("Auto");
        setEraserResolution(resolveEditImageUiResolution(prefer.id, String(newSettings.gptImage2Resolution || newSettings.resolution || "")));
        const q = newSettings.gptImageQuality;
        if (typeof q === "string" && q)
            setEraserGptImageQuality(q);
    }, [
        isEraserToolOpen,
        eraserImageConfigList,
        eraserModelId,
        node.id,
        node.settings,
        updateNode,
    ]);
    useEffect(() => {
        if (!isEraserToolOpen)
            return;
        setEraserRatio("Auto");
    }, [isEraserToolOpen]);
    const eraserResolutionOptions = useMemo(() => getResolutionsForModel(eraserModelId), [eraserModelId]);
    const applyEraserModelSelection = useCallback((id: string) => {
        setEraserModelId(id);
        const newSettings = prepareEraserModelSettings(id, node.settings || {}, true);
        updateNode(node.id, { settings: newSettings });
        setEraserGenSettings(newSettings);
        setEraserRatio("Auto");
        setEraserResolution(resolveEditImageUiResolution(id, String(newSettings.gptImage2Resolution || newSettings.resolution || "")));
        const q = newSettings.gptImageQuality;
        if (typeof q === "string" && q)
            setEraserGptImageQuality(q);
    }, [node.id, node.settings, updateNode]);
    useEffect(() => {
        if (!isEraserToolOpen || !eraserModelId)
            return;
        const resOpts = eraserResolutionOptions;
        if (!resOpts.length) {
            if (eraserResolution)
                setEraserResolution("");
            return;
        }
        if (!resOpts.includes(eraserResolution)) {
            setEraserResolution(resolveEditImageUiResolution(eraserModelId, eraserResolution));
        }
    }, [
        isEraserToolOpen,
        eraserModelId,
        eraserResolutionOptions,
        eraserResolution,
    ]);
    return {
        eraserModelId,
        setEraserModelId,
        eraserRatio,
        setEraserRatio,
        eraserResolution,
        setEraserResolution,
        eraserGptImageQuality,
        setEraserGptImageQuality,
        eraserGenSettings,
        setEraserGenSettings,
        eraserResolutionOptions,
        applyEraserModelSelection,
    };
}
