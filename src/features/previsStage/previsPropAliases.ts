import { DIRECTOR_AGENT_PROPS } from '../director3d/directorAgentScene';
import { getPropModel, PROP_MODELS } from '../director3d/propCatalog';
import type { PropKind } from '../director3d/types';

/** 模型常把道具写成近义词或中文名；这里映射回目录里的种类，必要时带上具体模型。 */
const ALIASES: Record<string, { prop: PropKind; modelId?: string }> = {
    stool: { prop: 'chair', modelId: 'stool-bar' }, 'bar stool': { prop: 'chair', modelId: 'stool-bar' }, bench: { prop: 'chair', modelId: 'bench' },
    seat: { prop: 'chair' }, armchair: { prop: 'chair', modelId: 'design-chair' },
    desk: { prop: 'table', modelId: 'desk' }, counter: { prop: 'table', modelId: 'kitchen-bar' }, bar: { prop: 'table', modelId: 'kitchen-bar' },
    'coffee table': { prop: 'table', modelId: 'table-coffee' }, 'round table': { prop: 'table', modelId: 'table-round' },
    'square table': { prop: 'table' }, couch: { prop: 'sofa' },
    gate: { prop: 'arch', modelId: 'gate' }, doorway: { prop: 'door', modelId: 'door-wall' }, stair: { prop: 'stairs' }, steps: { prop: 'stairs' },
    pot: { prop: 'plant', modelId: 'potted-plant' }, 'potted plant': { prop: 'plant', modelId: 'potted-plant' }, flower: { prop: 'plant', modelId: 'flower-red' },
    bush: { prop: 'plant', modelId: 'plant-bush' }, shrub: { prop: 'plant', modelId: 'plant-bush' }, grass: { prop: 'plant', modelId: 'grass' },
    cactus: { prop: 'plant', modelId: 'cactus-short' }, vehicle: { prop: 'car' }, taxi: { prop: 'car', modelId: 'taxi' }, truck: { prop: 'car', modelId: 'truck' },
    house: { prop: 'building', modelId: 'house-a' }, skyscraper: { prop: 'building', modelId: 'skyscraper-a' }, street: { prop: 'road' },
    椅子: { prop: 'chair' }, 凳子: { prop: 'chair', modelId: 'stool-bar' }, 长椅: { prop: 'chair', modelId: 'bench' },
    桌子: { prop: 'table' }, 方桌: { prop: 'table' }, 圆桌: { prop: 'table', modelId: 'table-round' }, 茶几: { prop: 'table', modelId: 'table-coffee' },
    书桌: { prop: 'table', modelId: 'desk' }, 吧台: { prop: 'table', modelId: 'kitchen-bar' }, 柜台: { prop: 'table', modelId: 'kitchen-bar' },
    沙发: { prop: 'sofa' }, 拱门: { prop: 'arch' }, 楼梯: { prop: 'stairs' }, 台阶: { prop: 'stairs' }, 门: { prop: 'door' },
    窗: { prop: 'window' }, 窗户: { prop: 'window' }, 树: { prop: 'tree' }, 车: { prop: 'car' }, 汽车: { prop: 'car' },
    盆栽: { prop: 'plant', modelId: 'potted-plant' }, 植物: { prop: 'plant' }, 花: { prop: 'plant', modelId: 'flower-red' }, 灌木: { prop: 'plant', modelId: 'plant-bush' },
    建筑: { prop: 'building' }, 楼: { prop: 'building' }, 房子: { prop: 'building', modelId: 'house-a' }, 路: { prop: 'road' }, 道路: { prop: 'road' }, 街道: { prop: 'road' },
};

const labelIndex = new Map(PROP_MODELS.map(model => [model.label, model]));
const isKind = (value: string): value is PropKind => (DIRECTOR_AGENT_PROPS as string[]).includes(value);

export type PropResolution = { prop: PropKind; modelId?: string } | null;

/** 把模型写的道具名解析成目录种类；完全认不出时返回 null，由调用方换成几何体占位。 */
export function resolvePropName(raw: unknown, modelId?: unknown): PropResolution {
    const model = typeof modelId === 'string' ? getPropModel(modelId) : undefined;
    if (typeof raw !== 'string' || !raw.trim()) return model ? { prop: model.kind, modelId: model.id } : null;
    const text = raw.trim();
    const key = text.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    // 种类正确：只在 modelId 与种类冲突时丢掉 modelId，免得整批失败。
    if (isKind(key)) return { prop: key, ...(model && model.kind === key ? { modelId: model.id } : {}) };
    const byId = getPropModel(text) ?? getPropModel(key.replace(/ /g, '-'));
    if (byId) return { prop: byId.kind, modelId: byId.id };
    const byLabel = labelIndex.get(text);
    if (byLabel) return { prop: byLabel.kind, modelId: byLabel.id };
    const alias = ALIASES[key] ?? ALIASES[text] ?? ALIASES[key.replace(/s$/, '')];
    if (alias) return model && model.kind === alias.prop ? { prop: alias.prop, modelId: model.id } : alias;
    if (model) return { prop: model.kind, modelId: model.id };
    return null;
}
