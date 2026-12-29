export interface DirectorCharacterAnimation {
    id: string;
    name: string;
    description: string;
    url: string;
    /** FBX 内有效动画片段的原始时长。 */
    durationSeconds: number;
}

const fmtDuration = (seconds: number) => String(Math.round(seconds * 100) / 100);

const item = (
    id: string,
    name: string,
    english: string,
    durationSeconds: number,
): DirectorCharacterAnimation => ({
    id,
    name,
    description: `${english} · ${fmtDuration(durationSeconds)} 秒`,
    url: `/models/director3d/animations/${id}.fbx`,
    durationSeconds,
});

/**
 * 角色动画库清单。源文件来自项目根目录 donhuaku，构建时使用 public 下的同名资源。
 * 后续增加动画时只需同步 FBX 并在这里补一条记录。
 */
export const DIRECTOR_CHARACTER_ANIMATIONS: DirectorCharacterAnimation[] = [
    item('breakdance-1990', '街舞 1990', 'Breakdance', 0.5),
    item('burpee-end', '波比收势', 'Burpee End', 2.433333),
    item('dancing-maraschino-step', '樱桃舞步', 'Maraschino Step', 3.233333),
    item('dancing-twerk', '电臀舞', 'Twerk', 15.2),
    item('death-from-right', '右侧倒下', 'Death From Right', 3.3),
    item('dive-roll', '鱼跃翻滚', 'Dive Roll', 3.933333),
    item('flying-bicycle-kick', '飞身倒钩', 'Flying Bicycle Kick', 0.666667),
    item('ginga-backward', '金加后移', 'Ginga Backward', 1.133333),
    item('ginga-sideways-to-au', '金加侧步接桥', 'Ginga Sideways To Au', 3.766667),
    item('goalkeeper-diving-save', '门将扑救', 'Goalkeeper Diving Save', 3.233333),
    item('guitar-playing', '弹吉他', 'Guitar Playing', 4.766667),
    item('injured-run', '受伤奔跑', 'Injured Run', 0.633333),
    item('jump-attack', '跳跃攻击', 'Jump Attack', 3.8),
    item('kip-up', '鲤鱼打挺', 'Kip Up', 2.033333),
    item('lead-jab', '前手直拳', 'Lead Jab', 1.333333),
    item('mma-kick', 'MMA 踢击', 'Mma Kick', 1.6),
    item('pushing', '推人', 'Pushing', 2.666667),
    item('salsa-dancing', '萨尔萨舞', 'Salsa Dancing', 11.966666),
    item('sitting-disbelief', '坐地错愕', 'Sitting Disbelief', 4.166667),
    item('standing-clap', '站立鼓掌', 'Standing Clap', 4.766667),
    item('standing-taunt-battlecry', '战吼嘲讽', 'Standing Taunt Battlecry', 2.833333),
    item('standing-yell', '站立呐喊', 'Standing Yell', 5.566667),
    item('sword-and-shield-death', '剑盾死亡', 'Sword And Shield Death', 2.3),
    item('sword-and-shield-slash', '剑盾挥砍', 'Sword And Shield Slash', 1.366667),
    item('texting-and-walking', '边走边发短信', 'Texting And Walking', 3.3),
    item('victory', '胜利', 'Victory', 8.533334),
    item('zombie-crawl', '僵尸爬行', 'Zombie Crawl', 5.133333),
    item('zombie-walk', '僵尸行走', 'Zombie Walk', 4.033333),
];

export const getDirectorCharacterAnimation = (id: string | null | undefined) => (
    id ? DIRECTOR_CHARACTER_ANIMATIONS.find((animation) => animation.id === id) ?? null : null
);
