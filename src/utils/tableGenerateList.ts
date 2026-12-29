import type { CanvasNode, Connection } from '../types';
import type { DynamicTableRow } from './tableTextParser';
import { createNode } from './nodeFactory';
import { collectReferenceUrlsFromSourceNode, isValidReferenceUrl } from './resolveNodeReferenceUrl';
import { getCanvasNodeThumbSyncUrl } from './canvasNodeThumbUrl';
import { planCanvasAgentParallelPlacement } from './canvasAgentTaskShape';
import { isSafeMediaElementSrc } from './compactGenVersions';
import { TABLE_PROMPT_COLUMN } from '../services/tableClassification.service';
import { taskRuntimeStore } from '../stores/taskRuntimeStore';
import { applyReferenceStripOrder } from './connectedReferenceStripUtils';
import {
  extractTextFromTextNode,
  readTextNodeLocalDisplayText,
  resolveGenNodeTextFromUpstream,
} from './genNodeUpstreamText';

const IMAGE_TYPES = new Set(['input-image', 'gen-image', 'preview']);
const TEXT_TYPES = new Set(['text-node', 'novel-input', 'custom-agent']);

export type TableImageChannel = {
  id: string;
  mode: 'sequence' | 'shared';
  nodeIds: string[];
  label: string;
};

export type TableBatchRow = {
  id: string;
  rowNumber: number;
  prompt: string;
  mediaNodeIds: string[];
  missingMedia?: boolean;
};

export type TableRowImageBindings = Record<string, Record<string, string[]>>;

function plainNodeText(raw: string): string {
  const text = String(raw || '');
  if (!text.includes('<')) return text.trim();
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/** 文字节点正文：显示稿比 settings.text 更长时，用用户实际看到的那份。 */
export function readTableUpstreamText(
  tableId: string,
  nodes: CanvasNode[],
  connections: Connection[],
): string {
  const aggregated = resolveGenNodeTextFromUpstream({ nodeId: tableId, connections, nodes });
  const bodies: string[] = [];
  for (const conn of connections) {
    if (conn.to !== tableId) continue;
    if (conn.inputType && conn.inputType !== 'default' && conn.inputType !== 'veo_start' && conn.inputType !== 'veo_end') continue;
    const source = nodes.find((node) => node.id === conn.from);
    if (!source || (source.type !== 'text-node' && source.type !== 'novel-input' && source.type !== 'custom-agent')) continue;
    const stored = source.type === 'custom-agent'
      ? String(source.settings?.outputContent || '')
      : extractTextFromTextNode(source);
    const display = readTextNodeLocalDisplayText(source.settings as Record<string, unknown> | undefined);
    const body = plainNodeText(display.trim().length > stored.trim().length ? display : stored);
    if (body) bodies.push(body);
  }
  const joined = bodies.join('\n\n');
  return joined.length >= aggregated.trim().length ? joined : aggregated.trim();
}

/**
 * 上游已经写好「图N / 画面设计 / 英文提示词」时直接拆行，不交给模型改写。
 * 画面提示词用原文英文提示词。
 */
export function extractSeriesTable(text: string): { columns: string[]; rows: DynamicTableRow[] } | null {
  const source = plainNodeText(text);
  const style = source.match(/风格基底[\s\S]{0,40}?`([^`]+)`/)?.[1]?.trim() || '';
  const chunks = source.split(/\n(?=###\s*图\s*\d+)/);
  const rows: DynamicTableRow[] = [];
  chunks.forEach((chunk, index) => {
    const title = chunk.match(/###\s*(图\s*\d+[^\n]*)/)?.[1]?.replace(/\*\*/g, '').trim();
    if (!title) return;
    const design = chunk.match(/画面设计\**[：:]\s*([\s\S]*?)(?=\n-\s+\*\*|\n###|\n---|$)/)?.[1]?.replace(/\*\*/g, '').trim() || '';
    const english = chunk.match(/英文提示词\**[：:]?\s*\n?([\s\S]*?)(?=\n---|\n###|$)/)?.[1]
      ?.replace(/^>\s?/gm, '')
      .replace(/^`|`$/g, '')
      .trim() || '';
    let prompt = english || design;
    if (!prompt) return;
    if (style && !prompt.includes(style.slice(0, 24))) prompt = `${prompt} ${style}`.trim();
    rows.push({
      id: `row-series-${index + 1}`,
      名称: title,
      画面设计: design,
      [TABLE_PROMPT_COLUMN]: prompt,
    });
  });
  if (!rows.length) return null;
  return { columns: ['名称', '画面设计', TABLE_PROMPT_COLUMN], rows };
}

export type TableUpstreamChip = {
  id: string;
  kind: 'image' | 'text' | 'agent';
  label: string;
  snippet: string;
  thumb: string;
};

function nodeBody(node: CanvasNode): string {
  if (node.type === 'custom-agent') return plainNodeText(String(node.settings?.outputContent || ''));
  const stored = extractTextFromTextNode(node);
  const display = readTextNodeLocalDisplayText(node.settings as Record<string, unknown> | undefined);
  return plainNodeText(display.trim().length > stored.trim().length ? display : stored);
}

/** 预览与实际分发共用素材来源和顺序。 */
export function listTableUpstreamChips(
  tableId: string,
  nodes: CanvasNode[],
  connections: Connection[],
): TableUpstreamChip[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chips: TableUpstreamChip[] = [];
  const seen = new Set<string>();
  const pushImage = (node: CanvasNode | undefined) => {
    if (!node || !IMAGE_TYPES.has(node.type) || seen.has(node.id)) return;
    seen.add(node.id);
    chips.push({
      id: node.id,
      kind: 'image',
      label: node.nodeName || '图片',
      snippet: '',
      thumb: tableChannelPreviewUrl(node),
    });
  };
  for (const conn of connections) {
    if (conn.to !== tableId) continue;
    if (conn.inputType && conn.inputType !== 'default') continue;
    const ids = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
    for (const id of ids) {
      const source = byId.get(id);
      if (!source || seen.has(`node:${source.id}`)) continue;
      if (IMAGE_TYPES.has(source.type)) {
        continue;
      }
      if (source.type !== 'text-node' && source.type !== 'novel-input' && source.type !== 'custom-agent') continue;
      seen.add(`node:${source.id}`);
      const body = nodeBody(source).replace(/\s+/g, ' ').trim();
      chips.push({
        id: source.id,
        kind: source.type === 'custom-agent' ? 'agent' : 'text',
        label: source.nodeName || (source.type === 'custom-agent' ? 'Agent' : '文本'),
        snippet: body.slice(0, 36),
        thumb: '',
      });
    }
  }
  for (const channel of listTableImageChannels(tableId, nodes, connections)) {
    for (const id of channel.nodeIds) pushImage(byId.get(id));
  }
  return chips;
}

export function isGenerateListTable(node: CanvasNode | undefined | null): boolean {
  return node?.type === 'table-editor-node' && node.settings?.tableMode === 'generate-list';
}

export function listTableImageChannels(
  tableId: string,
  nodes: CanvasNode[],
  connections: Connection[],
): TableImageChannel[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const channels: TableImageChannel[] = [];
  const visited = new Set<string>();
  const seenChannels = new Set<string>();
  const incoming = new Map<string, Connection[]>();
  for (const conn of connections) {
    if (conn.inputType && conn.inputType !== 'default') continue;
    const list = incoming.get(conn.to) || [];
    list.push(conn);
    incoming.set(conn.to, list);
  }
  const add = (id: string, ids: string[], shared: boolean) => {
    const nodeIds = [...new Set(ids)];
    if (!nodeIds.length) return;
    const key = `${shared}:${nodeIds.join('|')}`;
    if (seenChannels.has(key)) return;
    seenChannels.add(key);
    channels.push({ id, nodeIds, mode: shared ? 'shared' : 'sequence', label: shared ? '共享' : '逐行' });
  };
  const visit = (targetId: string) => {
    if (visited.has(targetId)) return;
    visited.add(targetId);
    const inputs = incoming.get(targetId) || [];
    const imageInputs = inputs.map(conn => ({
      conn,
      ids: (conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from])
        .filter(id => IMAGE_TYPES.has(byId.get(id)?.type || '')),
    })).filter(input => input.ids.length);
    if (targetId === tableId) {
      for (const { conn, ids } of imageInputs) {
        add(`connection:${conn.id}`, ids, ids.length === 1 || conn.referenceRole === 'style' || conn.referenceRole === 'scene');
      }
    } else {
      // Agent 的逐张连线属于同一素材序列；显式风格/场景参考另作共享通道。
      const materialIds = [...new Set(imageInputs.filter(({ conn }) => conn.referenceRole !== 'style' && conn.referenceRole !== 'scene').flatMap(input => input.ids))];
      const buckets = new Map<string, string[]>();
      const urls = materialIds.map(id => {
        const url = collectReferenceUrlsFromSourceNode(byId.get(id))[0] || id;
        buckets.set(url, [...(buckets.get(url) || []), id]);
        return url;
      });
      const order = byId.get(targetId)?.settings?.inputItemOrder as string[] | undefined;
      const orderedIds = applyReferenceStripOrder(urls, order).map(url => buckets.get(url)!.shift()!);
      add(`source:${targetId}:materials`, orderedIds, materialIds.length === 1);
      for (const { conn, ids } of imageInputs) {
        if (conn.referenceRole === 'style' || conn.referenceRole === 'scene') add(`connection:${conn.id}`, ids, true);
      }
    }
    for (const conn of inputs) {
      for (const id of conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from]) {
        if (TEXT_TYPES.has(byId.get(id)?.type || '')) visit(id);
      }
    }
  };
  visit(tableId);
  return channels;
}

export function describeTableChannels(channels: TableImageChannel[], nodes: CanvasNode[]): string {
  if (!channels.length) return '';
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const lines = ['输入素材层级（先按来源通道，再按通道内顺序）：'];
  channels.forEach((channel, index) => {
    const names = channel.nodeIds.map((id, itemIndex) => {
      const node = byId.get(id);
      return `输入${index + 1}-第${itemIndex + 1}张（${node?.nodeName || id}）`;
    }).join('、');
    const shape = channel.mode === 'sequence'
      ? `图片组，共 ${channel.nodeIds.length} 张；第 N 行只用第 N 张`
      : '每一行共用';
    lines.push(`输入${index + 1}（${channel.label}）：${shape}；包含 ${names}`);
  });
  lines.push('一组商品图按行对应。单张风格图每一行都用。风格图只借版式和配色，不搬商品外观。');
  return lines.join('\n');
}

function channelNodeIdsAt(channel: TableImageChannel, rowIndex: number): string[] {
  if (channel.mode === 'sequence') {
    const id = channel.nodeIds[rowIndex];
    return id ? [id] : [];
  }
  return channel.nodeIds;
}

/** 按行 ID 保存绑定，删行或重排后不把后一行的提示词配给前一张图。 */
export function resolveTableRowImageBindings(table: CanvasNode, channels: TableImageChannel[]): TableRowImageBindings {
  const saved = (table.settings?.tableRowImageBindings as TableRowImageBindings | undefined) || {};
  const rows = (table.settings?.tableRows as Array<Record<string, string>> | undefined) || [];
  return Object.fromEntries(rows.map((row, index) => {
    const rowId = String(row.id || `row-${index}`);
    return [rowId, Object.fromEntries(channels.filter(channel => channel.mode === 'sequence' || Array.isArray(saved[rowId]?.[channel.id])).map(channel => {
      const bound = saved[rowId]?.[channel.id];
      // 保留用户确认的节点绑定，失效时留空而非挪用另一张图；同节点换图仍使用最新原图。
      const ids = Array.isArray(bound)
        ? bound.filter(id => channel.nodeIds.includes(id))
        : channelNodeIdsAt(channel, index);
      return [channel.id, ids];
    }))];
  }));
}

export function rowPaintPrompt(row: Record<string, string>, columns: string[]): string {
  const direct = String(row[TABLE_PROMPT_COLUMN] || '').trim();
  if (direct) return direct;
  return columns.map((col) => String(row[col] || '').trim()).filter(Boolean).join('\n');
}

export function buildTableBatchRows(
  table: CanvasNode,
  nodes: CanvasNode[],
  connections: Connection[],
): TableBatchRow[] {
  const columns = (table.settings?.tableColumns as string[] | undefined) || [];
  const rows = (table.settings?.tableRows as Array<Record<string, string>> | undefined) || [];
  const channels = listTableImageChannels(table.id, nodes, connections);
  const bindings = resolveTableRowImageBindings(table, channels);
  return rows.map((row, index) => {
    const id = String(row.id || `row-${index}`);
    const mediaNodeIds: string[] = [];
    for (const channel of channels) {
      for (const mediaId of bindings[id][channel.id] ?? channel.nodeIds) {
        if (!mediaNodeIds.includes(mediaId)) mediaNodeIds.push(mediaId);
      }
    }
    return {
      id,
      rowNumber: index + 1,
      prompt: rowPaintPrompt(row, columns),
      mediaNodeIds,
      missingMedia: channels.some(channel => !(bindings[id][channel.id] ?? channel.nodeIds).length)
        || mediaNodeIds.some(mediaId => !collectReferenceUrlsFromSourceNode(nodes.find(node => node.id === mediaId)).length),
    };
  });
}

export function isTableBatchRowRunnable(row: TableBatchRow): boolean {
  return !row.missingMedia && Boolean(row.prompt.trim() || row.mediaNodeIds.length);
}

export function findUpstreamGenerateListTable(
  nodeId: string,
  nodes: CanvasNode[],
  connections: Connection[],
): CanvasNode | null {
  for (const conn of connections) {
    if (conn.to !== nodeId) continue;
    if (conn.inputType && conn.inputType !== 'default') continue;
    const source = nodes.find((node) => node.id === conn.from);
    if (isGenerateListTable(source)) return source || null;
  }
  return null;
}

export function tableChannelPreviewUrl(node: CanvasNode | undefined): string {
  if (!node) return '';
  const sync = getCanvasNodeThumbSyncUrl(node);
  if (isSafeMediaElementSrc(sync)) return sync;
  const thumb = String(node.thumbnailUrl || '').trim();
  if (isSafeMediaElementSrc(thumb)) return thumb;
  return collectReferenceUrlsFromSourceNode(node).find((url) => isSafeMediaElementSrc(url)) || '';
}

function nodeDisplayThumb(node: CanvasNode | undefined): string {
  if (!node) return '';
  const thumb = tableChannelPreviewUrl(node);
  if (isSafeMediaElementSrc(thumb)) return thumb;
  return collectReferenceUrlsFromSourceNode(node).find((url) => isSafeMediaElementSrc(url)) || '';
}

function urlsFromNodeIds(ids: string[], nodes: CanvasNode[]): string[] {
  const urls: string[] = [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const id of ids) {
    for (const url of collectReferenceUrlsFromSourceNode(byId.get(id))) {
      if (url && !urls.includes(url)) urls.push(url);
    }
  }
  return urls;
}

/** 绘画节点上已连的图片（不含表格）作为每一行共用的参考。 */
export function sharedPaintReferenceUrls(
  paintId: string,
  nodes: CanvasNode[],
  connections: Connection[],
): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ids: string[] = [];
  for (const conn of connections) {
    if (conn.to !== paintId) continue;
    if (conn.inputType && conn.inputType !== 'default') continue;
    const rawIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
    for (const id of rawIds) {
      if (IMAGE_TYPES.has(byId.get(id)?.type || '') && !ids.includes(id)) ids.push(id);
    }
  }
  const baked = ((byId.get(paintId)?.settings?.referenceImages as string[] | undefined) || [])
    .map((url) => String(url || '').trim())
    .filter(Boolean);
  return [...urlsFromNodeIds(ids, nodes), ...baked].filter((url, index, all) => all.indexOf(url) === index);
}

export function selectedTableBatchRows(paint: CanvasNode, rows: TableBatchRow[]): TableBatchRow[] {
  const runnable = rows.filter(isTableBatchRowRunnable);
  const stored = paint.settings?.tableBatchSelectedRowIds;
  if (!Array.isArray(stored)) return runnable;
  const picked = new Set(stored.map((id) => String(id)));
  return runnable.filter((row) => picked.has(row.id));
}

function rowStillGenerating(nodes: CanvasNode[], sourceId: string, rowId: string): boolean {
  return nodes.some((node) => {
    const settings = node.settings;
    if (settings?._tableBatchSourceId !== sourceId || settings?._tableBatchRowId !== rowId) return false;
    const runtime = taskRuntimeStore.getNodeSnapshot(node.id);
    if (runtime.status !== 'idle') return runtime.status === 'generating';
    return Boolean(node.isGenerating || settings.isGenerating);
  });
}

const COPY_KEYS = [
  'model', 'ratio', 'resolution', 'quality', 'platformGroup',
  'gptImage2Resolution', 'gptImage2AspectRatio', 'gptImageQuality', 'gptImageBackground',
  'seedreamBackground',
] as const;

/** 在绘画节点右侧铺任务卡。不连线。仅跳过仍在生成的行，后续批次接在旧卡下方。 */
export function planTableBatchCards(input: {
  source: CanvasNode;
  rows: TableBatchRow[];
  nodes: CanvasNode[];
  connections: Connection[];
  generateId: () => string;
}): CanvasNode[] {
  const chosen = selectedTableBatchRows(input.source, input.rows).filter(
    (row) => !rowStillGenerating(input.nodes, input.source.id, row.id),
  );
  if (!chosen.length) return [];
  const shared = sharedPaintReferenceUrls(input.source.id, input.nodes, input.connections);
  const sourceSettings = input.source.settings || {};
  const referenceThumbs = new Map(Object.entries(
    (sourceSettings.referenceImageThumbnails as Record<string, string> | undefined) || {},
  ));
  const referenceNodeIds = new Set([
    ...chosen.flatMap(row => row.mediaNodeIds),
    ...input.connections
      .filter(conn => conn.to === input.source.id && (!conn.inputType || conn.inputType === 'default'))
      .flatMap(conn => conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from]),
  ]);
  for (const id of referenceNodeIds) {
    const source = input.nodes.find(node => node.id === id);
    if (!source || !IMAGE_TYPES.has(source.type)) continue;
    const thumb = nodeDisplayThumb(source);
    if (!thumb) continue;
    for (const url of collectReferenceUrlsFromSourceNode(source)) referenceThumbs.set(url, thumb);
  }
  const copied: Record<string, unknown> = { _agentExplicitGenPrefs: true, batchSize: 1, batchCount: 1 };
  for (const key of COPY_KEYS) {
    if (sourceSettings[key] !== undefined) copied[key] = sourceSettings[key];
  }
  const origin = {
    x: input.source.x + (input.source.width || 250) + 32,
    y: input.nodes.reduce((bottom, node) => node.settings?._tableBatchSourceId === input.source.id
      ? Math.max(bottom, node.y + (node.height || 250) + 100)
      : bottom, input.source.y),
  };
  return chosen.map((row) => {
    const fromMedia = row.mediaNodeIds.map((id) => {
      const source = input.nodes.find((node) => node.id === id);
      const raw = collectReferenceUrlsFromSourceNode(source)[0] || '';
      const thumb = nodeDisplayThumb(source);
      if (isValidReferenceUrl(raw)) return raw;
      return thumb;
    }).filter(Boolean);
    const referenceImages = [...fromMedia, ...shared]
      .map((url) => String(url || '').trim())
      .filter((url, index, all) => isValidReferenceUrl(url) && all.indexOf(url) === index);
    const referenceImageThumbnails = Object.fromEntries(referenceImages.flatMap(url => {
      const thumb = referenceThumbs.get(url);
      return thumb && thumb !== url ? [[url, thumb]] : [];
    }));
    const connectedThumb = input.connections
      .filter((conn) => conn.to === input.source.id)
      .flatMap((conn) => (conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from]))
      .map((id) => nodeDisplayThumb(input.nodes.find((node) => node.id === id)))
      .find((url) => isSafeMediaElementSrc(url));
    const preview =
      row.mediaNodeIds
        .map((id) => nodeDisplayThumb(input.nodes.find((node) => node.id === id)))
        .find((url) => isSafeMediaElementSrc(url)) ||
      connectedThumb ||
      referenceImages.find((url) => isSafeMediaElementSrc(url)) ||
      '';
    const prompt = row.prompt.trim() || '以参考图为商品主体，保持其外观。';
    const card = createNode(
      input.generateId(),
      'gen-image',
      origin.x,
      origin.y,
      `第${row.rowNumber}行`,
      {
        ...copied,
        referenceImages,
        referenceImageThumbnails,
        inputImageOrder: referenceImages,
        _tableBatchSourceId: input.source.id,
        _tableBatchRowId: row.id,
        _tableBatchRowNumber: row.rowNumber,
        _agentTaskText: prompt,
        // 不写入 content：开跑会把已有成片清掉，参考图缩略图要留在这个字段里
        ...(preview ? { _batchReferenceThumb: preview } : {}),
      },
      input.nodes,
    );
    const placed = planCanvasAgentParallelPlacement({
      origin,
      cell: { width: card.width || 250, height: card.height || 250 },
      index: row.rowNumber - 1,
      rowCapacity: 3,
    });
    card.x = placed.x;
    card.y = placed.y;
    card.prompt = prompt;
    card.isGenerating = true;
    if (card.settings) card.settings.isGenerating = true;
    return card;
  });
}
