import { useMemo } from 'react';
import type { CanvasNode, Connection, MultiAngleConfig, ImageMarker } from '../../../types';
import type { CanvasNodeIndex } from '../../../app/nodeServices/canvasNodeIndex';
import { allowsUpstreamMediaTool } from '../../../utils/mediaToolDispatch';
import { augmentPromptWithAngle, getMultiAnglePromptPreview } from '../../../hooks/usePromptAugmentation';

type Props = {
    node: CanvasNode;
    nodeIndex: CanvasNodeIndex;
    connections: readonly Connection[];
    nodeDirtyVersion: number;
    angleUpdateTrigger: number;
};

/** 角度与标记的只读来源及摘要；编辑器会话和节点写入仍由节点入口管理。 */
export function useGenSpatialTools({ node, nodeIndex, connections, nodeDirtyVersion, angleUpdateTrigger }: Props) {
    // 上游已启用 3D 角度的 input-image + 本节点自身 multiAngle（顶栏角度调整）
    const connectedAngleNodes = useMemo(() => {
      const result: CanvasNode[] = [];
      const selfAngle = node.settings?.multiAngle as
        MultiAngleConfig | undefined;
      if (selfAngle?.isActive) {
        result.push(node);
      }
      if (!connections || !nodeIndex) return result;
      const inputImageConnections = connections.filter(
        (conn) =>
          conn.to === node.id &&
          (!conn.inputType || conn.inputType === "default"),
      );
      for (const conn of inputImageConnections) {
        const sourceNode = nodeIndex.firstById.get(conn.from);
        if (sourceNode?.type !== "input-image") continue;
        if (sourceNode.id === node.id) continue;
        if (!allowsUpstreamMediaTool(node, "angle")) continue;
        const multiAngle = sourceNode.settings?.multiAngle as
          MultiAngleConfig | undefined;
        if (multiAngle?.isActive) {
          result.push(sourceNode);
        }
      }
      return result;
    }, [
      connections,
      nodeIndex,
      node,
      node.id,
      node.settings,
      nodeDirtyVersion,
      angleUpdateTrigger,
    ]);

    const anglePromptSummary = useMemo(() => {
      return connectedAngleNodes
        .map((n) => {
          const multiAngle = n.settings?.multiAngle as
            MultiAngleConfig | undefined;
          if (!multiAngle?.isActive) return "";
          try {
            const preview = getMultiAnglePromptPreview(multiAngle);
            return [preview.zhSummary, preview.enFullLayers]
              .filter(Boolean)
              .join("\n");
          } catch {
            const augmentation = augmentPromptWithAngle(multiAngle);
            return augmentation.augmentedPrompt || "";
          }
        })
        .filter(Boolean)
        .join("\n");
    }, [connectedAngleNodes]);

    // 【新增】收集连接的输入图片节点的标记说明
    const markersFeedback = useMemo(() => {
      const markerDescriptions: string[] = [];
      let hasMarkers = false;

      const describeMarkers = (sourceNode: CanvasNode) => {
        if (!sourceNode.markers || sourceNode.markers.length === 0) return;
        hasMarkers = true;
        const markersWithLabel = sourceNode.markers.filter((m: ImageMarker) => {
          const label = (m.label || "").trim();
          const detail = (m.detailLabel || "").trim();
          const part = (m.partLabel || "").trim();
          const main = (m.mainLabel || "").trim();
          return (
            !m.isAnalyzing &&
            ((Boolean(label) && label !== "未分析") ||
              (Boolean(detail) && detail !== "未分析") ||
              (Boolean(part) && part !== "部件") ||
              (Boolean(main) && main !== "图片"))
          );
        });
        const listForDesc =
          markersWithLabel.length > 0 ? markersWithLabel : sourceNode.markers;
        const imageWidth = sourceNode.width || 512;
        const imageHeight = sourceNode.height || 512;
        const descriptions = listForDesc
          .map((m: ImageMarker, i: number) => {
            const pixelX = Math.round((m.x / 100) * imageWidth);
            const pixelY = Math.round((m.y / 100) * imageHeight);
            const percentX = Math.round(m.x);
            const percentY = Math.round(m.y);
            const label =
              (m.detailLabel || m.partLabel || m.mainLabel || m.label || "").trim() ||
              "未分析";
            return `${i + 1}. [位置: (${pixelX}, ${pixelY})px / (${percentX}%, ${percentY}%)] ${label}`;
          })
          .join("\n");
        markerDescriptions.push(descriptions);
      };

      describeMarkers(node);

      if (connections && nodeIndex && allowsUpstreamMediaTool(node, "markers")) {
        const incomingConnections = connections.filter(
          (c) =>
            c.to === node.id && (!c.inputType || c.inputType === "default"),
        );
        incomingConnections.forEach((conn) => {
          const sourceNode = nodeIndex.firstById.get(conn.from);
          if (
            sourceNode &&
            sourceNode.id !== node.id &&
            (sourceNode.type === "input-image" ||
              sourceNode.type === "gen-image")
          ) {
            describeMarkers(sourceNode);
          }
        });
      }

      return {
        hasMarkers,
        markerDescriptions,
      };
    }, [connections, nodeIndex, node, node.id, node.markers, node.settings]);


    return { connectedAngleNodes, anglePromptSummary, markersFeedback };
}
