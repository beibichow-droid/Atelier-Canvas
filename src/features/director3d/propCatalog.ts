import type { PropKind } from './types';

export interface PropModelDef {
    id: string;
    kind: PropKind;
    label: string;
    /** cineforge-previz `app/models/` 相对路径 */
    file: string;
    /** 放到场景里时对齐角色身高的目标高度（米） */
    targetHeight: number;
    /** 扁平道具（道路等）按水平最大边对齐，单位米 */
    targetWidth?: number;
}

export const PROP_MODEL_BASE_URL = '/models/director3d/props';

/** Kenney 白模（CC0），按场景道具分类收录 */
export const PROP_MODELS: PropModelDef[] = [
    // —— 椅子 ——
    { id: 'chair', kind: 'chair', label: '椅子', file: 'furniture/chair.glb', targetHeight: 0.92 },
    { id: 'chair-cushion', kind: 'chair', label: '靠垫椅', file: 'furniture/chairCushion.glb', targetHeight: 0.92 },
    { id: 'chair-desk', kind: 'chair', label: '书桌椅', file: 'furniture/chairDesk.glb', targetHeight: 0.92 },
    { id: 'chair-modern', kind: 'chair', label: '现代椅', file: 'furniture/chairModernCushion.glb', targetHeight: 0.9 },
    { id: 'chair-modern-frame', kind: 'chair', label: '现代框椅', file: 'furniture/chairModernFrameCushion.glb', targetHeight: 0.9 },
    { id: 'chair-rounded', kind: 'chair', label: '圆椅', file: 'furniture/chairRounded.glb', targetHeight: 0.88 },
    { id: 'lounge-chair', kind: 'chair', label: '躺椅', file: 'furniture/loungeChair.glb', targetHeight: 0.95 },
    { id: 'lounge-chair-relax', kind: 'chair', label: '休闲躺椅', file: 'furniture/loungeChairRelax.glb', targetHeight: 0.9 },
    { id: 'design-chair', kind: 'chair', label: '设计椅', file: 'furniture/loungeDesignChair.glb', targetHeight: 0.92 },
    { id: 'stool-bar', kind: 'chair', label: '吧凳', file: 'furniture/stoolBar.glb', targetHeight: 0.78 },
    { id: 'stool-bar-square', kind: 'chair', label: '方吧凳', file: 'furniture/stoolBarSquare.glb', targetHeight: 0.78 },
    { id: 'bench', kind: 'chair', label: '长椅', file: 'furniture/bench.glb', targetHeight: 0.55 },
    { id: 'bench-cushion', kind: 'chair', label: '靠垫长椅', file: 'furniture/benchCushion.glb', targetHeight: 0.58 },
    { id: 'bench-cushion-low', kind: 'chair', label: '矮长椅', file: 'furniture/benchCushionLow.glb', targetHeight: 0.48 },

    // —— 桌子 ——
    { id: 'table', kind: 'table', label: '桌子', file: 'furniture/table.glb', targetHeight: 0.76 },
    { id: 'table-cloth', kind: 'table', label: '桌布桌', file: 'furniture/tableCloth.glb', targetHeight: 0.76 },
    { id: 'table-round', kind: 'table', label: '圆桌', file: 'furniture/tableRound.glb', targetHeight: 0.76 },
    { id: 'table-glass', kind: 'table', label: '玻璃桌', file: 'furniture/tableGlass.glb', targetHeight: 0.76 },
    { id: 'table-cross', kind: 'table', label: '十字桌', file: 'furniture/tableCross.glb', targetHeight: 0.76 },
    { id: 'table-cross-cloth', kind: 'table', label: '十字桌布桌', file: 'furniture/tableCrossCloth.glb', targetHeight: 0.76 },
    { id: 'table-coffee', kind: 'table', label: '茶几', file: 'furniture/tableCoffee.glb', targetHeight: 0.42 },
    { id: 'table-coffee-square', kind: 'table', label: '方茶几', file: 'furniture/tableCoffeeSquare.glb', targetHeight: 0.42 },
    { id: 'table-coffee-glass', kind: 'table', label: '玻璃茶几', file: 'furniture/tableCoffeeGlass.glb', targetHeight: 0.42 },
    { id: 'table-coffee-glass-square', kind: 'table', label: '方玻璃茶几', file: 'furniture/tableCoffeeGlassSquare.glb', targetHeight: 0.42 },
    { id: 'desk', kind: 'table', label: '书桌', file: 'furniture/desk.glb', targetHeight: 0.76 },
    { id: 'desk-corner', kind: 'table', label: '转角书桌', file: 'furniture/deskCorner.glb', targetHeight: 0.76 },
    { id: 'kitchen-bar', kind: 'table', label: '吧台', file: 'furniture/kitchenBar.glb', targetHeight: 1.05 },
    { id: 'kitchen-bar-end', kind: 'table', label: '吧台端', file: 'furniture/kitchenBarEnd.glb', targetHeight: 1.05 },

    // —— 沙发 ——
    { id: 'sofa', kind: 'sofa', label: '沙发', file: 'furniture/loungeSofa.glb', targetHeight: 0.88 },
    { id: 'sofa-long', kind: 'sofa', label: '长沙发', file: 'furniture/loungeSofaLong.glb', targetHeight: 0.88 },
    { id: 'sofa-corner', kind: 'sofa', label: '转角沙发', file: 'furniture/loungeSofaCorner.glb', targetHeight: 0.88 },
    { id: 'sofa-ottoman', kind: 'sofa', label: '脚凳', file: 'furniture/loungeSofaOttoman.glb', targetHeight: 0.42 },
    { id: 'design-sofa', kind: 'sofa', label: '设计沙发', file: 'furniture/loungeDesignSofa.glb', targetHeight: 0.86 },
    { id: 'design-sofa-corner', kind: 'sofa', label: '设计转角沙发', file: 'furniture/loungeDesignSofaCorner.glb', targetHeight: 0.86 },

    // —— 拱门 ——
    { id: 'tower-arch', kind: 'arch', label: '方塔拱门', file: 'medieval/tower-square-arch.glb', targetHeight: 2.6 },
    { id: 'gate', kind: 'arch', label: '城门', file: 'medieval/gate.glb', targetHeight: 2.8 },
    { id: 'metal-gate', kind: 'arch', label: '铁门', file: 'medieval/metal-gate.glb', targetHeight: 2.4 },
    { id: 'wall-narrow-gate', kind: 'arch', label: '窄门洞', file: 'medieval/wall-narrow-gate.glb', targetHeight: 2.5 },
    { id: 'wall-doorway', kind: 'arch', label: '墙门洞', file: 'medieval/wall-doorway.glb', targetHeight: 2.5 },

    // —— 楼梯 ——
    { id: 'stairs-stone', kind: 'stairs', label: '石阶', file: 'medieval/stairs-stone.glb', targetHeight: 1.6 },
    { id: 'stairs-stone-square', kind: 'stairs', label: '方石阶', file: 'medieval/stairs-stone-square.glb', targetHeight: 1.5 },
    { id: 'wall-narrow-stairs', kind: 'stairs', label: '窄墙阶', file: 'medieval/wall-narrow-stairs.glb', targetHeight: 2.2 },
    { id: 'wall-narrow-stairs-rail', kind: 'stairs', label: '带栏杆窄阶', file: 'medieval/wall-narrow-stairs-rail.glb', targetHeight: 2.2 },

    // —— 门 ——
    { id: 'door', kind: 'door', label: '木门', file: 'medieval/door.glb', targetHeight: 2.1 },
    { id: 'door-wall', kind: 'door', label: '门洞墙', file: 'medieval/wall-doorway.glb', targetHeight: 2.5 },
    { id: 'door-gate', kind: 'door', label: '大门', file: 'medieval/gate.glb', targetHeight: 2.8 },
    { id: 'door-metal', kind: 'door', label: '铁栅门', file: 'medieval/metal-gate.glb', targetHeight: 2.4 },

    // —— 窗 ——
    { id: 'tower-windows', kind: 'window', label: '塔窗墙', file: 'medieval/tower-square-mid-windows.glb', targetHeight: 2.2 },
    { id: 'tower-high-windows', kind: 'window', label: '高窗屋顶', file: 'medieval/tower-square-top-roof-high-windows.glb', targetHeight: 2.4 },

    // —— 树 ——
    { id: 'tree-default', kind: 'tree', label: '树', file: 'nature/tree_default.glb', targetHeight: 3.4 },
    { id: 'tree-oak', kind: 'tree', label: '橡树', file: 'nature/tree_oak.glb', targetHeight: 3.6 },
    { id: 'tree-detailed', kind: 'tree', label: '细树冠', file: 'nature/tree_detailed.glb', targetHeight: 3.5 },
    { id: 'tree-simple', kind: 'tree', label: '简树', file: 'nature/tree_simple.glb', targetHeight: 3.2 },
    { id: 'tree-tall', kind: 'tree', label: '高树', file: 'nature/tree_tall.glb', targetHeight: 4.2 },
    { id: 'tree-small', kind: 'tree', label: '小树', file: 'nature/tree_small.glb', targetHeight: 2.2 },
    { id: 'tree-fat', kind: 'tree', label: '阔树', file: 'nature/tree_fat.glb', targetHeight: 3.2 },
    { id: 'tree-thin', kind: 'tree', label: '细树', file: 'nature/tree_thin.glb', targetHeight: 3.4 },
    { id: 'tree-cone', kind: 'tree', label: '锥形树', file: 'nature/tree_cone.glb', targetHeight: 3.6 },
    { id: 'tree-pine', kind: 'tree', label: '松树', file: 'nature/tree_pineTallA.glb', targetHeight: 4.4 },
    { id: 'tree-pine-round', kind: 'tree', label: '圆松', file: 'nature/tree_pineRoundA.glb', targetHeight: 3.2 },
    { id: 'tree-palm', kind: 'tree', label: '棕榈', file: 'nature/tree_palm.glb', targetHeight: 4.0 },
    { id: 'tree-palm-tall', kind: 'tree', label: '高棕榈', file: 'nature/tree_palmTall.glb', targetHeight: 4.6 },
    { id: 'tree-palm-short', kind: 'tree', label: '矮棕榈', file: 'nature/tree_palmShort.glb', targetHeight: 2.8 },
    { id: 'tree-house-large', kind: 'tree', label: '宅院大树', file: 'house/tree-large.glb', targetHeight: 3.8 },
    { id: 'tree-house-small', kind: 'tree', label: '宅院小树', file: 'house/tree-small.glb', targetHeight: 2.4 },

    // —— 车辆 ——
    { id: 'sedan', kind: 'car', label: '轿车', file: 'vehicle/sedan.glb', targetHeight: 1.48 },
    { id: 'sedan-sports', kind: 'car', label: '运动轿车', file: 'vehicle/sedan-sports.glb', targetHeight: 1.38 },
    { id: 'suv', kind: 'car', label: 'SUV', file: 'vehicle/suv.glb', targetHeight: 1.72 },
    { id: 'suv-luxury', kind: 'car', label: '豪华 SUV', file: 'vehicle/suv-luxury.glb', targetHeight: 1.78 },
    { id: 'taxi', kind: 'car', label: '出租车', file: 'vehicle/taxi.glb', targetHeight: 1.5 },
    { id: 'police', kind: 'car', label: '警车', file: 'vehicle/police.glb', targetHeight: 1.52 },
    { id: 'hatchback-sports', kind: 'car', label: '两厢运动车', file: 'vehicle/hatchback-sports.glb', targetHeight: 1.4 },
    { id: 'van', kind: 'car', label: '面包车', file: 'vehicle/van.glb', targetHeight: 1.85 },
    { id: 'truck', kind: 'car', label: '卡车', file: 'vehicle/truck.glb', targetHeight: 2.1 },
    { id: 'truck-flat', kind: 'car', label: '平板卡车', file: 'vehicle/truck-flat.glb', targetHeight: 2.0 },
    { id: 'delivery', kind: 'car', label: '厢式货车', file: 'vehicle/delivery.glb', targetHeight: 2.0 },
    { id: 'delivery-flat', kind: 'car', label: '平板货车', file: 'vehicle/delivery-flat.glb', targetHeight: 1.9 },
    { id: 'ambulance', kind: 'car', label: '救护车', file: 'vehicle/ambulance.glb', targetHeight: 2.15 },
    { id: 'firetruck', kind: 'car', label: '消防车', file: 'vehicle/firetruck.glb', targetHeight: 2.4 },
    { id: 'garbage-truck', kind: 'car', label: '垃圾车', file: 'vehicle/garbage-truck.glb', targetHeight: 2.3 },
    { id: 'race', kind: 'car', label: '赛车', file: 'vehicle/race.glb', targetHeight: 1.2 },
    { id: 'race-future', kind: 'car', label: '未来赛车', file: 'vehicle/race-future.glb', targetHeight: 1.15 },
    { id: 'tractor', kind: 'car', label: '拖拉机', file: 'vehicle/tractor.glb', targetHeight: 1.7 },
    { id: 'tractor-shovel', kind: 'car', label: '铲车', file: 'vehicle/tractor-shovel.glb', targetHeight: 1.75 },
    { id: 'tractor-police', kind: 'car', label: '警用拖拉机', file: 'vehicle/tractor-police.glb', targetHeight: 1.7 },

    // —— 植物 ——
    { id: 'potted-plant', kind: 'plant', label: '盆栽', file: 'furniture/pottedPlant.glb', targetHeight: 0.85 },
    { id: 'plant-small-1', kind: 'plant', label: '小盆栽 1', file: 'furniture/plantSmall1.glb', targetHeight: 0.45 },
    { id: 'plant-small-2', kind: 'plant', label: '小盆栽 2', file: 'furniture/plantSmall2.glb', targetHeight: 0.45 },
    { id: 'plant-small-3', kind: 'plant', label: '小盆栽 3', file: 'furniture/plantSmall3.glb', targetHeight: 0.45 },
    { id: 'plant-bush', kind: 'plant', label: '灌木', file: 'nature/plant_bush.glb', targetHeight: 0.9 },
    { id: 'plant-bush-large', kind: 'plant', label: '大灌木', file: 'nature/plant_bushLarge.glb', targetHeight: 1.3 },
    { id: 'plant-bush-small', kind: 'plant', label: '小灌木', file: 'nature/plant_bushSmall.glb', targetHeight: 0.7 },
    { id: 'plant-bush-detailed', kind: 'plant', label: '细灌木', file: 'nature/plant_bushDetailed.glb', targetHeight: 1.0 },
    { id: 'flower-red', kind: 'plant', label: '红花', file: 'nature/flower_redA.glb', targetHeight: 0.35 },
    { id: 'flower-yellow', kind: 'plant', label: '黄花', file: 'nature/flower_yellowA.glb', targetHeight: 0.35 },
    { id: 'flower-purple', kind: 'plant', label: '紫花', file: 'nature/flower_purpleA.glb', targetHeight: 0.35 },
    { id: 'cactus-short', kind: 'plant', label: '矮仙人掌', file: 'nature/cactus_short.glb', targetHeight: 0.55 },
    { id: 'cactus-tall', kind: 'plant', label: '高仙人掌', file: 'nature/cactus_tall.glb', targetHeight: 1.15 },
    { id: 'grass', kind: 'plant', label: '草丛', file: 'nature/grass.glb', targetHeight: 0.28 },
    { id: 'grass-large', kind: 'plant', label: '大草丛', file: 'nature/grass_large.glb', targetHeight: 0.4 },
    { id: 'pot-large', kind: 'plant', label: '大花盆', file: 'nature/pot_large.glb', targetHeight: 0.45 },
    { id: 'pot-small', kind: 'plant', label: '小花盆', file: 'nature/pot_small.glb', targetHeight: 0.28 },

    // —— 建筑 ——
    { id: 'building-a', kind: 'building', label: '商业楼 A', file: 'building/building-a.glb', targetHeight: 8 },
    { id: 'building-b', kind: 'building', label: '商业楼 B', file: 'building/building-b.glb', targetHeight: 8 },
    { id: 'building-c', kind: 'building', label: '商业楼 C', file: 'building/building-c.glb', targetHeight: 8 },
    { id: 'building-d', kind: 'building', label: '商业楼 D', file: 'building/building-d.glb', targetHeight: 8 },
    { id: 'building-e', kind: 'building', label: '商业楼 E', file: 'building/building-e.glb', targetHeight: 8 },
    { id: 'building-f', kind: 'building', label: '商业楼 F', file: 'building/building-f.glb', targetHeight: 8 },
    { id: 'building-g', kind: 'building', label: '商业楼 G', file: 'building/building-g.glb', targetHeight: 8 },
    { id: 'building-h', kind: 'building', label: '商业楼 H', file: 'building/building-h.glb', targetHeight: 8 },
    { id: 'building-i', kind: 'building', label: '商业楼 I', file: 'building/building-i.glb', targetHeight: 8 },
    { id: 'building-j', kind: 'building', label: '商业楼 J', file: 'building/building-j.glb', targetHeight: 8 },
    { id: 'building-k', kind: 'building', label: '商业楼 K', file: 'building/building-k.glb', targetHeight: 8 },
    { id: 'building-l', kind: 'building', label: '商业楼 L', file: 'building/building-l.glb', targetHeight: 8 },
    { id: 'building-m', kind: 'building', label: '商业楼 M', file: 'building/building-m.glb', targetHeight: 8 },
    { id: 'building-n', kind: 'building', label: '商业楼 N', file: 'building/building-n.glb', targetHeight: 8 },
    { id: 'skyscraper-a', kind: 'building', label: '摩天楼 A', file: 'building/building-skyscraper-a.glb', targetHeight: 18 },
    { id: 'skyscraper-b', kind: 'building', label: '摩天楼 B', file: 'building/building-skyscraper-b.glb', targetHeight: 18 },
    { id: 'skyscraper-c', kind: 'building', label: '摩天楼 C', file: 'building/building-skyscraper-c.glb', targetHeight: 18 },
    { id: 'skyscraper-d', kind: 'building', label: '摩天楼 D', file: 'building/building-skyscraper-d.glb', targetHeight: 18 },
    { id: 'skyscraper-e', kind: 'building', label: '摩天楼 E', file: 'building/building-skyscraper-e.glb', targetHeight: 18 },
    { id: 'house-a', kind: 'building', label: '住宅 A', file: 'house/building-type-a.glb', targetHeight: 5 },
    { id: 'house-b', kind: 'building', label: '住宅 B', file: 'house/building-type-b.glb', targetHeight: 5 },
    { id: 'house-c', kind: 'building', label: '住宅 C', file: 'house/building-type-c.glb', targetHeight: 5 },
    { id: 'house-d', kind: 'building', label: '住宅 D', file: 'house/building-type-d.glb', targetHeight: 5 },
    { id: 'house-e', kind: 'building', label: '住宅 E', file: 'house/building-type-e.glb', targetHeight: 5 },
    { id: 'house-f', kind: 'building', label: '住宅 F', file: 'house/building-type-f.glb', targetHeight: 5 },
    { id: 'house-g', kind: 'building', label: '住宅 G', file: 'house/building-type-g.glb', targetHeight: 5 },
    { id: 'house-h', kind: 'building', label: '住宅 H', file: 'house/building-type-h.glb', targetHeight: 5 },
    { id: 'house-i', kind: 'building', label: '住宅 I', file: 'house/building-type-i.glb', targetHeight: 5 },
    { id: 'house-j', kind: 'building', label: '住宅 J', file: 'house/building-type-j.glb', targetHeight: 5 },
    { id: 'house-k', kind: 'building', label: '住宅 K', file: 'house/building-type-k.glb', targetHeight: 5 },
    { id: 'house-l', kind: 'building', label: '住宅 L', file: 'house/building-type-l.glb', targetHeight: 5 },
    { id: 'house-m', kind: 'building', label: '住宅 M', file: 'house/building-type-m.glb', targetHeight: 5 },
    { id: 'house-n', kind: 'building', label: '住宅 N', file: 'house/building-type-n.glb', targetHeight: 5 },
    { id: 'house-o', kind: 'building', label: '住宅 O', file: 'house/building-type-o.glb', targetHeight: 5 },
    { id: 'house-p', kind: 'building', label: '住宅 P', file: 'house/building-type-p.glb', targetHeight: 5 },
    { id: 'house-q', kind: 'building', label: '住宅 Q', file: 'house/building-type-q.glb', targetHeight: 5 },
    { id: 'house-r', kind: 'building', label: '住宅 R', file: 'house/building-type-r.glb', targetHeight: 5 },
    { id: 'house-s', kind: 'building', label: '住宅 S', file: 'house/building-type-s.glb', targetHeight: 5 },
    { id: 'house-t', kind: 'building', label: '住宅 T', file: 'house/building-type-t.glb', targetHeight: 5 },
    { id: 'house-u', kind: 'building', label: '住宅 U', file: 'house/building-type-u.glb', targetHeight: 5 },
    { id: 'fence', kind: 'building', label: '栅栏', file: 'house/fence.glb', targetHeight: 1.2 },
    { id: 'fence-low', kind: 'building', label: '矮栅栏', file: 'house/fence-low.glb', targetHeight: 0.7 },
    { id: 'driveway-long', kind: 'building', label: '长车道', file: 'house/driveway-long.glb', targetHeight: 0.15, targetWidth: 6 },
    { id: 'driveway-short', kind: 'building', label: '短车道', file: 'house/driveway-short.glb', targetHeight: 0.15, targetWidth: 4 },

    // —— 道路 ——
    { id: 'road-straight', kind: 'road', label: '直路', file: 'road/road-straight.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-straight-half', kind: 'road', label: '半段直路', file: 'road/road-straight-half.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-bend', kind: 'road', label: '弯道', file: 'road/road-bend.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-bend-sidewalk', kind: 'road', label: '人行道弯道', file: 'road/road-bend-sidewalk.glb', targetHeight: 0.25, targetWidth: 8 },
    { id: 'road-bend-square', kind: 'road', label: '广场弯道', file: 'road/road-bend-square.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-curve', kind: 'road', label: '弧线弯道', file: 'road/road-curve.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-curve-pavement', kind: 'road', label: '铺装弯道', file: 'road/road-curve-pavement.glb', targetHeight: 0.25, targetWidth: 8 },
    { id: 'road-curve-intersection', kind: 'road', label: '弯道路口', file: 'road/road-curve-intersection.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-crossroad', kind: 'road', label: '十字路口', file: 'road/road-crossroad.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-crossroad-line', kind: 'road', label: '标线十字路口', file: 'road/road-crossroad-line.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-crossroad-path', kind: 'road', label: '小径十字路口', file: 'road/road-crossroad-path.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-intersection', kind: 'road', label: '丁字路口', file: 'road/road-intersection.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-intersection-line', kind: 'road', label: '标线丁字路口', file: 'road/road-intersection-line.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-intersection-path', kind: 'road', label: '小径丁字路口', file: 'road/road-intersection-path.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-end', kind: 'road', label: '路尽头', file: 'road/road-end.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-end-round', kind: 'road', label: '圆头路尽头', file: 'road/road-end-round.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-square', kind: 'road', label: '道路广场', file: 'road/road-square.glb', targetHeight: 0.2, targetWidth: 8 },
    { id: 'road-slant', kind: 'road', label: '斜坡路', file: 'road/road-slant.glb', targetHeight: 1.2, targetWidth: 8 },
    { id: 'road-slant-high', kind: 'road', label: '高斜坡路', file: 'road/road-slant-high.glb', targetHeight: 2.0, targetWidth: 8 },
    { id: 'road-slant-flat', kind: 'road', label: '平斜坡', file: 'road/road-slant-flat.glb', targetHeight: 0.8, targetWidth: 8 },
    { id: 'road-slant-flat-high', kind: 'road', label: '高平斜坡', file: 'road/road-slant-flat-high.glb', targetHeight: 1.6, targetWidth: 8 },
    { id: 'road-slant-curve', kind: 'road', label: '斜坡弯道', file: 'road/road-slant-curve.glb', targetHeight: 1.2, targetWidth: 8 },
    { id: 'road-slant-flat-curve', kind: 'road', label: '平斜坡弯道', file: 'road/road-slant-flat-curve.glb', targetHeight: 0.8, targetWidth: 8 },
    { id: 'bridge-pillar', kind: 'road', label: '桥墩', file: 'road/bridge-pillar.glb', targetHeight: 3.5 },
    { id: 'bridge-pillar-wide', kind: 'road', label: '宽桥墩', file: 'road/bridge-pillar-wide.glb', targetHeight: 3.5 },
];

const modelsById = new Map(PROP_MODELS.map((item) => [item.id, item]));

export const getPropModel = (id: string | undefined | null) => (id ? modelsById.get(id) : undefined);

export const getPropModelsByKind = (kind: PropKind) => PROP_MODELS.filter((item) => item.kind === kind);

export const getPropModelUrl = (file: string) => `${PROP_MODEL_BASE_URL}/${file}`;
