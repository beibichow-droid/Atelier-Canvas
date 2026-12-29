import type { CanvasNode } from '../../types';
import type { ProjectAutosaveDelta } from '../../utils/projectAutosavePatch';
import type { ProjectPayload } from './projectTypes';

/** 单次克隆最多占用主线程的时长。用完就让出，留给一帧绘制。 */
export const AUTOSAVE_TIME_SLICE_MS = 30;
const CLONE_BATCH = 8;

/**
 * 宏任务让出。requestAnimationFrame 回调仍在绘制前执行，续跑的克隆会吃掉这一帧。
 * setTimeout(0) 把剩余工作推到绘制之后。
 */
export function yieldToCanvas(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * 把 structuredClone 结果收成与 JSON.parse(JSON.stringify(v)) 等价的形态：
 * - 对象上的 undefined / function / symbol 键丢掉
 * - 数组里的 undefined → null
 * - Date → ISO 字符串
 * - NaN / Infinity → null
 * 项目快照本应是纯 JSON 数据；规范化防止个别字段带 undefined 时与历史 stringify 语义分叉。
 */
function normalizeJsonSemantics(value: unknown): unknown {
  if (value === null) return null;
  const valueType = typeof value;
  if (valueType === 'number') {
    return Number.isFinite(value as number) ? value : null;
  }
  if (valueType !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      value[index] = item === undefined ? null : normalizeJsonSemantics(item);
    }
    return value;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const child = record[key];
    if (child === undefined || typeof child === 'function' || typeof child === 'symbol') {
      delete record[key];
      continue;
    }
    record[key] = normalizeJsonSemantics(child);
  }
  return record;
}

/**
 * 与 JSON.parse(JSON.stringify(value)) 语义对齐的深拷贝。
 * 优先 structuredClone（大字符串/深对象远快于 stringify）；失败再回退 JSON round-trip。
 */
export function cloneJsonCompatible<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    try {
      return normalizeJsonSemantics(structuredClone(value)) as T;
    } catch {
      // 函数 / DOM / 不可克隆值：与历史行为一致走 JSON
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

async function cloneNodesInSlices(nodes: CanvasNode[]): Promise<CanvasNode[]> {
  const cloned: CanvasNode[] = [];
  let sliceStarted = performance.now();
  for (let index = 0; index < nodes.length; index += CLONE_BATCH) {
    if (cloned.length > 0 && performance.now() - sliceStarted >= AUTOSAVE_TIME_SLICE_MS) {
      await yieldToCanvas();
      sliceStarted = performance.now();
    }
    const batch = nodes.slice(index, index + CLONE_BATCH);
    cloned.push(...(cloneJsonCompatible(batch) as CanvasNode[]));
  }
  return cloned;
}

async function cloneJsonAfterSlice<T>(value: T, sliceStarted: { at: number }): Promise<T> {
  if (performance.now() - sliceStarted.at >= AUTOSAVE_TIME_SLICE_MS) {
    await yieldToCanvas();
    sliceStarted.at = performance.now();
  }
  return cloneJsonCompatible(value);
}

export async function cloneProjectPayloadResponsive(source: ProjectPayload): Promise<ProjectPayload> {
  const sliceStarted = { at: performance.now() };
  const nodes = await cloneNodesInSlices(source.nodes);
  return {
    nodes,
    connections: await cloneJsonAfterSlice(source.connections, sliceStarted),
    view: await cloneJsonAfterSlice(source.view, sliceStarted),
    groups: await cloneJsonAfterSlice(source.groups, sliceStarted),
    canvasTextBoxes: await cloneJsonAfterSlice(source.canvasTextBoxes || [], sliceStarted),
    canvasDoodleStrokes: await cloneJsonAfterSlice(source.canvasDoodleStrokes || [], sliceStarted),
  };
}

export async function cloneProjectAutosaveDeltaResponsive(
  source: ProjectAutosaveDelta,
): Promise<ProjectAutosaveDelta> {
  const sliceStarted = { at: performance.now() };
  const upserts = await cloneNodesInSlices(source.upserts);
  return {
    upserts,
    deletedIds: [...source.deletedIds],
    nodeCount: source.nodeCount,
    ...(source.connections !== undefined
      ? { connections: await cloneJsonAfterSlice(source.connections, sliceStarted) }
      : {}),
    ...(source.view !== undefined ? { view: { ...source.view } } : {}),
    ...(source.groups !== undefined
      ? { groups: await cloneJsonAfterSlice(source.groups, sliceStarted) }
      : {}),
    ...(source.canvasTextBoxes !== undefined
      ? { canvasTextBoxes: await cloneJsonAfterSlice(source.canvasTextBoxes, sliceStarted) }
      : {}),
    ...(source.canvasDoodleStrokes !== undefined
      ? { canvasDoodleStrokes: await cloneJsonAfterSlice(source.canvasDoodleStrokes, sliceStarted) }
      : {}),
  };
}
