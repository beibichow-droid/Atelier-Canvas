import { prepareEditImageModelSettings } from './prepareEditImageModelSettings';
import { useEffect } from "react";
import type { CanvasNode } from "../../../../types";
import type { ApiConfig } from "../../../../config/api.types";
import { resolveEditImageDefaultModelId, resolveEditImageUiResolution, resolveEditImageUiRatio } from "../utils/inputImageEditImageHelpers";

type Options = { isEditImageToolOpen: boolean; editImageModelId: string; editImageConfigList: ApiConfig[];
    node: CanvasNode; updateNode: (id: string, patch: Partial<CanvasNode>) => void;
    setEditImageModelId: (value: string) => void; setEditImageResolution: (value: string) => void;
    setEditImageRatio: (value: string) => void; editImageResolutionOptions: string[]; editImageResolution: string;
};
export function useEditImageModelDefaults({
    isEditImageToolOpen, editImageModelId, editImageConfigList, node, updateNode, setEditImageModelId,
    setEditImageResolution, setEditImageRatio, editImageResolutionOptions, editImageResolution
}: Options) {
  useEffect(() => {
    if (!isEditImageToolOpen) return;
    if (editImageModelId) return;
    const id = resolveEditImageDefaultModelId(editImageConfigList);
    if (!id) return;
    setEditImageModelId(id);
    const newSettings = prepareEditImageModelSettings(id, node.settings || {});
    updateNode(node.id, { settings: newSettings });
    setEditImageResolution(
      resolveEditImageUiResolution(
        id,
        String(newSettings.gptImage2Resolution || newSettings.resolution || ""),
      ),
    );
    setEditImageRatio(
      resolveEditImageUiRatio(
        id,
        String(newSettings.gptImage2AspectRatio || newSettings.ratio || ""),
      ),
    );
  }, [
    isEditImageToolOpen,
    editImageConfigList,
    editImageModelId,
    node.id,
    node.settings,
    updateNode,
  ]);

  useEffect(() => {
    if (!isEditImageToolOpen || !editImageModelId) return;
    const resOpts = editImageResolutionOptions;
    if (!resOpts.length) {
      if (editImageResolution) setEditImageResolution("");
      return;
    }
    if (!resOpts.includes(editImageResolution)) {
      setEditImageResolution(
        resolveEditImageUiResolution(editImageModelId, editImageResolution),
      );
    }
  }, [
    isEditImageToolOpen,
    editImageModelId,
    editImageResolutionOptions,
    editImageResolution,
  ]);


}
