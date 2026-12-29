import { useEffect } from 'react';
import { canCanvasReceiveMediaEvent } from '../utils/canvasImportScope';

interface UseFileDropOptions {
  onFileDrop?: (files: File[], dropPosition?: { clientX: number; clientY: number }) => void;
  /** 原生文件拖放会吞掉 canvas 的 mouseup/pointerup；进入拖放会话时先同步收尾。 */
  onExternalFileDragStart?: () => void;
  enabled?: boolean;
}

/**
 * 文件拖放 Hook - 使用原生 HTML5 API
 * 在 Tauri 应用中处理文件拖放
 */
export function useFileDrop(options: UseFileDropOptions = {}) {
  const { onFileDrop, onExternalFileDragStart, enabled = true } = options;

  // 注释掉调试日志，避免控制台刷屏
  // console.log('[useFileDrop] Hook called, enabled:', enabled);

  useEffect(() => {
    if (!enabled) {
      // 移除日志，功能正常时不需要输出
      return;
    }

    // 移除初始化日志，避免控制台刷屏
    const isNodeLocalFileDropZone = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      target.closest('[data-node-file-drop-zone="video-input"]') != null;

    const isChatFileDropZone = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      target.closest('[data-chat-file-drop-zone]') != null;

    let externalFileDragActive = false;
    const isExternalFileDrag = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const handleDragOver = (e: DragEvent) => {
      if (!canCanvasReceiveMediaEvent(e)) return;
      if (isNodeLocalFileDropZone(e.target) || isChatFileDropZone(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleDragEnter = (e: DragEvent) => {
      if (!canCanvasReceiveMediaEvent(e)) return;
      if (isNodeLocalFileDropZone(e.target) || isChatFileDropZone(e.target)) return;
      if (isExternalFileDrag(e) && !externalFileDragActive) {
        externalFileDragActive = true;
        onExternalFileDragStart?.();
      }
      e.preventDefault();
      e.stopPropagation();
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!canCanvasReceiveMediaEvent(e)) return;
      if (isNodeLocalFileDropZone(e.target) || isChatFileDropZone(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const handleDrop = async (e: DragEvent) => {
      if (!canCanvasReceiveMediaEvent(e)) return;
      if (isNodeLocalFileDropZone(e.target) || isChatFileDropZone(e.target)) return;
      if (!e.dataTransfer) return;
      externalFileDragActive = false;

      // 画布内自定义拖放（素材库 / 历史 / 姿势库）由 canvas 监听处理，此处不拦截
      const jsonData = e.dataTransfer.getData('application/json');
      if (jsonData) {
        try {
          const data = JSON.parse(jsonData);
          if (
            data.type === 'history-item' ||
            data.type === 'material-library-asset' ||
            data.type === 'pose-reference'
          ) {
            return;
          }
        } catch {
          /* 非 JSON 拖放继续走文件逻辑 */
        }
      }

      e.preventDefault();
      e.stopPropagation();

      // drop 是原生拖放循环的边界；再同步清一次，防止 dragenter 后 WebView 又补发旧事件。
      onExternalFileDragStart?.();

      const files = Array.from(e.dataTransfer.files);

      if (files.length === 0) {
        // 移除日志，功能正常时不需要输出
        return;
      }

      // 传递 File 对象和鼠标位置
      if (onFileDrop && files.length > 0) {
        onFileDrop(files, { clientX: e.clientX, clientY: e.clientY });
      }
    };

    // 添加事件监听器到 document
    document.addEventListener('dragover', handleDragOver);
    document.addEventListener('dragenter', handleDragEnter);
    document.addEventListener('dragleave', handleDragLeave);
    document.addEventListener('drop', handleDrop);

    // 清理
    return () => {
      document.removeEventListener('dragover', handleDragOver);
      document.removeEventListener('dragenter', handleDragEnter);
      document.removeEventListener('dragleave', handleDragLeave);
      document.removeEventListener('drop', handleDrop);
    };
  }, [onFileDrop, onExternalFileDragStart, enabled]);
}
