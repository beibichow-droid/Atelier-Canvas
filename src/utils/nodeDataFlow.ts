/**
 * 节点数据流管理系统
 * 采用发布-订阅模式和数据管道架构
 */

import type { CanvasNode, Connection } from '../types';

/**
 * 数据源类型枚举
 */
export enum DataSourceType {
  TEXT_CONTENT = 'text_content',
  AGENT_RESULT = 'agent_result',
  MIXED = 'mixed'
}

/**
 * 数据包接口 - 用于在节点间传输数据
 */
export interface DataPacket {
  sourceId: string;
  sourceType: string;
  payload: string;
  timestamp: number;
  metadata?: Record<string, any>;
}

/**
 * 节点数据提取器 - 负责从节点中提取数据
 */
export class NodeDataExtractor {
  /**
   * 从文本类型节点提取数据
   * 使用不同的字段优先级策略
   */
  static extractTextData(node: CanvasNode): string {
    // 策略1: 检查配置对象中的文本字段
    const configText = node.settings?.text;
    if (typeof configText === 'string' && configText.trim()) {
      return configText.trim();
    }

    // 策略2: 检查内容字段
    if (node.content && typeof node.content === 'string' && node.content.trim()) {
      return node.content.trim();
    }

    // 策略3: 检查提示词字段
    if (node.prompt && typeof node.prompt === 'string' && node.prompt.trim()) {
      return node.prompt.trim();
    }

    return '';
  }

  /**
   * 从Agent类型节点提取输出数据
   */
  static extractAgentOutput(node: CanvasNode): string {
    const output = node.settings?.outputContent;
    if (typeof output === 'string' && output.trim()) {
      return output.trim();
    }
    return '';
  }

  /**
   * 通用数据提取方法 - 根据节点类型自动选择提取策略
   */
  static extract(node: CanvasNode): DataPacket {
    let payload = '';
    let sourceType = DataSourceType.TEXT_CONTENT;

    if (node.type === 'custom-agent') {
      payload = this.extractAgentOutput(node);
      sourceType = DataSourceType.AGENT_RESULT;
    } else if (node.type === 'text-node') {
      payload = this.extractTextData(node);
      sourceType = DataSourceType.TEXT_CONTENT;
    }

    return {
      sourceId: node.id,
      sourceType: node.type,
      payload,
      timestamp: Date.now(),
      metadata: {
        dataType: sourceType
      }
    };
  }
}

/**
 * 连接图谱构建器 - 构建节点间的连接关系图
 */
export class ConnectionGraph {
  private linkMap: Map<string, Set<string>> = new Map();
  private reverseLinkMap: Map<string, Set<string>> = new Map();

  constructor(connections: Connection[]) {
    this.buildGraph(connections);
  }

  /**
   * 构建双向连接图
   */
  private buildGraph(connections: Connection[]): void {
    connections.forEach(conn => {
      // 正向连接: from -> to
      if (!this.linkMap.has(conn.from)) {
        this.linkMap.set(conn.from, new Set());
      }
      this.linkMap.get(conn.from)!.add(conn.to);

      // 反向连接: to -> from
      if (!this.reverseLinkMap.has(conn.to)) {
        this.reverseLinkMap.set(conn.to, new Set());
      }
      this.reverseLinkMap.get(conn.to)!.add(conn.from);
    });
  }

  /**
   * 获取节点的所有下游节点ID
   */
  getDownstreamIds(nodeId: string): string[] {
    return Array.from(this.linkMap.get(nodeId) || []);
  }

  /**
   * 获取节点的所有上游节点ID
   */
  getUpstreamIds(nodeId: string): string[] {
    return Array.from(this.reverseLinkMap.get(nodeId) || []);
  }

  /**
   * 检查两个节点是否直接连接
   */
  isDirectlyLinked(fromId: string, toId: string): boolean {
    return this.linkMap.get(fromId)?.has(toId) || false;
  }
}

/**
 * 数据管道 - 负责收集和聚合上游节点的数据
 */
export class DataPipeline {
  private graph: ConnectionGraph;
  private nodeRegistry: Map<string, CanvasNode>;

  constructor(connections: Connection[], nodes: CanvasNode[]) {
    this.graph = new ConnectionGraph(connections);
    this.nodeRegistry = new Map(nodes.map(n => [n.id, n]));
  }

  /**
   * 收集指定节点的所有上游数据包
   */
  collectUpstreamPackets(targetNodeId: string): DataPacket[] {
    const upstreamIds = this.graph.getUpstreamIds(targetNodeId);
    const packets: DataPacket[] = [];

    upstreamIds.forEach(sourceId => {
      const sourceNode = this.nodeRegistry.get(sourceId);
      if (sourceNode) {
        const packet = NodeDataExtractor.extract(sourceNode);
        if (packet.payload) {
          packets.push(packet);
        }
      }
    });

    return packets;
  }

  /**
   * 聚合多个数据包为单一文本
   * 使用分隔符连接
   */
  aggregatePackets(packets: DataPacket[], separator: string = '\n\n'): string {
    return packets
      .map(p => p.payload)
      .filter(text => text.length > 0)
      .join(separator);
  }

  /**
   * 获取指定节点的聚合上游内容
   */
  getAggregatedUpstreamContent(targetNodeId: string): string {
    const packets = this.collectUpstreamPackets(targetNodeId);
    return this.aggregatePackets(packets);
  }

  /**
   * 获取指定节点的下游节点列表
   */
  getDownstreamNodes(sourceNodeId: string): CanvasNode[] {
    const downstreamIds = this.graph.getDownstreamIds(sourceNodeId);
    return downstreamIds
      .map(id => this.nodeRegistry.get(id))
      .filter((node): node is CanvasNode => node !== undefined);
  }

  /**
   * 按类型筛选上游节点
   */
  filterUpstreamByType(targetNodeId: string, nodeType: string): CanvasNode[] {
    const upstreamIds = this.graph.getUpstreamIds(targetNodeId);
    return upstreamIds
      .map(id => this.nodeRegistry.get(id))
      .filter((node): node is CanvasNode => node !== undefined && node.type === nodeType);
  }
}

/**
 * 数据分发器 - 负责将数据推送到下游节点
 */
export class DataDistributor {
  /**
   * 将内容分发到目标节点
   * 使用智能更新策略，避免覆盖用户手动输入
   */
  static distributeToTextNode(
    targetNode: CanvasNode,
    content: string,
    updateCallback: (id: string, updates: Partial<CanvasNode>) => void
  ): boolean {
    // 检查目标节点是否已有内容
    const existingContent = NodeDataExtractor.extractTextData(targetNode);
    
    // 如果目标节点为空或内容相同，则更新
    if (!existingContent || existingContent === content) {
      updateCallback(targetNode.id, {
        settings: {
          ...targetNode.settings,
          text: content
        },
        prompt: content
      });
      return true;
    }

    // 内容不同，跳过更新（保护用户手动输入）
    return false;
  }

  /**
   * 批量分发内容到多个下游节点
   */
  static batchDistribute(
    content: string,
    targetNodes: CanvasNode[],
    updateCallback: (id: string, updates: Partial<CanvasNode>) => void,
    filterType?: string
  ): number {
    let updatedCount = 0;
    
    targetNodes.forEach(node => {
      // 如果指定了类型过滤，只更新匹配类型的节点
      if (filterType && node.type !== filterType) {
        return;
      }

      if (node.type === 'text-node') {
        const success = this.distributeToTextNode(node, content, updateCallback);
        if (success) updatedCount++;
      }
    });

    return updatedCount;
  }
}

/**
 * 节点内容同步器 - 用于React组件中的数据同步
 */
export class NodeContentSynchronizer {
  private pipeline: DataPipeline;

  constructor(connections: Connection[], nodes: CanvasNode[]) {
    this.pipeline = new DataPipeline(connections, nodes);
  }

  /**
   * 同步上游内容到当前节点（用于生成节点）
   */
  syncUpstreamContent(nodeId: string): string {
    return this.pipeline.getAggregatedUpstreamContent(nodeId);
  }

  /**
   * 推送内容到下游节点（用于Agent/Text节点）
   */
  pushToDownstream(
    sourceNodeId: string,
    content: string,
    updateCallback: (id: string, updates: Partial<CanvasNode>) => void
  ): void {
    const downstreamNodes = this.pipeline.getDownstreamNodes(sourceNodeId);
    DataDistributor.batchDistribute(content, downstreamNodes, updateCallback, 'text-node');
  }

  /**
   * 获取特定类型的上游节点
   */
  getUpstreamNodesByType(nodeId: string, type: string): CanvasNode[] {
    return this.pipeline.filterUpstreamByType(nodeId, type);
  }
}
