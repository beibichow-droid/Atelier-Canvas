import { useEffect } from 'react';
import type { CanvasNode } from '../../../../types';

/** Compatibility bridge: these flags keep the full shell mounted while tools own it. */
export function useInputImageToolShell(node: CanvasNode, updateNode: (id: string, patch: Partial<CanvasNode>) => void,
  { isEditImageToolOpen, isEraserToolOpen, isErasing, isTextEditPanelOpen, isLightPanelOpen }: {
    isEditImageToolOpen: boolean; isEraserToolOpen: boolean; isErasing: boolean; isTextEditPanelOpen: boolean;
    isLightPanelOpen: boolean;
  }) {
  // 【画布内改图】同步编辑态到外层节点壳：隐藏选中框、删除 X、左右连线 +，并禁用拖拽干扰
  useEffect(() => {
    const sett = (node.settings || {}) as Record<string, unknown>;
    const isOn = Boolean(sett.editImageToolActive);
    if (isEditImageToolOpen && !isOn) {
      updateNode(node.id, {
        settings: {
          ...node.settings,
          editImageToolActive: true,
          suppressHoverUi: true,
          editImagePromptExpanded: false,
        },
      });
    } else if (!isEditImageToolOpen && isOn) {
      updateNode(node.id, {
        settings: {
          editImageToolActive: undefined,
          suppressHoverUi: undefined,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditImageToolOpen, node.id]);

  // 【橡皮擦】同步编辑态到 settings，避免轻壳卸载侧栏
  // 发送后工具收起但仍在回图：保持 eraserToolActive，防止升/降壳把源图闪成「选择文件」
  useEffect(() => {
    const sett = (node.settings || {}) as Record<string, unknown>;
    const isOn = Boolean(sett.eraserToolActive);
    const keep = isEraserToolOpen || isErasing;
    if (keep && !isOn) {
      updateNode(node.id, {
        settings: {
          ...node.settings,
          eraserToolActive: true,
          suppressHoverUi: true,
        },
      });
    } else if (!keep && isOn) {
      updateNode(node.id, {
        settings: {
          ...node.settings,
          eraserToolActive: undefined,
          suppressHoverUi: undefined,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEraserToolOpen, isErasing, node.id]);

  // 【文字编辑】同步编辑态到 settings，点画布取消选中时仍保持完整壳，侧栏不关
  useEffect(() => {
    const sett = (node.settings || {}) as Record<string, unknown>;
    const isOn = Boolean(sett.textEditToolActive);
    if (isTextEditPanelOpen && !isOn) {
      updateNode(node.id, {
        settings: {
          ...node.settings,
          textEditToolActive: true,
          suppressHoverUi: true,
        },
      });
    } else if (!isTextEditPanelOpen && isOn) {
      updateNode(node.id, {
        settings: {
          textEditToolActive: undefined,
          suppressHoverUi: undefined,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTextEditPanelOpen, node.id]);

  // 重打光要在画面上实时预览。本地缓存的轻壳缩略图盖在完整壳上面时，打光结果看不见。
  useEffect(() => {
    const sett = (node.settings || {}) as Record<string, unknown>;
    const isOn = Boolean(sett.relightToolActive);
    if (isLightPanelOpen && !isOn) {
      updateNode(node.id, {
        settings: {
          ...node.settings,
          relightToolActive: true,
        },
      });
    } else if (!isLightPanelOpen && isOn) {
      updateNode(node.id, {
        settings: {
          relightToolActive: undefined,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLightPanelOpen, node.id]);

}
