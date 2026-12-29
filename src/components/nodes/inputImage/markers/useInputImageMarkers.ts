import { useCallback, useEffect, useState } from 'react';
import type { CanvasNode, ImageMarker, MarkerLevel } from '../../../../types';

export function useInputImageMarkers(node: Pick<CanvasNode, 'id' | 'nodeName' | 'markers'>,
  updateNode: (id: string, patch: Partial<CanvasNode>) => void) {
  const [isMarkerEditOpen, setIsMarkerEditOpen] = useState(false); // 【新增】标记编辑面板
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null); // 【新增】正在编辑的标记ID
  /** updateNode(markers) 异步完成前用于渲染编辑面板，避免 find 不到新标记 */
  const [editingMarkerSnapshot, setEditingMarkerSnapshot] =
    useState<ImageMarker | null>(null);
  // 【新增】标记点管理（乐观更新：updateNode 完成前先本地渲染，避免打点「1」延迟出现）
  const nodeMarkers = node.markers || [];
  const [optimisticMarkers, setOptimisticMarkers] = useState<
    ImageMarker[] | null
  >(null);
  const markers = optimisticMarkers ?? nodeMarkers;

  const handleMarkersChange = useCallback(
    (newMarkers: ImageMarker[]) => {
      setOptimisticMarkers(newMarkers);
      updateNode(node.id, { markers: newMarkers });
    },
    [node.id, updateNode],
  );

  useEffect(() => {
    if (optimisticMarkers == null) return;
    const synced =
      optimisticMarkers.length === nodeMarkers.length &&
      optimisticMarkers.every((m) => {
        const n = nodeMarkers.find((nm) => nm.id === m.id);
        return n != null && JSON.stringify(m) === JSON.stringify(n);
      });
    if (synced) setOptimisticMarkers(null);
  }, [nodeMarkers, optimisticMarkers]);

  // 【新增】处理标记编辑
  const handleMarkerEdit = useCallback((marker: ImageMarker) => {
    setEditingMarkerId(marker.id);
    setEditingMarkerSnapshot(marker);
    setIsMarkerEditOpen(true);
  }, []);

  // 【新增】保存标记编辑
  const handleMarkerSave = useCallback(
    (updatedMarker: ImageMarker) => {
      const exists = markers.some((m) => m.id === updatedMarker.id);
      const updatedMarkers = exists
        ? markers.map((m) =>
            m.id === updatedMarker.id ? { ...m, ...updatedMarker } : m,
          )
        : [...markers, updatedMarker];
      handleMarkersChange(updatedMarkers);
      setEditingMarkerSnapshot((prev) =>
        prev?.id === updatedMarker.id ? { ...prev, ...updatedMarker } : prev,
      );
      // 【修改】不自动关闭面板，让用户可以继续编辑
      // setIsMarkerEditOpen(false);
      // setEditingMarkerId(null);
    },
    [markers, handleMarkersChange],
  );

  // 【新增】处理标记层级切换
  const handleMarkerLevelChange = useCallback(
    (level: MarkerLevel) => {
      if (!editingMarkerId) return;

      const updatedMarkers = markers.map((m) => {
        if (m.id === editingMarkerId) {
          let newLabel = m.label;
          if (level === "main") {
            newLabel = m.mainLabel || node.nodeName || "图片";
          } else if (level === "part") {
            newLabel = m.partLabel || "部件";
          } else if (level === "detail") {
            newLabel = m.detailLabel || "细节";
          }

          return {
            ...m,
            activeLevel: level,
            label: newLabel,
          };
        }
        return m;
      });

      handleMarkersChange(updatedMarkers);
    },
    [editingMarkerId, markers, handleMarkersChange, node.nodeName],
  );


  const closeMarkerEditor = useCallback(() => {
    setIsMarkerEditOpen(false);
    setEditingMarkerId(null);
    setEditingMarkerSnapshot(null);
  }, []);
  return { markers, isMarkerEditOpen, editingMarkerId, editingMarkerSnapshot,
    handleMarkersChange, handleMarkerEdit, handleMarkerSave, handleMarkerLevelChange, closeMarkerEditor };
}
