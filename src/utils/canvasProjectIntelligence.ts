import type { CanvasNode, Connection } from '../types';

export type ProjectPhaseId =
  | 'intake'
  | 'concept_exploration'
  | 'key_art_locked'
  | 'model_sheet'
  | 'production'
  | 'review';

export type ProjectMemoryFact = {
  category: 'project' | 'rule' | 'asset';
  content: string;
  sourceNodeIds?: string[];
};

export type ProjectAssetLineage = {
  fromNodeId: string;
  toNodeId: string;
  relation: 'reference' | 'derived';
  referenceRole?: Connection['referenceRole'];
};

export type ProjectAssetRole =
  | 'reference'
  | 'candidate_output'
  | 'selected_output'
  | 'canonical_reference'
  | 'archived';

export type ProjectAssetAnchor = {
  nodeId: string;
  label: string;
  role: ProjectAssetRole;
  sourceNodeIds: string[];
  versionGroup?: string;
  note?: string;
};

export type ProjectVersionGroup = {
  id: string;
  label: string;
  nodeIds: string[];
  canonicalNodeId?: string;
};

export type ProjectAssetIntegrity = {
  generatedOutputCount: number;
  indexedOutputCount: number;
  unindexedOutputNodeIds: string[];
  multipleCanonicalNodeIds: string[];
  genericNameNodeIds: string[];
  orphanReferenceNodeIds: string[];
  technicalIdNameNodeIds: string[];
  encodingAnomalyNodeIds: string[];
  multiReferenceOutputNodeIds: string[];
  namingSuggestions: Array<{ nodeId: string; currentName: string; suggestedName: string }>;
};

export type ProjectQualityCheck = {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'blocked';
  details: string;
  nodeIds?: string[];
};

export type CanvasProjectIntelligence = {
  projectId: string | null;
  currentPhase: { id: ProjectPhaseId; label: string; reason: string };
  milestones: Array<{ id: ProjectPhaseId; complete: boolean }>;
  memories: ProjectMemoryFact[];
  lineage: ProjectAssetLineage[];
  assetAnchors: ProjectAssetAnchor[];
  versionGroups: ProjectVersionGroup[];
  integrity: ProjectAssetIntegrity;
  qualityChecks: ProjectQualityCheck[];
  nextStep: string;
  risks: string[];
};

const CANONICAL_RE = /(?:\bfinal\b|key\s*art|approved|locked|canonical|正稿|定稿|已选定|锁定|主参考|最终)/i;
const MODEL_SHEET_RE = /(?:model\s*sheet|turnaround|四视图|三视图|转面|表情|动作)/i;
const REVIEW_RE = /(?:\bqa\b|review|验收|校对|检查)/i;
const RULE_RE = /(?:必须|禁止|不要|统一|only|must|avoid)/i;

function nodeLabel(node: CanvasNode): string {
  // content 对 input-image/preview 常是 MB 级 base64/blob/http URL：不进 label，
  // 避免 phaseFor 的 join + 正则对整段媒体数据扫描（text-node 的正文仍是普通文本，正常保留）。
  let content = String(node.content || '');
  if (content.startsWith('data:') || content.startsWith('blob:') || content.startsWith('http')) {
    content = '';
  }
  const value = String(node.nodeName || node.prompt || content || node.id).replace(/\s+/g, ' ').trim();
  return value.slice(0, 120) || node.id;
}

function hasOutput(node: CanvasNode): boolean {
  return Boolean(
    String(node.content || '').trim() ||
      (Array.isArray(node.previewMjImages) && node.previewMjImages.length > 0) ||
      (Array.isArray(node.previewMjVideos) && node.previewMjVideos.length > 0) ||
      (Array.isArray(node.settings?.generatedImages) && node.settings.generatedImages.length > 0),
  );
}

function explicitAssetRole(node: CanvasNode): ProjectAssetRole | null {
  const role = String(node.projectAssetRole || node.settings?.projectAssetRole || '').trim();
  return ['reference', 'candidate_output', 'selected_output', 'canonical_reference', 'archived'].includes(role)
    ? (role as ProjectAssetRole)
    : null;
}

function assetRoleFor(node: CanvasNode): ProjectAssetRole {
  const explicit = explicitAssetRole(node);
  if (explicit) return explicit;
  if (node.type === 'input-image' || node.type === 'video-input') return 'reference';
  return CANONICAL_RE.test(nodeLabel(node)) ? 'canonical_reference' : 'candidate_output';
}

function versionGroupFor(node: CanvasNode): string | undefined {
  const group = String(node.projectVersionGroup || node.settings?.projectVersionGroup || '').replace(/\s+/g, ' ').trim();
  return group ? group.slice(0, 80) : undefined;
}

function inferReferenceRole(node: CanvasNode | undefined): Connection['referenceRole'] {
  const label = node ? nodeLabel(node).toLowerCase() : '';
  if (/pet|宠物|精灵|召唤兽/.test(label)) return 'pet';
  if (/role|character|角色|人物|男|女/.test(label)) return 'character';
  if (/scene|场景|环境|背景|庄园|地图/.test(label)) return 'scene';
  if (/style|风格|色彩|材质/.test(label)) return 'style';
  return undefined;
}

function isGenericAssetName(value: string): boolean {
  const name = value.replace(/\s+/g, '').trim();
  return /^(?:image|video|audio|voice|图片|视频|音频|语音)(?:[_-]?\d+)?$/i.test(name);
}

function mediaNode(node: CanvasNode | undefined): boolean {
  return Boolean(node && ['input-image', 'preview', 'gen-image', 'gen-video', 'video-input'].includes(node.type));
}

function phaseFor(nodes: CanvasNode[], anchors: ProjectAssetAnchor[]): CanvasProjectIntelligence['currentPhase'] {
  const labels = nodes.map(nodeLabel).join('\n');
  const hasGeneratedMedia = nodes.some((node) => (node.type === 'gen-image' || node.type === 'gen-video') && hasOutput(node));
  if (REVIEW_RE.test(labels)) return { id: 'review', label: '一致性验收', reason: '画布含有验收或检查节点。' };
  if (MODEL_SHEET_RE.test(labels)) return { id: 'production', label: '制作扩展', reason: '已进入转面、表情或动作等衍生制作。' };
  if (anchors.some((anchor) => anchor.role === 'canonical_reference')) {
    return { id: 'model_sheet', label: '模型单准备', reason: '已识别出明确标注的正稿/锁定参考。' };
  }
  if (hasGeneratedMedia) return { id: 'concept_exploration', label: '概念探索', reason: '已有生成结果，但尚未标记正稿。' };
  return { id: 'intake', label: '项目设定', reason: '尚未发现可用的概念输出。' };
}

export function deriveCanvasProjectIntelligence(input: {
  projectId?: string | null;
  projectName: string;
  nodes: CanvasNode[];
  connections: Connection[];
}): CanvasProjectIntelligence {
  const nodeMap = new Map(input.nodes.map((node) => [node.id, node]));
  const lineage = input.connections
    .filter((connection) => mediaNode(nodeMap.get(connection.from)) && mediaNode(nodeMap.get(connection.to)))
    .map((connection) => ({
      fromNodeId: connection.from,
      toNodeId: connection.to,
      relation: nodeMap.get(connection.from)?.type === 'input-image' || nodeMap.get(connection.from)?.type === 'preview'
        ? ('reference' as const)
        : ('derived' as const),
      referenceRole: connection.referenceRole || inferReferenceRole(nodeMap.get(connection.from)),
    }));

  const sourceIdsByTarget = new Map<string, string[]>();
  for (const item of lineage) {
    const current = sourceIdsByTarget.get(item.toNodeId) || [];
    current.push(item.fromNodeId);
    sourceIdsByTarget.set(item.toNodeId, current);
  }
  const outputNodes = input.nodes
    .filter((node) => (node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'preview') && hasOutput(node));
  const assetAnchors = outputNodes
    .map((node) => ({
      nodeId: node.id,
      label: nodeLabel(node),
      role: assetRoleFor(node),
      sourceNodeIds: sourceIdsByTarget.get(node.id) || [],
      versionGroup: versionGroupFor(node),
      note: String(node.projectAssetNote || node.settings?.projectAssetNote || '').replace(/\s+/g, ' ').trim().slice(0, 200) || undefined,
    }));
  const versionGroups = [...assetAnchors.reduce((groups, anchor) => {
    if (!anchor.versionGroup) return groups;
    const current = groups.get(anchor.versionGroup) || { id: anchor.versionGroup, label: anchor.versionGroup, nodeIds: [] };
    current.nodeIds.push(anchor.nodeId);
    if (anchor.role === 'canonical_reference') current.canonicalNodeId = anchor.nodeId;
    groups.set(anchor.versionGroup, current);
    return groups;
  }, new Map<string, ProjectVersionGroup>()).values()];
  const canonicalNodeIds = assetAnchors
    .filter((anchor) => anchor.role === 'canonical_reference')
    .map((anchor) => anchor.nodeId);
  const connectedNodeIds = new Set(input.connections.flatMap((connection) => [connection.from, connection.to]));
  // 用 Set 判重，避免 outputNodes × assetAnchors 的 O(n²) 扫描
  const anchorIdSet = new Set(assetAnchors.map((anchor) => anchor.nodeId));
  const integrity: ProjectAssetIntegrity = {
    generatedOutputCount: outputNodes.length,
    indexedOutputCount: assetAnchors.length,
    unindexedOutputNodeIds: outputNodes
      .filter((node) => !anchorIdSet.has(node.id))
      .map((node) => node.id),
    multipleCanonicalNodeIds: canonicalNodeIds.length > 1 ? canonicalNodeIds : [],
    genericNameNodeIds: outputNodes
      .filter((node) => isGenericAssetName(String(node.nodeName || '')))
      .map((node) => node.id),
    orphanReferenceNodeIds: input.nodes
      .filter((node) => (node.type === 'input-image' || node.type === 'video-input') && !connectedNodeIds.has(node.id))
      .map((node) => node.id),
    technicalIdNameNodeIds: input.nodes
      .filter((node) => /^\d{5,}-\d+-[a-z0-9]+$/i.test(String(node.nodeName || '').trim()))
      .map((node) => node.id),
    encodingAnomalyNodeIds: input.nodes
      .filter((node) => /\uFFFD|锟斤拷/.test(String(node.nodeName || '')))
      .map((node) => node.id),
    multiReferenceOutputNodeIds: assetAnchors
      .filter((anchor) => anchor.sourceNodeIds.length > 1)
      .map((anchor) => anchor.nodeId),
    namingSuggestions: [],
  };
  const roleLabels: Record<ProjectAssetRole, string> = {
    reference: '参考',
    candidate_output: '候选',
    selected_output: '入选',
    canonical_reference: '正稿',
    archived: '归档',
  };
  const groupCounters = new Map<string, number>();
  integrity.namingSuggestions = assetAnchors
    .filter((anchor) => integrity.genericNameNodeIds.includes(anchor.nodeId))
    .map((anchor) => {
      const key = anchor.versionGroup || '未分组';
      const next = (groupCounters.get(key) || 0) + 1;
      groupCounters.set(key, next);
      return {
        nodeId: anchor.nodeId,
        currentName: anchor.label,
        suggestedName: `${key}｜${roleLabels[anchor.role]} ${next}`,
      };
    });
  const memories: ProjectMemoryFact[] = [
    { category: 'project', content: `项目：${input.projectName.trim() || '未命名项目'}` },
  ];
  for (const node of input.nodes) {
    const text =
      node.type === 'text-node' || node.type === 'custom-agent'
        ? `${String(node.nodeName || '')} ${String(node.prompt || '')} ${String(node.content || '')}`
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 240)
        : '';
    if (text && RULE_RE.test(text)) memories.push({ category: 'rule', content: text, sourceNodeIds: [node.id] });
  }
  for (const anchor of assetAnchors.filter((anchor) => anchor.role === 'canonical_reference')) {
    memories.push({ category: 'asset', content: `锁定参考：${anchor.label}`, sourceNodeIds: [anchor.nodeId] });
  }
  const currentPhase = phaseFor(input.nodes, assetAnchors);
  const phaseOrder: ProjectPhaseId[] = ['intake', 'concept_exploration', 'key_art_locked', 'model_sheet', 'production', 'review'];
  const currentIndex = phaseOrder.indexOf(currentPhase.id);
  const milestones = phaseOrder.map((id, index) => ({ id, complete: index < currentIndex }));
  const canonical = assetAnchors.find((anchor) => anchor.role === 'canonical_reference');
  const missingPromptNodeIds = outputNodes
    .filter((node) => !String(node.prompt || '').trim())
    .map((node) => node.id);
  const ungroupedOutputNodeIds = assetAnchors
    .filter((anchor) => !anchor.versionGroup && anchor.role !== 'archived')
    .map((anchor) => anchor.nodeId);
  const unconnectedOutputNodeIds = assetAnchors
    .filter((anchor) => anchor.sourceNodeIds.length === 0 && anchor.role !== 'canonical_reference')
    .map((anchor) => anchor.nodeId);
  const qualityChecks: ProjectQualityCheck[] = [
    {
      id: 'canonical-anchor',
      label: '正稿锚点',
      status: canonical ? 'pass' : assetAnchors.length > 0 ? 'blocked' : 'warn',
      details: canonical ? `已锁定 ${canonical.nodeId}` : '尚未确认唯一正稿',
      nodeIds: canonical ? [canonical.nodeId] : undefined,
    },
    {
      id: 'asset-index',
      label: '资产索引',
      status: integrity.unindexedOutputNodeIds.length === 0 ? 'pass' : 'blocked',
      details: integrity.unindexedOutputNodeIds.length === 0
        ? `已索引 ${integrity.indexedOutputCount}/${integrity.generatedOutputCount}`
        : `未索引 ${integrity.unindexedOutputNodeIds.join(', ')}`,
      nodeIds: integrity.unindexedOutputNodeIds.length ? integrity.unindexedOutputNodeIds : undefined,
    },
    {
      id: 'prompt-completeness',
      label: '生成提示词',
      status: missingPromptNodeIds.length === 0 ? 'pass' : 'warn',
      details: missingPromptNodeIds.length === 0 ? '所有生成节点都有提示词' : `${missingPromptNodeIds.length} 个生成节点缺少提示词`,
      nodeIds: missingPromptNodeIds.length ? missingPromptNodeIds : undefined,
    },
    {
      id: 'version-groups',
      label: '方案分组',
      status: ungroupedOutputNodeIds.length === 0 ? 'pass' : 'warn',
      details: ungroupedOutputNodeIds.length === 0 ? `已建立 ${versionGroups.length} 个方案组` : `${ungroupedOutputNodeIds.length} 个输出尚未归入方案组`,
      nodeIds: ungroupedOutputNodeIds.length ? ungroupedOutputNodeIds : undefined,
    },
    {
      id: 'reference-lineage',
      label: '参考血缘',
      status: unconnectedOutputNodeIds.length === 0 && integrity.multiReferenceOutputNodeIds.length === 0 ? 'pass' : 'warn',
      details: unconnectedOutputNodeIds.length > 0
        ? `${unconnectedOutputNodeIds.length} 个输出缺少参考来源`
        : integrity.multiReferenceOutputNodeIds.length > 0
          ? `${integrity.multiReferenceOutputNodeIds.length} 个输出使用多参考；需确认是否保留多参考策略`
          : '生成结果均可追溯参考来源',
      nodeIds: unconnectedOutputNodeIds.length
        ? unconnectedOutputNodeIds
        : integrity.multiReferenceOutputNodeIds.length ? integrity.multiReferenceOutputNodeIds : undefined,
    },
    {
      id: 'naming',
      label: '命名规范',
      status: integrity.genericNameNodeIds.length === 0 ? 'pass' : 'warn',
      details: integrity.genericNameNodeIds.length === 0 ? '资产命名清晰' : `${integrity.genericNameNodeIds.length} 个输出仍使用通用名称`,
      nodeIds: integrity.genericNameNodeIds.length ? integrity.genericNameNodeIds : undefined,
    },
    {
      id: 'semantic-source-names',
      label: '素材名称可读性',
      status: integrity.technicalIdNameNodeIds.length === 0 ? 'pass' : 'warn',
      details: integrity.technicalIdNameNodeIds.length === 0
        ? '素材名称可读'
        : `${integrity.technicalIdNameNodeIds.length} 个素材使用技术 ID，建议补充语义化名称`,
      nodeIds: integrity.technicalIdNameNodeIds.length ? integrity.technicalIdNameNodeIds : undefined,
    },
    {
      id: 'text-encoding',
      label: '文本编码',
      status: integrity.encodingAnomalyNodeIds.length === 0 ? 'pass' : 'warn',
      details: integrity.encodingAnomalyNodeIds.length === 0
        ? '未检测到替换字符或已知乱码标记'
        : `${integrity.encodingAnomalyNodeIds.length} 个节点疑似存在编码异常`,
      nodeIds: integrity.encodingAnomalyNodeIds.length ? integrity.encodingAnomalyNodeIds : undefined,
    },
  ];
  const risks: string[] = [];
  if (assetAnchors.length > 0 && !canonical) risks.push('已有候选输出，但没有标记“正稿/定稿/锁定”；继续衍生前应让用户确认唯一参考。');
  if (canonical && canonical.sourceNodeIds.length === 0) risks.push('锁定参考没有可追溯上游来源；后续生成仍可使用它，但资产血缘不完整。');
  if (integrity.unindexedOutputNodeIds.length > 0) risks.push(`有 ${integrity.unindexedOutputNodeIds.length} 个生成结果未纳入资产索引：${integrity.unindexedOutputNodeIds.join(', ')}。`);
  if (integrity.multipleCanonicalNodeIds.length > 0) risks.push(`存在多个正稿锚点：${integrity.multipleCanonicalNodeIds.join(', ')}。请保留唯一正稿或按方案组明确主参考。`);
  if (integrity.genericNameNodeIds.length > 0) risks.push(`有 ${integrity.genericNameNodeIds.length} 个候选仍使用通用名称；建议建立方案组并补充用途命名。`);
  const nextStep = canonical
    ? `以 ${canonical.nodeId} 为唯一参考，先询问用户确认后再创建下一阶段衍生节点。`
    : assetAnchors.length > 0
      ? '展示候选结果并请用户标记一张为正稿，随后才进入衍生制作。'
      : '先补齐项目目标、视觉规则与第一轮概念探索。';
  return {
    projectId: input.projectId ? String(input.projectId) : null,
    currentPhase,
    milestones,
    memories: memories.slice(0, 12),
    lineage,
    assetAnchors,
    versionGroups,
    integrity,
    qualityChecks,
    nextStep,
    risks,
  };
}
