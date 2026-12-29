import type { Bounds, CharacterPart, PartGroup } from './characterParts';

export type DetailedSpineKind =
    | 'head'
    | 'hair_front'
    | 'hair_back'
    | 'body'
    | 'pelvis'
    | 'arm_upper'
    | 'arm_lower'
    | 'leg_upper'
    | 'leg_lower'
    | 'cape_tail'
    | 'accessory';

export function inferDetailedSpineKind(id: string, name: string): DetailedSpineKind {
    const raw = `${id} ${name}`.toLowerCase();
    if (/hair_front|front_?hair|bangs|刘海|前发|侧发|鬓角/.test(raw)) return 'hair_front';
    if (/hair_back|back_?hair|后发|马尾|长发/.test(raw)) return 'hair_back';
    if (/head|face|头|脸/.test(raw)) return 'head';
    if (/pelvis|hip|waist|belt|骨盆|胯|腰带|臀/.test(raw)) return 'pelvis';
    if (/body|torso|chest|躯干|身体|上身|胸/.test(raw)) return 'body';
    if (/forearm|lower_?arm|hand|wrist|前臂|小臂|手/.test(raw)) return 'arm_lower';
    if (/arm|upper_?arm|shoulder|上臂|大臂|手臂/.test(raw)) return 'arm_upper';
    if (/shin|calf|lower_?leg|foot|shoe|boot|小腿|脚|鞋|靴/.test(raw)) return 'leg_lower';
    if (/thigh|upper_?leg|leg|大腿|腿/.test(raw)) return 'leg_upper';
    if (/cape|cloak|tail|wing|ribbon|scarf|披风|斗篷|尾巴|翅膀|飘带|围巾/.test(raw)) return 'cape_tail';
    return 'accessory';
}

/** 游戏 Spine 2D 骨骼动画美术拆件规范：杜绝生硬平切（截切），明确关节圆头与遮挡延展要求。 */
export function spineRiggingRuleForPart(part: Pick<CharacterPart, 'id' | 'name'>): string {
    const kind = inferDetailedSpineKind(part.id, part.name);
    switch (kind) {
        case 'head':
            return '【游戏 Spine 头部规范】完整保留头部轮廓、头发、耳朵与完整闭合的下巴描边；必须彻底去掉下方的脖子、衣领与肩膀，让头部可自由旋转点头而不带出脖子断茬。';
        case 'hair_front':
            return '【游戏 Spine 前发/侧发规范】完整提取发束轮廓与每一处尖锐发梢，保留原有彩色/黑色描边；去掉背后的脸部五官与皮肤，发根连接处自然闭合。';
        case 'hair_back':
            return '【游戏 Spine 后发规范】将后发画成一整片连续完整的背景发块，自动补全被头部、脸颊和脖子遮挡的中间头发区域，绝对不要在中间留下人形镂空洞。';
        case 'body':
            return '【游戏 Spine 躯干规范】向上自然补全被头部/下巴遮挡的完整脖子与衣领；向左右两侧补全被上臂遮挡的肩窝、袖口内侧与衣服褶皱纹理；向下自然延伸至腰带/骨盆后方并闭合收边，严禁在肩膀或腰部出现生硬平直截切。';
        case 'pelvis':
            return '【游戏 Spine 骨盆/腰胯规范】保留完整的腰带、胯部与裤裆/裙腰结构，上下边缘完整闭合带描边，去掉大腿与上身躯干，确保大腿在后方摆动时胯部衔接自然。';
        case 'arm_upper':
            return '【游戏 Spine 上臂规范】肩部顶端和肘部底端都必须画成完整闭合的圆弧关节球头（Joint Cap）并续画描边，补全被衣领/躯干或前臂遮挡的袖子与手臂实体；必须彻底去掉前臂、手部和躯干，严禁在肘部或肩部生硬平切。';
        case 'arm_lower':
            return '【游戏 Spine 前臂与手规范】肘部连接端必须向上延伸并画成完整闭合的圆弧关节球头（留出骨骼旋转重叠余量），完整保留袖口、手腕与手指细节；彻底去掉上臂与周围衣服。';
        case 'leg_upper':
            return '【游戏 Spine 大腿规范】髋部顶端和膝盖底端都必须画成完整闭合的圆弧关节球头，向上补全被腰带/衣摆/骨盆遮挡的大腿根部裤料与褶皱；彻底去掉小腿、鞋子与另一条腿，严禁平直截断。';
        case 'leg_lower':
            return '【游戏 Spine 小腿与鞋规范】膝盖顶端必须向上延伸并画成完整闭合的圆弧关节球头（留出屈膝旋转重叠余量），完整保留裤脚、绑带与鞋子；彻底去掉大腿与另一条腿。';
        case 'cape_tail':
            return '【游戏 Spine 披风/尾巴/飘带规范】自动补全被角色身体或四肢遮挡的根部与中段实体，根部做圆滑延展以便挂在骨骼下自由摆动，不要留下被身体挖空的缺口。';
        default:
            return '【游戏 Spine 配件规范】完整保留配件外轮廓与描边，自动补全被角色身体或手部遮挡的连接处细节，连接端圆滑闭合，彻底去掉其他身体部位。';
    }
}

function polygonBox(polygon: [number, number][]): [number, number, number, number] {
    let x1 = 1000, y1 = 1000, x2 = 0, y2 = 0;
    for (const [x, y] of polygon) {
        if (x < x1) x1 = x;
        if (y < y1) y1 = y;
        if (x > x2) x2 = x;
        if (y > y2) y2 = y;
    }
    return [x1, y1, x2, y2];
}

function boxesOverlap(a: [number, number, number, number], b: [number, number, number, number], pad = 18): boolean {
    return a[0] - pad <= b[2] && a[2] + pad >= b[0] && a[1] - pad <= b[3] && a[3] + pad >= b[1];
}

/** 根据绘制顺序（数组靠后者在前景）与包围盒相邻/重叠关系，推导出具体遮挡当前部件的前景部件名称列表。 */
export function findOccludingPartNames(
    groupId: string,
    parts: CharacterPart[],
    groups: PartGroup[],
): string[] {
    const targetGroup = groups.find(g => g.id === groupId);
    if (!targetGroup) return [];
    const targetIds = new Set(targetGroup.members);
    const targetIndices = parts.map((p, idx) => (targetIds.has(p.id) ? idx : -1)).filter(idx => idx >= 0);
    if (!targetIndices.length) return [];
    const maxTargetIdx = Math.max(...targetIndices);
    const targetBoxes = targetIndices.map(i => polygonBox(parts[i].polygon));

    const occluders = new Set<string>();
    for (let i = maxTargetIdx + 1; i < parts.length; i++) {
        const frontPart = parts[i];
        if (targetIds.has(frontPart.id)) continue;
        const frontBox = polygonBox(frontPart.polygon);
        if (targetBoxes.some(tb => boxesOverlap(tb, frontBox))) {
            const frontGroup = groups.find(g => g.members.includes(frontPart.id));
            occluders.add(frontGroup?.name || frontPart.name);
        }
    }
    return [...occluders];
}

/** 计算包含 45% 游戏关节安全留白的 1:1 局部高清裁剪框（严格在原图坐标系内，便于无损贴回原位）。 */
export function computeLocalExtractionCrop(
    partBounds: Bounds,
    srcW: number,
    srcH: number,
    jointOverlap = true,
): Bounds {
    const padFactor = jointOverlap ? 1.55 : 1.32;
    const desired = Math.ceil(Math.max(partBounds.width, partBounds.height) * padFactor);
    const maxSide = Math.min(srcW, srcH);
    const side = Math.max(64, Math.min(maxSide, Math.max(desired, Math.round(maxSide * 0.28))));
    const cx = partBounds.x + partBounds.width / 2;
    const cy = partBounds.y + partBounds.height / 2;
    const x = Math.max(0, Math.min(srcW - side, Math.round(cx - side / 2)));
    const y = Math.max(0, Math.min(srcH - side, Math.round(cy - side / 2)));
    return { x, y, width: side, height: side };
}
