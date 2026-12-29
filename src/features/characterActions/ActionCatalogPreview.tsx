import type { CharacterAction } from './characterActions';
import movement from './previews/movement-weapons.png';
import attacks from './previews/combat-attacks.png';
import support from './previews/combat-support.png';
import magic from './previews/magic-items.png';
import gestures from './previews/gestures-life.png';

// Each authored frame has a shared action scale, aligned ground and transparent padding.
const sheets = {
    movement: { url: movement, rows: 8 },
    attacks: { url: attacks, rows: 4 },
    support: { url: support, rows: 4 },
    magic: { url: magic, rows: 4 },
    gestures: { url: gestures, rows: 4 },
};
const motions = {
    idle: ['movement', 0], walk: ['movement', 1], run: ['movement', 2], climb: ['movement', 3], fall: ['movement', 4],
    axeReady: ['movement', 5], axe: ['movement', 6], swordReady: ['movement', 7], sword: ['movement', 8], bowReady: ['movement', 9], bow: ['movement', 10],
    daggerReady: ['movement', 11], dagger: ['movement', 12], spearReady: ['movement', 13], spear: ['movement', 14], staffReady: ['movement', 15],
    staff: ['attacks', 0], punch: ['attacks', 1], kick: ['attacks', 2], axeHeavy: ['attacks', 3], swordHeavy: ['attacks', 4], daggerHeavy: ['attacks', 5], spearHeavy: ['attacks', 6], bowHeavy: ['attacks', 7],
    staffHeavy: ['support', 0], guard: ['support', 1], hit: ['support', 2], kneel: ['support', 3], combatIdle: ['support', 4], combatRun: ['support', 5], transform: ['support', 6], levelUp: ['support', 7],
    orb: ['magic', 0], area: ['magic', 1], heal: ['magic', 2], buff: ['magic', 3], teleport: ['magic', 4], throw: ['magic', 5], drink: ['magic', 6], raise: ['magic', 7],
    wave: ['gestures', 0], surprise: ['gestures', 1], observe: ['gestures', 2], stretch: ['gestures', 3], shake: ['gestures', 4], sit: ['gestures', 5], sleep: ['gestures', 6], victory: ['gestures', 7],
} as const;
type PreviewMotion = keyof typeof motions;
function previewMotion(action: CharacterAction): PreviewMotion {
    const name = action.name;
    const variant = Number(name.match(/编号 (\d+)/)?.[1] || name.match(/变体 (\d+)/)?.[1] || action.id.replace('motion-', ''));
    // Numbered skills have no semantic names; illustrate their family without changing the action recipe.
    if (action.category === '施法动作') return (['orb', 'area', 'heal', 'buff', 'teleport', 'staffHeavy'] as const)[variant % 6];
    if (action.category === '技能动作') {
        if (name.includes('投掷')) return 'throw';
        return name.includes('无武器') ? (['punch', 'kick', 'orb', 'area', 'heal', 'buff', 'teleport', 'transform'] as const)[variant % 8]
            : (['swordHeavy', 'staff', 'spearHeavy', 'bowHeavy', 'axeHeavy', 'daggerHeavy', 'orb', 'area'] as const)[variant % 8];
    }
    for (const [weapon, ready, attack, heavy] of [
        ['短剑', 'daggerReady', 'dagger', 'daggerHeavy'], ['长枪', 'spearReady', 'spear', 'spearHeavy'], ['斧', 'axeReady', 'axe', 'axeHeavy'],
        ['剑', 'swordReady', 'sword', 'swordHeavy'], ['弓', 'bowReady', 'bow', 'bowHeavy'], ['杖', 'staffReady', 'staff', 'staffHeavy'],
    ] as const) if (name.includes(weapon)) return name.includes('待机') ? ready : name.includes('强化') ? heavy : attack;
    if (name.startsWith('攻击')) return variant % 2 ? 'punch' : 'kick';
    if (name.includes('爬梯')) return 'climb';
    if (name.includes('倒地')) return 'fall';
    if (name.includes('受伤跪地')) return 'kneel';
    if (name.includes('受伤') || name.includes('异常')) return 'hit';
    if (name.includes('防御')) return 'guard';
    if (name.includes('胜利')) return 'victory';
    if (name.includes('升级')) return 'levelUp';
    if (name.includes('战斗奔跑')) return 'combatRun';
    if (name.includes('战斗变化')) return 'transform';
    if (name.includes('对自己使用')) return 'drink';
    if (name.includes('使用道具')) return 'throw';
    if (name.includes('举臂')) return 'raise';
    if (name.includes('惊讶')) return 'surprise';
    if (name.includes('观察')) return 'observe';
    if (name.includes('张开')) return 'stretch';
    if (name.includes('摇动')) return 'shake';
    if (name.includes('手势') || name.includes('互动')) return 'wave';
    if (name.includes('坐下')) return 'sit';
    if (name.includes('睡眠')) return 'sleep';
    if (name.includes('跑步')) return 'run';
    if (name.includes('行走')) return 'walk';
    if (action.category === '剧情动作') return (['wave', 'observe', 'raise', 'surprise', 'sit', 'stretch', 'shake'] as const)[variant % 7];
    if (action.category === '场景动作') return 'observe';
    if (action.category === '战斗辅助') return 'combatIdle';
    return 'idle';
}
export function actionPreviewAnimation(action: CharacterAction) {
    const motion = previewMotion(action), [sheet, slot] = motions[motion];
    const poster = motion === 'fall' ? 3 : action.name.includes('待机') || motion === 'idle' || ['axe', 'sword', 'bow', 'dagger', 'spear'].includes(motion) ? 0 : 2;
    const atlas = sheets[sheet], row = Math.floor(slot / 2);
    // Spear frames have extra vertical whitespace; a wider viewport keeps the full weapon readable.
    const wide = motion === 'spear' || motion === 'spearHeavy';
    return { motion, ...atlas, width: 1024, height: atlas.rows * 128, top: row * 128 + (wide ? 20 : 0), cellHeight: wide ? 92 : 128, viewportWidth: wide ? 108 : 80, column: slot % 2 * 4, row, frames: 4, poster };
}
export function ActionCatalogPreview({ action }: { action: CharacterAction }) {
    const preview = actionPreviewAnimation(action);
    const cellWidth = preview.width / 8, scale = Math.min(preview.viewportWidth / cellWidth, 80 / preview.cellHeight);
    return <span className="ca-preview-window" aria-hidden="true" style={{ width: cellWidth * scale, height: preview.cellHeight * scale }}><span className="ca-preview-strip" style={{ width: `${preview.frames * 100}%`, transform: `translateX(${-preview.poster / preview.frames * 100}%)`, animationDuration: `${preview.frames / 6}s`, animationTimingFunction: `steps(${preview.frames})` }}>
        <img src={preview.url} alt="" loading="lazy" decoding="async" draggable={false} style={{ width: `${8 / preview.frames * 100}%`, height: `${preview.height / preview.cellHeight * 100}%`, left: `${-preview.column / preview.frames * 100}%`, top: `${-preview.top / preview.cellHeight * 100}%` }} />
    </span></span>;
}
