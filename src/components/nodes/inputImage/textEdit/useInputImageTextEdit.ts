import { useCallback, useState } from 'react';
import type { CanvasNode } from '../../../../types';
import { clearTextEditDraftPatch, textEditDraftPatch, type TextEditDraft } from './textEditDraft';

/** Owns editor visibility and draft commands, not generation or downstream node creation. */
export function useInputImageTextEdit(
  node: Pick<CanvasNode, 'id' | 'settings'>,
  updateNode: (id: string, patch: Partial<CanvasNode>) => void,
) {
  const [isTextEditPanelOpen, setIsTextEditPanelOpen] = useState(false);
  const handleTextEditStateChange = useCallback((state: TextEditDraft) => {
    updateNode(node.id, textEditDraftPatch(state));
  }, [node.id, updateNode]);
  const clearTextEditSaved = useCallback((options?: { keepOpen?: boolean }) => {
    updateNode(node.id, clearTextEditDraftPatch(node.settings?.textEditState, options?.keepOpen));
    if (!options?.keepOpen) setIsTextEditPanelOpen(false);
  }, [node.id, node.settings?.textEditState, updateNode]);
  return { isTextEditPanelOpen, setIsTextEditPanelOpen, handleTextEditStateChange, clearTextEditSaved };
}
