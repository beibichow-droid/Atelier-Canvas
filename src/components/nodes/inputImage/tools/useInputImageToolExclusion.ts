import { useEffect } from 'react';
import { closeCompetingInputImageTools, type InputImageExclusiveTool, type InputImageToolClosePorts } from './inputImageToolPolicy';

export function useInputImageToolExclusion(active: Record<InputImageExclusiveTool, boolean>, ports: InputImageToolClosePorts) {
  // Deliberately trigger only when each source mode changes, matching the original effects.
  // Adding the ports object would repeatedly close panels on unrelated node renders.
  useEffect(() => {
    if (active.isEraserToolOpen) closeCompetingInputImageTools('isEraserToolOpen', ports);
  }, [active.isEraserToolOpen]);
  useEffect(() => {
    if (active.isAnnotationOpen) closeCompetingInputImageTools('isAnnotationOpen', ports);
  }, [active.isAnnotationOpen]);
  useEffect(() => {
    if (active.isMoveObjectPanelOpen) closeCompetingInputImageTools('isMoveObjectPanelOpen', ports);
  }, [active.isMoveObjectPanelOpen]);
  useEffect(() => {
    if (active.isTextEditPanelOpen) closeCompetingInputImageTools('isTextEditPanelOpen', ports);
  }, [active.isTextEditPanelOpen]);
}
