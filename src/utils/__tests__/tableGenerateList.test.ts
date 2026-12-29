import { afterEach, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { buildTableBatchRows, extractSeriesTable, isTableBatchRowRunnable, listTableImageChannels, listTableUpstreamChips, planTableBatchCards, resolveTableRowImageBindings, rowPaintPrompt } from '../tableGenerateList';
import { mergeReferenceImageUrlsForGeneration } from '../../hooks/useGeneration/generationRequestSupport';

vi.mock('../mediaHostingOss', async (importOriginal) => ({
  ...await importOriginal<typeof import('../mediaHostingOss')>(),
  isGlobalOssUploadEnabled: () => true,
  getMediaHostingProvider: () => 'qiniu',
}));

const image = (id: string): CanvasNode => ({
  id, type: 'input-image', x: 0, y: 0, width: 100, height: 100, content: `https://example.com/${id}.png`,
});

const table = (): CanvasNode => ({
  id: 'table', type: 'table-editor-node', x: 0, y: 0, width: 400, height: 300,
  settings: {
    tableMode: 'generate-list',
    tableColumns: ['画面提示词', '商品名'],
    tableRows: [
      { id: 'a', 画面提示词: '白底，商品一', 商品名: '杯' },
      { id: 'b', 画面提示词: '', 商品名: '壶' },
    ],
  },
});

it('一组图逐行，单张风格图共享', () => {
  const nodes = [image('style'), image('p1'), image('p2'), table()];
  const connections: Connection[] = [
    { id: 'c1', from: 'style', to: 'table', referenceRole: 'style' },
    { id: 'c2', from: 'p1', to: 'table', fromGroupNodeIds: ['p1', 'p2'] },
  ];
  const channels = listTableImageChannels('table', nodes, connections);
  expect(channels.map((channel) => channel.mode)).toEqual(['shared', 'sequence']);
  const rows = buildTableBatchRows(table(), nodes, connections);
  expect(rows[0].mediaNodeIds).toEqual(['style', 'p1']);
  expect(rows[1].mediaNodeIds).toEqual(['style', 'p2']);
  expect(rows[1].prompt).toBe('壶');
});

it('Agent 的独立素材连线按参考条顺序逐行下发，风格图共用，生成请求保持图词配对', () => {
  const agent: CanvasNode = { id: 'agent', type: 'custom-agent', x: 0, y: 0, width: 100, height: 100,
    settings: { inputItemOrder: ['https://example.com/p2.png', 'https://example.com/p1.png'], outputContent: '两条商品提示词' } };
  const paint: CanvasNode = { id: 'paint', type: 'gen-image', x: 500, y: 0, width: 250, height: 250 };
  const nodes = [table(), agent, paint, image('p1'), image('p2'), image('style')];
  const connections: Connection[] = [
    { id: 'p1-agent', from: 'p1', to: 'agent' },
    { id: 'p2-agent', from: 'p2', to: 'agent' },
    { id: 'style-agent', from: 'style', to: 'agent', referenceRole: 'style' },
    { id: 'agent-table', from: 'agent', to: 'table' },
    { id: 'table-paint', from: 'table', to: 'paint' },
  ];
  const rows = buildTableBatchRows(nodes[0], nodes, connections);
  expect(rows.map(row => row.mediaNodeIds)).toEqual([['p2', 'style'], ['p1', 'style']]);
  expect(listTableUpstreamChips('table', nodes, connections).filter(chip => chip.kind === 'image').map(chip => chip.id))
    .toEqual(['p2', 'p1', 'style']);
  let id = 0;
  const cards = planTableBatchCards({ source: paint, rows, nodes, connections, generateId: () => `card-${++id}` });
  expect(cards.map(card => ({ prompt: card.prompt, images: mergeReferenceImageUrlsForGeneration(card, () => []) })))
    .toEqual([
      { prompt: '白底，商品一', images: ['https://example.com/p2.png', 'https://example.com/style.png'] },
      { prompt: '壶', images: ['https://example.com/p1.png', 'https://example.com/style.png'] },
    ]);
});

it('间接素材去重且阻断循环，专用非默认输入不混入分发', () => {
  const agent: CanvasNode = { id: 'agent', type: 'custom-agent', x: 0, y: 0, width: 100, height: 100 };
  const text: CanvasNode = { ...agent, id: 'text', type: 'text-node' };
  const nodes = [table(), agent, text, image('p1'), image('p2'), image('ignored')];
  const connections: Connection[] = [
    { id: 'pics', from: 'p1', fromGroupNodeIds: ['p1', 'p2'], to: 'agent' },
    { id: 'agent-text', from: 'agent', to: 'text' },
    { id: 'text-agent', from: 'text', to: 'agent' },
    { id: 'text-table', from: 'text', to: 'table' },
    { id: 'agent-table', from: 'agent', to: 'table' },
    { id: 'ignored', from: 'ignored', to: 'agent', inputType: 'sref' },
  ];
  expect(buildTableBatchRows(nodes[0], nodes, connections).map(row => row.mediaNodeIds)).toEqual([['p1'], ['p2']]);
});

it('保存行绑定后删除前一行、重载、源图换序均不会串图，手动绑定优先', () => {
  const sourceTable = table();
  const nodes = [sourceTable, image('p1'), image('p2')];
  const connections: Connection[] = [{ id: 'pics', from: 'p1', fromGroupNodeIds: ['p1', 'p2'], to: 'table' }];
  const channels = listTableImageChannels('table', nodes, connections);
  sourceTable.settings!.tableRowImageBindings = resolveTableRowImageBindings(sourceTable, channels);
  sourceTable.settings!.tableRows = (sourceTable.settings!.tableRows as Record<string, string>[]).slice(1);
  const restored = JSON.parse(JSON.stringify(sourceTable));
  connections[0].fromGroupNodeIds = ['p2', 'p1'];
  expect(buildTableBatchRows(restored, nodes, connections)[0].mediaNodeIds).toEqual(['p2']);
  restored.settings.tableRowImageBindings.b[channels[0].id] = ['p1'];
  expect(buildTableBatchRows(restored, nodes, connections)[0].mediaNodeIds).toEqual(['p1']);
  const paint: CanvasNode = { ...image('paint'), type: 'gen-image' };
  const plan = () => planTableBatchCards({ source: paint, rows: buildTableBatchRows(restored, nodes, connections), nodes, connections, generateId: () => 'card' });
  const oldCard = plan()[0];
  nodes[1] = { ...nodes[1], content: 'https://example.com/replaced.png', thumbnailUrl: 'https://example.com/thumb.png' };
  expect(plan()[0].settings?.referenceImages).toEqual(['https://example.com/replaced.png']);
  expect(oldCard.settings?.referenceImages).toEqual(['https://example.com/p1.png']);
});

it('素材不足或绑定素材失效时不挪用其它行图片，也不降为纯文字生成', () => {
  const sourceTable = table();
  const nodes = [sourceTable, image('p1'), image('p2')];
  const connections: Connection[] = [{ id: 'pics', from: 'p1', fromGroupNodeIds: ['p1', 'p2'], to: 'table' }];
  sourceTable.settings!.tableRowImageBindings = resolveTableRowImageBindings(sourceTable, listTableImageChannels('table', nodes, connections));
  connections[0].fromGroupNodeIds = ['p1'];
  const rows = buildTableBatchRows(sourceTable, nodes, connections);
  expect(rows[1].mediaNodeIds).toEqual([]);
  expect(isTableBatchRowRunnable(rows[1])).toBe(false);
  nodes[1] = { ...nodes[1], content: undefined };
  expect(buildTableBatchRows(sourceTable, nodes, connections).some(isTableBatchRowRunnable)).toBe(false);
  connections[0].fromGroupNodeIds = ['p1', 'p2'];
  (sourceTable.settings!.tableRows as Record<string, string>[]).push({ id: 'c', 画面提示词: '第三行' });
  expect(isTableBatchRowRunnable(buildTableBatchRows(sourceTable, nodes, connections)[2])).toBe(false);
});

it('部分素材经不同路径重复输入时保留序列槽位，只在同一行内去重', () => {
  const agent: CanvasNode = { ...image('agent'), type: 'custom-agent' };
  const nodes = [table(), agent, image('p1'), image('p2')];
  const connections: Connection[] = [
    { id: 'shared', from: 'p1', to: 'table' },
    { id: 'pics', from: 'p1', fromGroupNodeIds: ['p1', 'p2'], to: 'agent' },
    { id: 'agent-table', from: 'agent', to: 'table' },
  ];
  expect(buildTableBatchRows(nodes[0], nodes, connections).map(row => row.mediaNodeIds)).toEqual([['p1'], ['p1', 'p2']]);
});

it('共享参考组更新后所有行使用最新参考，不受逐行素材绑定影响', () => {
  const sourceTable = table();
  const nodes = [sourceTable, image('p1'), image('p2'), image('style1'), image('style2')];
  const connections: Connection[] = [
    { id: 'pics', from: 'p1', fromGroupNodeIds: ['p1', 'p2'], to: 'table' },
    { id: 'style', from: 'style1', fromGroupNodeIds: ['style1'], to: 'table', referenceRole: 'style' },
  ];
  sourceTable.settings!.tableRowImageBindings = resolveTableRowImageBindings(sourceTable, listTableImageChannels('table', nodes, connections));
  connections[1].fromGroupNodeIds = ['style1', 'style2'];
  expect(buildTableBatchRows(sourceTable, nodes, connections).map(row => row.mediaNodeIds)).toEqual([['p1', 'style1', 'style2'], ['p2', 'style1', 'style2']]);
});

it('按上游原文拆出英文提示词，不改写成设计指令', () => {
  const text = `### 系列统一风格核心参数
> **风格基底**：\`children's picture book illustration, naive crayon art style\`

### 图1：经典口红展示
- **画面设计**：圆滚滚的黑色毛绒小猫抱着口红。
- **英文提示词**：
> A chubby black cat holding a lipstick, children's picture book illustration, naive crayon art style

### 图2：精致香水特写
- **画面设计**：黑猫轻嗅香水瓶。
- **英文提示词**：
> A cute black cat sniffing a perfume bottle, naive crayon texture
`;
  const table = extractSeriesTable(text);
  expect(table?.rows).toHaveLength(2);
  expect(table?.rows[0]?.画面提示词).toContain('holding a lipstick');
  expect(table?.rows[0]?.画面提示词).not.toContain('设计指令');
  expect(table?.rows[1]?.画面设计).toBe('黑猫轻嗅香水瓶。');
});

it('画面提示词优先，否则拼接其它列', () => {
  expect(rowPaintPrompt({ 画面提示词: '直接用', 商品名: '杯' }, ['画面提示词', '商品名'])).toBe('直接用');
  expect(rowPaintPrompt({ 商品名: '壶' }, ['商品名'])).toBe('壶');
});

afterEach(() => taskRuntimeStore.reset());

it('批量任务保留每张原图对应的缩略图，共享图一起下发且生成仍使用原图', () => {
  const full = (id: string) => `https://qiaodoumayijiang.online/canvas-materials/images/${id}.png`;
  const thumb = (id: string) => `https://qiaodoumayijiang.online/canvas-materials/thumbnails/${id}-list.webp`;
  const product: CanvasNode = { ...image('product'), content: thumb('product'), settings: { _ossRemoteUrl: full('product'), _ossThumbnailUrl: thumb('product') } };
  const style: CanvasNode = { ...image('style'), content: thumb('style'), settings: { _ossRemoteUrl: full('style'), _ossThumbnailUrl: thumb('style') } };
  const paint: CanvasNode = { ...image('paint'), type: 'gen-image', settings: {
    referenceImages: [full('baked')], referenceImageThumbnails: { [full('baked')]: thumb('baked'), unrelated: 'unused' },
  } };
  const nodes = [product, style, paint];
  const connections: Connection[] = [{ id: 'style-paint', from: 'style', to: 'paint' }];
  const [card] = planTableBatchCards({ source: paint, nodes, connections, rows: [{ id: 'row', rowNumber: 1, prompt: '保留商品外观', mediaNodeIds: ['product'] }], generateId: () => 'card' });
  expect(card.settings?.referenceImageThumbnails).toEqual({ [full('product')]: thumb('product'), [full('style')]: thumb('style'), [full('baked')]: thumb('baked') });
  expect(mergeReferenceImageUrlsForGeneration(card, () => [])).toEqual([full('product'), full('style'), full('baked')]);
  expect(JSON.parse(JSON.stringify(card)).settings.referenceImageThumbnails).toEqual(card.settings?.referenceImageThumbnails);
});

it('已完成的行可再次铺卡，保留旧图并避开旧批次，新卡不连线', () => {
  const paint: CanvasNode = {
    id: 'paint', type: 'gen-image', x: 10, y: 20, width: 250, height: 250,
    settings: { model: 'nano-banana', ratio: '1:1', resolution: '2K' },
  };
  const sent: CanvasNode = {
    id: 'sent', type: 'gen-image', x: 0, y: 0, width: 250, height: 250, content: 'https://example.com/out.png',
    settings: { _tableBatchSourceId: 'paint', _tableBatchRowId: 'a' },
  };
  const nodes = [image('style'), table(), paint, sent];
  const connections: Connection[] = [
    { id: 'c1', from: 'style', to: 'table', referenceRole: 'style' },
    { id: 'c2', from: 'table', to: 'paint' },
  ];
  let n = 0;
  const cards = planTableBatchCards({
    source: paint,
    rows: buildTableBatchRows(table(), nodes, connections),
    nodes,
    connections,
    generateId: () => `new-${n++}`,
  });
  expect(cards.map((card) => card.settings?._tableBatchRowId)).toEqual(['a', 'b']);
  expect(cards[0].prompt).toBe('白底，商品一');
  expect(cards[0].content).toBeFalsy();
  expect(cards[0].settings?._batchReferenceThumb).toBe('https://example.com/style.png');
  expect(cards[0].x).toBeGreaterThan(paint.x + paint.width);
  expect(cards[0].y).toBeGreaterThan(sent.y + sent.height);
  expect(sent.content).toBe('https://example.com/out.png');
  expect(connections.some((conn) => conn.to === cards[0].id)).toBe(false);
});

it('只跳过仍在生成的行，失败和完成后按当前勾选及最新提示词再次生成', () => {
  const source: CanvasNode = {
    id: 'paint', type: 'gen-image', x: 10, y: 20, width: 250, height: 250,
    settings: { tableBatchSelectedRowIds: ['a'], model: 'nano-banana', ratio: '16:9' },
  };
  const rows = buildTableBatchRows(table(), [table()], []);
  const pending: CanvasNode = {
    id: 'pending', type: 'gen-image', x: 300, y: 20, width: 250, height: 250,
    settings: { _tableBatchSourceId: 'paint', _tableBatchRowId: 'a', isGenerating: true },
  };
  let sequence = 0;
  const plan = () => planTableBatchCards({ source, rows, nodes: [source, pending], connections: [], generateId: () => `again-${sequence++}` });
  expect(plan()).toEqual([]);
  pending.settings!.isGenerating = false;
  pending.isGenerating = true;
  expect(plan()).toEqual([]);
  pending.isGenerating = false;
  taskRuntimeStore.beginNodeGenerating(pending.id);
  expect(plan()).toEqual([]);
  taskRuntimeStore.endNodeGenerating(pending.id);
  pending.settings!.error = '生成失败';
  rows[0].prompt = '编辑后的提示词';
  const retry = plan();
  expect(retry).toHaveLength(1);
  expect(retry[0].prompt).toBe('编辑后的提示词');
  expect(retry[0].settings?.ratio).toBe('16:9');
  pending.settings!.error = null;
  pending.settings!.generatedImages = ['https://example.com/result.png'];
  expect(plan()).toHaveLength(1);
  // 节点上的起始补丁可能晚于运行态终态落地，不能让旧 isGenerating 永久挡住重试。
  const task = { id: 'task', sourceNodeId: pending.id, type: 'image', url: '', time: '', status: 'generating' } as HistoryItem;
  taskRuntimeStore.syncHistoryItem(task);
  expect(plan()).toEqual([]);
  pending.isGenerating = true;
  taskRuntimeStore.syncHistoryItem({ ...task, status: 'completed' });
  expect(plan()).toHaveLength(1);
  taskRuntimeStore.beginNodeGenerating(pending.id);
  expect(plan()).toEqual([]);
  taskRuntimeStore.endNodeGenerating(pending.id);
  source.settings!.tableBatchSelectedRowIds = [];
  expect(plan()).toEqual([]);
});
