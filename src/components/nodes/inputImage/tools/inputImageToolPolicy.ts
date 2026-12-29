export interface InputImageToolClosePorts {
  setIsAnglePanelOpen(value: false): void;
  setIsLightPanelOpen(value: false): void;
  setIsPortraitTexturePanelOpen(value: false): void;
  setIsMoodAdjustPanelOpen(value: false): void;
  setIsMarkerMode(value: false): void;
  setIsTextEditPanelOpen(value: false): void;
  setIsMoveObjectPanelOpen(value: false): void;
  setIsCropSelectMode(value: false): void;
  setIsAnnotationOpen(value: false): void;
  setIsEraserToolOpen(value: false): void;
  setIsEraserPainting(value: false): void;
  setIsColorAdjustPanelOpen(value: false): void;
  setColorAdjustPreviewParams(value: null): void;
  setIsLutColorPanelOpen(value: false): void;
  setIsPanoramaPanelOpen(value: false): void;
}

// Preserve the existing asymmetric rules; these are not a new single-active-tool state machine.
export const INPUT_IMAGE_TOOL_CLOSE_RULES = {
  isEraserToolOpen: ['setIsAnglePanelOpen', 'setIsLightPanelOpen', 'setIsMoodAdjustPanelOpen', 'setIsMarkerMode', 'setIsTextEditPanelOpen', 'setIsMoveObjectPanelOpen', 'setIsCropSelectMode', 'setIsAnnotationOpen'],
  isAnnotationOpen: ['setIsAnglePanelOpen', 'setIsLightPanelOpen', 'setIsMoodAdjustPanelOpen', 'setIsMarkerMode', 'setIsTextEditPanelOpen', 'setIsMoveObjectPanelOpen', 'setIsCropSelectMode', 'setIsEraserToolOpen', 'setIsEraserPainting', 'setIsColorAdjustPanelOpen', 'setColorAdjustPreviewParams', 'setIsLutColorPanelOpen', 'setIsPanoramaPanelOpen'],
  isMoveObjectPanelOpen: ['setIsAnglePanelOpen', 'setIsLightPanelOpen', 'setIsMoodAdjustPanelOpen', 'setIsMarkerMode', 'setIsTextEditPanelOpen', 'setIsCropSelectMode', 'setIsEraserToolOpen', 'setIsEraserPainting', 'setIsColorAdjustPanelOpen', 'setColorAdjustPreviewParams', 'setIsLutColorPanelOpen', 'setIsPanoramaPanelOpen', 'setIsAnnotationOpen'],
  isTextEditPanelOpen: ['setIsAnglePanelOpen', 'setIsLightPanelOpen', 'setIsMoodAdjustPanelOpen', 'setIsMarkerMode', 'setIsMoveObjectPanelOpen', 'setIsCropSelectMode', 'setIsEraserToolOpen', 'setIsEraserPainting', 'setIsColorAdjustPanelOpen', 'setColorAdjustPreviewParams', 'setIsLutColorPanelOpen', 'setIsPanoramaPanelOpen', 'setIsAnnotationOpen'],
} as const satisfies Record<string, readonly (keyof InputImageToolClosePorts)[]>;
export type InputImageExclusiveTool = keyof typeof INPUT_IMAGE_TOOL_CLOSE_RULES;

export function closeCompetingInputImageTools(tool: InputImageExclusiveTool, ports: InputImageToolClosePorts) {
  for (const command of INPUT_IMAGE_TOOL_CLOSE_RULES[tool]) {
    if (command === 'setColorAdjustPreviewParams') ports[command](null);
    else ports[command](false);
  }
}
