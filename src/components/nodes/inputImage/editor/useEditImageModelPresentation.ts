import { useMemo } from 'react';
import type { ApiConfig } from '../../../../config/api.types';
import { getRatiosForModel, getResolutionsForModel, getModelProviderDisplayLabel } from '../../../../config/api.constants';
import { isGptImage2OfficialSizeUiModel } from '../../../../utils/gptImage2OfficialSize';
import { useDropdownScrollToSelected } from '../../../../hooks/useDropdownScrollToSelected';
import { measureDropdownMenuMinWidth } from '../../../../utils/dropdownScrollToSelected';
import { estimateGenImageToolbarReservedPx } from '../../../../utils/genImageToolbarLayout';
import { shouldShowGatewayKeyPicker } from '../../../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../../../hooks/usePlatformGroupTokens';
import { EDIT_IMAGE_RATIO_OPTIONS } from './editImageDomain';

type Options = {
  nodeId: string; editImageModelId: string; editImageRatio: string; editImageResolution: string;
  editImageConfigList: ApiConfig[]; activeDropdown: { nodeId: string; type: string } | null;
  globalBaseUrl: string; editImageGlobalOssEnabled: boolean; editImageOssConfigured: boolean;
};
/** Presentation only: no document writes or node collection dependencies. */
export function useEditImageModelPresentation({ nodeId, editImageModelId, editImageRatio, editImageResolution, editImageConfigList, activeDropdown, globalBaseUrl, editImageGlobalOssEnabled, editImageOssConfigured }: Options) {
  const editImageRatioOptions = useMemo(() => {
    const opts = getRatiosForModel(editImageModelId);
    return opts?.length ? opts : [...EDIT_IMAGE_RATIO_OPTIONS];
  }, [editImageModelId]);

  const editImageResolutionOptions = useMemo(
    () => getResolutionsForModel(editImageModelId),
    [editImageModelId],
  );

  const editImageActiveNodeId = `${nodeId}-edit`;
  const isEditImageGpt2SizeToolbar =
    isGptImage2OfficialSizeUiModel(editImageModelId);
  const isEditImageToolbarCompact = isEditImageGpt2SizeToolbar;

  const editImageModelMenuRef = useDropdownScrollToSelected(
    activeDropdown?.nodeId === editImageActiveNodeId &&
      activeDropdown?.type === "edit-image-model",
    editImageModelId,
  );

  const isEditImageModelDropdownOpen =
    activeDropdown?.nodeId === editImageActiveNodeId &&
    activeDropdown?.type === "edit-image-model";
  const isEditImageGpt2FmtDropdownOpen =
    activeDropdown?.nodeId === editImageActiveNodeId &&
    activeDropdown?.type === "edit-gpt2_fmt";
  const editImageModelConfig = useMemo(
    () => editImageConfigList.find((c) => c.id === editImageModelId),
    [editImageConfigList, editImageModelId],
  );
  const editImageModelDropdownKeys = useMemo(
    () => editImageConfigList.map((c) => c.id),
    [editImageConfigList],
  );
  const editImageModelDropdownMenuWidth = useMemo(
    () =>
      measureDropdownMenuMinWidth(
        editImageConfigList.map((c) =>
          getModelProviderDisplayLabel(c.provider ?? c.modelName ?? c.id),
        ),
      ),
    [editImageConfigList],
  );
  useOpenRouterSendPlatform();
  const showEditImageThirdPartyPlatformUi =
    !!editImageModelConfig &&
    shouldShowGatewayKeyPicker(editImageModelConfig, globalBaseUrl);

  const editImageGpt2CustomToolbarReservedPx = useMemo(() => {
    if (!isEditImageToolbarCompact) return 0;
    const paramLabels = [editImageRatio, editImageResolution]
      .map((v) => String(v || "").trim())
      .filter(Boolean);
    return estimateGenImageToolbarReservedPx({
      paramLabels,
      ossCheckboxPx:
        !editImageGlobalOssEnabled && editImageOssConfigured ? 18 : 0,
    });
  }, [isEditImageToolbarCompact, editImageRatio, editImageResolution, editImageGlobalOssEnabled, editImageOssConfigured]);

  return {
    editImageRatioOptions, editImageResolutionOptions, editImageActiveNodeId,
    isEditImageGpt2SizeToolbar, isEditImageToolbarCompact, editImageModelMenuRef,
    isEditImageModelDropdownOpen,
    isEditImageGpt2FmtDropdownOpen, editImageModelConfig, editImageModelDropdownKeys,
    editImageModelDropdownMenuWidth, showEditImageThirdPartyPlatformUi, editImageGpt2CustomToolbarReservedPx,
  };
}
