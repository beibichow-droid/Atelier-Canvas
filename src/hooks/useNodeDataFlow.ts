/**
 * React Hook for Node Data Flow
 * 提供节点数据流的React集成
 */

import { useMemo } from 'react';
import type { CanvasNode, Connection } from '../types';
import { 
  NodeContentSynchronizer, 
  DataPipeline,
  NodeDataExtractor 
} from '../utils/nodeDataFlow';

/**
 * Hook: 获取上游节点的聚合内容
 * 用于生成节点读取上游文本/Agent输出
 */
export function useUpstreamContent(
  nodeId: string,
  connections: Connection[],
  nodes: CanvasNode[]
): string {
  return useMemo(() => {
    if (!connections || !nodes) return '';
    
    const synchronizer = new NodeContentSynchronizer(connections, nodes);
    return synchronizer.syncUpstreamContent(nodeId);
  }, [nodeId, connections, nodes]);
}

/**
 * Hook: 获取下游节点列表
 * 用于节点需要知道其输出目标
 */
export function useDownstreamNodes(
  nodeId: string,
  connections: Connection[],
  nodes: CanvasNode[]
): CanvasNode[] {
  return useMemo(() => {
    if (!connections || !nodes) return [];
    
    const pipeline = new DataPipeline(connections, nodes);
    return pipeline.getDownstreamNodes(nodeId);
  }, [nodeId, connections, nodes]);
}

/**
 * Hook: 获取特定类型的上游节点
 * 用于需要区分不同类型上游节点的场景
 */
export function useUpstreamNodesByType(
  nodeId: string,
  nodeType: string,
  connections: Connection[],
  nodes: CanvasNode[]
): CanvasNode[] {
  return useMemo(() => {
    if (!connections || !nodes) return [];
    
    const pipeline = new DataPipeline(connections, nodes);
    return pipeline.filterUpstreamByType(nodeId, nodeType);
  }, [nodeId, nodeType, connections, nodes]);
}

/**
 * Hook: 创建内容推送函数
 * 用于Agent/Text节点向下游推送内容
 */
export function useContentPusher(
  nodeId: string,
  connections: Connection[],
  nodes: CanvasNode[],
  updateNode: (id: string, updates: Partial<CanvasNode>) => void
) {
  return useMemo(() => {
    if (!connections || !nodes) {
      return () => {};
    }

    const synchronizer = new NodeContentSynchronizer(connections, nodes);
    
    return (content: string) => {
      synchronizer.pushToDownstream(nodeId, content, updateNode);
    };
  }, [nodeId, connections, nodes, updateNode]);
}

/**
 * Hook: 提取当前节点的数据
 * 用于节点需要读取自身数据
 */
export function useNodeData(node: CanvasNode): string {
  return useMemo(() => {
    const packet = NodeDataExtractor.extract(node);
    return packet.payload;
  }, [node]);
}

/**
 * Hook: 获取分类的上游内容
 * 返回文本节点和Agent节点的内容分别聚合
 */
export function useCategorizedUpstreamContent(
  nodeId: string,
  connections: Connection[],
  nodes: CanvasNode[]
): { textContent: string; agentContent: string; combined: string } {
  return useMemo(() => {
    if (!connections || !nodes) {
      return { textContent: '', agentContent: '', combined: '' };
    }

    const pipeline = new DataPipeline(connections, nodes);
    
    // 获取文本节点内容
    const textNodes = pipeline.filterUpstreamByType(nodeId, 'text-node');
    const textPackets = textNodes.map(node => NodeDataExtractor.extract(node));
    const textContent = textPackets
      .map(p => p.payload)
      .filter(t => t.length > 0)
      .join('\n\n');

    // 获取Agent节点内容
    const agentNodes = pipeline.filterUpstreamByType(nodeId, 'custom-agent');
    const agentPackets = agentNodes.map(node => NodeDataExtractor.extract(node));
    const agentContent = agentPackets
      .map(p => p.payload)
      .filter(t => t.length > 0)
      .join('\n\n');

    // 合并内容
    const combined = [textContent, agentContent]
      .filter(t => t.length > 0)
      .join('\n\n');

    return { textContent, agentContent, combined };
  }, [nodeId, connections, nodes]);
}
