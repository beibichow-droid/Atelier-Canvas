import type { CanvasNode } from '../../../../types';
import type { DetectedRegion, SelectedRegion } from '../../../../types/textEdit';

export interface TextEditDraft {
  detectedRegions: DetectedRegion[];
  selectedRegions: SelectedRegion[];
  selectedLLMModel: string;
  platformGroup?: string;
}

/** Patch only owned fields: never copy an old settings snapshot over newer results. */
export function textEditDraftPatch(state: TextEditDraft): Partial<CanvasNode> {
  return { settings: {
    textEditState: state,
    ...(state.platformGroup !== undefined ? { textEditPlatformGroup: state.platformGroup } : {}),
  } };
}

/** Explicit undefined is the existing document merge protocol for removing fields. */
export function clearTextEditDraftPatch(previous: unknown, keepOpen = false): Partial<CanvasNode> {
  const state = (previous || {}) as Record<string, unknown>;
  return { settings: {
    textEditData: undefined,
    textEditToolActive: keepOpen ? true : undefined,
    textEditState: keepOpen ? {
      detectedRegions: [],
      selectedRegions: [],
      selectedLLMModel: typeof state.selectedLLMModel === 'string' ? state.selectedLLMModel : '',
      ...(typeof state.platformGroup === 'string' ? { platformGroup: state.platformGroup } : {}),
    } : undefined,
  } };
}
