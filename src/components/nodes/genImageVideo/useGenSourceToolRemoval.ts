import { useCallback, type MouseEvent } from 'react';
import type { CanvasNode, MultiAngleConfig } from '../../../types';
import type { LightingSettings } from '../../UI/LightControlPanel';
import { isPortraitTextureActive, normalizePortraitTextureSettings } from '../../../utils/portraitTexture';
import { isMoodAdjustActive, normalizeMoodAdjustSettings } from '../../../utils/moodAdjust';

type Options = {
    node: CanvasNode;
    nodes: CanvasNode[];
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
    setShowLightingPreview: (show: boolean) => void;
    setShowTextEditPreview: (show: boolean) => void;
    setShowMoveObjectPreview: (show: boolean) => void;
    setShowAnglePreview: (show: boolean) => void;
};

/** Tool configuration removal does not own or disconnect image edges. */
export function useGenSourceToolRemoval({ node, nodes, updateNode, setShowLightingPreview, setShowTextEditPreview, setShowMoveObjectPreview, setShowAnglePreview }: Options) {
    /** 缩略条上取消重打光：清 isActive，不断开图片连线（含上游 input/gen-image 与本节点自身） */
    const handleRemoveLighting = useCallback(
      (sourceNodeId: string, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const id = String(sourceNodeId || "").trim();
        if (!id) return;
        const sourceNode = nodes.find((n) => n.id === id);
        if (
          !sourceNode ||
          (sourceNode.type !== "input-image" && sourceNode.type !== "gen-image")
        ) {
          return;
        }
        const lighting = sourceNode.settings?.lighting as
          LightingSettings | undefined;
        if (!lighting?.isActive) return;
        updateNode(id, {
          settings: {
            ...sourceNode.settings,
            lighting: { ...lighting, isActive: false },
          },
        });
        setShowLightingPreview(false);
      },
      [nodes, updateNode, setShowLightingPreview],
    );

    /** 缩略条上取消文字编辑：清 textEditData，不断开图片连线 */
    const handleRemoveTextEdit = useCallback(
      (sourceNodeId: string, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const id = String(sourceNodeId || "").trim();
        if (!id) return;
        const sourceNode = nodes.find((n) => n.id === id);
        if (
          !sourceNode ||
          (sourceNode.type !== "input-image" && sourceNode.type !== "gen-image")
        ) {
          return;
        }
        if (!sourceNode.settings?.textEditData) return;
        const nextSettings = { ...sourceNode.settings };
        delete nextSettings.textEditData;
        updateNode(id, { settings: nextSettings });
        setShowTextEditPreview(false);
      },
      [nodes, updateNode, setShowTextEditPreview],
    );

    /** 缩略条上取消移动对象：清 moveObjectData，不断开图片连线 */
    const handleRemoveMoveObject = useCallback(
      (sourceNodeId: string, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const id = String(sourceNodeId || "").trim();
        if (!id) return;
        const sourceNode = nodes.find((n) => n.id === id);
        if (
          !sourceNode ||
          (sourceNode.type !== "input-image" && sourceNode.type !== "gen-image")
        ) {
          return;
        }
        if (!sourceNode.settings?.moveObjectData) return;
        const nextSettings = { ...sourceNode.settings };
        delete nextSettings.moveObjectData;
        updateNode(id, { settings: nextSettings });
        setShowMoveObjectPreview(false);
      },
      [nodes, updateNode, setShowMoveObjectPreview],
    );

    /** 缩略条上取消 3D 角度：清 isActive，不断开图片连线（含本节点自身角度） */
    const handleRemoveAngle = useCallback(
      (sourceNodeId: string, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const id = String(sourceNodeId || "").trim();
        if (!id) return;
        const sourceNode =
          id === node.id ? node : nodes.find((n) => n.id === id);
        if (
          !sourceNode ||
          (sourceNode.type !== "input-image" &&
            sourceNode.type !== "gen-image" &&
            sourceNode.type !== "gen-video")
        ) {
          return;
        }
        const multiAngle = sourceNode.settings?.multiAngle as
          MultiAngleConfig | undefined;
        if (!multiAngle?.isActive) return;
        updateNode(id, {
          settings: {
            ...sourceNode.settings,
            multiAngle: { ...multiAngle, isActive: false },
          },
        });
        setShowAnglePreview(false);
        window.dispatchEvent(
          new CustomEvent("multiAngleUpdated", { detail: { nodeId: id } }),
        );
      },
      [node, nodes, updateNode, setShowAnglePreview],
    );

    const handleRemovePortraitTexture = useCallback(
      (sourceNodeId: string, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const id = String(sourceNodeId || '').trim();
        if (!id) return;
        const sourceNode = id === node.id ? node : nodes.find((n) => n.id === id);
        if (
          !sourceNode ||
          (sourceNode.type !== 'input-image' && sourceNode.type !== 'gen-image')
        ) {
          return;
        }
        if (!isPortraitTextureActive(sourceNode.settings?.portraitTexture)) return;
        const current = normalizePortraitTextureSettings(sourceNode.settings?.portraitTexture);
        updateNode(id, {
          settings: {
            ...sourceNode.settings,
            portraitTexture: { ...current, isActive: false },
          },
        });
      },
      [node, nodes, updateNode],
    );

    const handleRemoveMoodAdjust = useCallback(
      (sourceNodeId: string, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const id = String(sourceNodeId || '').trim();
        if (!id) return;
        const sourceNode = id === node.id ? node : nodes.find((n) => n.id === id);
        if (
          !sourceNode ||
          (sourceNode.type !== 'input-image' && sourceNode.type !== 'gen-image')
        ) {
          return;
        }
        if (!isMoodAdjustActive(sourceNode.settings?.moodAdjust)) return;
        const current = normalizeMoodAdjustSettings(sourceNode.settings?.moodAdjust);
        updateNode(id, {
          settings: {
            ...sourceNode.settings,
            moodAdjust: { ...current, isActive: false },
          },
        });
      },
      [node, nodes, updateNode],
    );

    return { handleRemoveLighting, handleRemoveTextEdit, handleRemoveMoveObject, handleRemoveAngle, handleRemovePortraitTexture, handleRemoveMoodAdjust };
}
