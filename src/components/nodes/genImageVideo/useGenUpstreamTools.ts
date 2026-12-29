import { useMemo } from 'react';
import type { CanvasNode, Connection } from '../../../types';
import type { CanvasNodeIndex } from '../../../app/nodeServices/canvasNodeIndex';
import { allowsUpstreamMediaTool } from '../../../utils/mediaToolDispatch';
import { generateLightingPrompt } from '../../UI/lightControl/utils';
import type { LightingSettings } from '../../UI/lightControl/types';
import { isPortraitTextureActive } from '../../../utils/portraitTexture';
import { isMoodAdjustActive } from '../../../utils/moodAdjust';

type Props = {
    node: CanvasNode;
    nodeIndex: CanvasNodeIndex;
    connections: readonly Connection[];
    nodeDirtyVersion: number;
    lightingUpdateTrigger: number;
};

/** 仅消费当前节点入边和共享只读索引，保留各工具的继承与摘要规则。 */
export function useGenUpstreamTools({ node, nodeIndex, connections, nodeDirtyVersion, lightingUpdateTrigger }: Props) {
    // 【新增】检测连接的输入图片节点是否有文字编辑数据
    const hasTextEditData = useMemo(() => {
      if (node.settings?.textEditData) return true;
      if (!connections || !nodeIndex) return false;
      if (!allowsUpstreamMediaTool(node, "textEdit")) return false;

      const inputImageConnections = connections.filter(
        (conn) =>
          conn.to === node.id &&
          (!conn.inputType || conn.inputType === "default"),
      );

      return inputImageConnections.some((conn) => {
        const sourceNode = nodeIndex.firstById.get(conn.from);
        return (
          (sourceNode?.type === "input-image" ||
            sourceNode?.type === "gen-image") &&
          Boolean(sourceNode.settings?.textEditData)
        );
      });
    }, [connections, nodeIndex, node.id, node.settings, nodeDirtyVersion]);

    const connectedTextEditNodes = useMemo(() => {
      if (!connections || !nodeIndex) return [] as CanvasNode[];
      const result: CanvasNode[] = [];
      const selfData = node.settings?.textEditData;
      if (selfData) {
        result.push(node);
      }
      if (!allowsUpstreamMediaTool(node, "textEdit")) return result;
      const inputImageConnections = connections.filter(
        (conn) =>
          conn.to === node.id &&
          (!conn.inputType || conn.inputType === "default"),
      );
      for (const conn of inputImageConnections) {
        const sourceNode = nodeIndex.firstById.get(conn.from);
        if (sourceNode?.id === node.id) continue;
        if (
          (sourceNode?.type === "input-image" ||
            sourceNode?.type === "gen-image") &&
          sourceNode.settings?.textEditData
        ) {
          result.push(sourceNode);
        }
      }
      return result;
    }, [connections, nodeIndex, node, node.id, node.settings, nodeDirtyVersion]);

    const textEditPromptSummary = useMemo(() => {
      return connectedTextEditNodes
        .map((n) => {
          const raw = n.settings?.textEditData;
          if (raw == null || raw === "") return "";
          try {
            const data =
              typeof raw === "string" ? JSON.parse(raw as string) : raw;
            const mods = (
              data as {
                modifications?: Array<{
                  originalText?: string;
                  newText?: string;
                }>;
              }
            )?.modifications;
            if (!Array.isArray(mods) || mods.length === 0) return "";
            return mods
              .map(
                (mod, i) =>
                  `${i + 1}. 将"${mod.originalText ?? ""}"修改为"${mod.newText ?? ""}"`,
              )
              .join("\n");
          } catch {
            return "";
          }
        })
        .filter(Boolean)
        .join("\n");
    }, [connectedTextEditNodes]);

    const connectedMoveObjectNodes = useMemo(() => {
      if (!connections || !nodeIndex) return [] as CanvasNode[];
      const result: CanvasNode[] = [];
      if (node.settings?.moveObjectData) {
        result.push(node);
      }
      if (!allowsUpstreamMediaTool(node, "moveObject")) return result;
      const inputImageConnections = connections.filter(
        (conn) =>
          conn.to === node.id &&
          (!conn.inputType || conn.inputType === "default"),
      );
      for (const conn of inputImageConnections) {
        const sourceNode = nodeIndex.firstById.get(conn.from);
        if (sourceNode?.id === node.id) continue;
        if (
          (sourceNode?.type === "input-image" ||
            sourceNode?.type === "gen-image") &&
          sourceNode.settings?.moveObjectData
        ) {
          result.push(sourceNode);
        }
      }
      return result;
    }, [connections, nodeIndex, node, node.id, node.settings, nodeDirtyVersion]);

    const hasMoveObjectData = connectedMoveObjectNodes.length > 0;

    const moveObjectPromptSummary = useMemo(() => {
      return connectedMoveObjectNodes
        .map((n) => {
          const raw = n.settings?.moveObjectData;
          if (raw == null || raw === "") return "";
          try {
            const mo =
              typeof raw === "string" ? JSON.parse(raw as string) : raw;
            if (!mo || typeof mo !== "object") return "";
            const subj = (mo as { subject?: { label?: string } }).subject;
            const label =
              typeof subj?.label === "string" ? subj.label.trim() : "";
            const sr = (mo as { source?: { rect?: Record<string, unknown> } })
              .source?.rect;
            const tr = (mo as { target?: { rect?: Record<string, unknown> } })
              .target?.rect;
            return [
              label ? `主体：${label}` : "移动对象",
              sr
                ? `源区域(px)：x=${sr.x}, y=${sr.y}, w=${sr.w}, h=${sr.h}`
                : "",
              tr
                ? `目标区域(px)：x=${tr.x}, y=${tr.y}, w=${tr.w}, h=${tr.h}`
                : "",
            ]
              .filter(Boolean)
              .join("\n");
          } catch {
            return "";
          }
        })
        .filter(Boolean)
        .join("\n\n");
    }, [connectedMoveObjectNodes]);

    // 上游 input-image / gen-image + 本节点自身的重打光（顶栏「重打光」写入 settings.lighting）
    const lightingNodes = useMemo(() => {
      const result: Record<
        string,
        { settings: LightingSettings; prompt: string }
      > = {};
      if (connections && nodeIndex) {
        const incoming = connections.filter(
          (conn) =>
            conn.to === node.id &&
            (!conn.inputType || conn.inputType === "default"),
        );
        for (const conn of incoming) {
          const sourceNode = nodeIndex.firstById.get(conn.from);
          if (
            !sourceNode ||
            (sourceNode.type !== "input-image" &&
              sourceNode.type !== "gen-image")
          ) {
            continue;
          }
          if (!allowsUpstreamMediaTool(node, "lighting")) continue;
          const lighting = sourceNode.settings?.lighting as
            LightingSettings | undefined;
          if (!lighting?.isActive) continue;
          const prompt = generateLightingPrompt(lighting);
          if (!prompt) continue;
          result[sourceNode.id] = { settings: lighting, prompt };
        }
      }
      const selfLighting = node.settings?.lighting as
        LightingSettings | undefined;
      if (selfLighting?.isActive) {
        const prompt = generateLightingPrompt(selfLighting);
        if (prompt) result[node.id] = { settings: selfLighting, prompt };
      }
      return result;
    }, [
      connections,
      nodeIndex,
      node.id,
      node.settings?.lighting,
      node.settings?.acceptedUpstreamTools,
      nodeDirtyVersion,
      lightingUpdateTrigger,
    ]);

    const connectedLightingNodes = useMemo(() => {
      if (!nodeIndex || Object.keys(lightingNodes).length === 0)
        return [] as CanvasNode[];
      const nodeIdMap = nodeIndex.byId;
      return Object.keys(lightingNodes)
        .map((id) => nodeIdMap.get(id))
        .filter((n): n is CanvasNode => Boolean(n));
    }, [lightingNodes, nodeIndex]);

    // 获取直接连接的上游文字节点 - 使用连接映射表和节点映射表优化查找
    // 检测连接的分镜节点（用于读取JSON数据）
    const connectedStoryboardNode = useMemo(() => {
      if (!connections || !nodeIndex) return null;

      const storyboardConnection = connections.find(
        (conn) =>
          conn.to === node.id &&
          (!conn.inputType || conn.inputType === "default"),
      );

      if (!storyboardConnection) return null;

      const sourceNode = nodeIndex.firstById.get(storyboardConnection.from);
      if (sourceNode && sourceNode.type === "storyboard-node") {
        return sourceNode;
      }

      return null;
    }, [connections, nodeIndex, node.id, nodeDirtyVersion]);


    const connectedPortraitTextureNodes = useMemo(() => {
      const result: CanvasNode[] = [];
      if (isPortraitTextureActive(node.settings?.portraitTexture)) {
        result.push(node);
      }
      if (!connections || !nodeIndex) return result;
      if (!allowsUpstreamMediaTool(node, 'portraitTexture')) return result;
      const incoming = connections.filter(
        (conn) =>
          conn.to === node.id &&
          (!conn.inputType || conn.inputType === 'default'),
      );
      for (const conn of incoming) {
        const sourceNode = nodeIndex.firstById.get(conn.from);
        if (!sourceNode || sourceNode.id === node.id) continue;
        if (
          (sourceNode.type === 'input-image' || sourceNode.type === 'gen-image') &&
          isPortraitTextureActive(sourceNode.settings?.portraitTexture)
        ) {
          result.push(sourceNode);
        }
      }
      return result;
    }, [
      connections,
      nodeIndex,
      node,
      node.id,
      node.settings?.portraitTexture,
      node.settings?.acceptedUpstreamTools,
      nodeDirtyVersion,
    ]);

    const connectedMoodAdjustNodes = useMemo(() => {
      const result: CanvasNode[] = [];
      if (isMoodAdjustActive(node.settings?.moodAdjust)) {
        result.push(node);
      }
      if (!connections || !nodeIndex) return result;
      if (!allowsUpstreamMediaTool(node, 'moodAdjust')) return result;
      const incoming = connections.filter(
        (conn) =>
          conn.to === node.id &&
          (!conn.inputType || conn.inputType === 'default'),
      );
      for (const conn of incoming) {
        const sourceNode = nodeIndex.firstById.get(conn.from);
        if (!sourceNode || sourceNode.id === node.id) continue;
        if (
          (sourceNode.type === 'input-image' || sourceNode.type === 'gen-image') &&
          isMoodAdjustActive(sourceNode.settings?.moodAdjust)
        ) {
          result.push(sourceNode);
        }
      }
      return result;
    }, [
      connections,
      nodeIndex,
      node,
      node.id,
      node.settings?.moodAdjust,
      node.settings?.acceptedUpstreamTools,
      nodeDirtyVersion,
    ]);

    return { hasTextEditData, connectedTextEditNodes, textEditPromptSummary, connectedMoveObjectNodes, hasMoveObjectData, moveObjectPromptSummary, lightingNodes, connectedLightingNodes, connectedPortraitTextureNodes, connectedMoodAdjustNodes, connectedStoryboardNode };
}
