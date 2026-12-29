import type { ProductionPermissionProfile } from './productionRun';

export const CANVAS_PRODUCTION_PERMISSION_LS_KEY = 'qiaodoumayi_canvas_production_permission';

export const CANVAS_PRODUCTION_PERMISSION_OPTIONS: Array<{
    value: ProductionPermissionProfile;
    title: string;
    description: string;
    maxConcurrentJobs: number;
    tone: 'default' | 'warn';
}> = [
    {
        value: 'preview',
        title: '逐步预览',
        description: '每一批画布改动都先显示幽灵 Diff，由你确认后才执行',
        maxConcurrentJobs: 1,
        tone: 'default',
    },
    {
        value: 'supervised',
        title: '受监督',
        description: '先确认首批完整方案，随后自动完成同一任务的非破坏性步骤',
        maxConcurrentJobs: 3,
        tone: 'default',
    },
    {
        value: 'production',
        title: '自动生产',
        description: '非破坏性画布操作自动执行；删除、清理和外部动作仍需批准',
        maxConcurrentJobs: 6,
        tone: 'default',
    },
    {
        value: 'studio',
        title: '工作室模式',
        description: '高吞吐自动生产，并发上限 8；破坏性操作仍保留审批门',
        maxConcurrentJobs: 8,
        tone: 'warn',
    },
];

export function isProductionPermissionProfile(value: unknown): value is ProductionPermissionProfile {
    return value === 'preview' || value === 'supervised' || value === 'production' || value === 'studio';
}

export function loadCanvasProductionPermission(): ProductionPermissionProfile {
    try {
        const value = localStorage.getItem(CANVAS_PRODUCTION_PERMISSION_LS_KEY);
        if (isProductionPermissionProfile(value)) return value;
    } catch {
        /* localStorage can be unavailable in tests/private contexts. */
    }
    return 'supervised';
}

export function saveCanvasProductionPermission(profile: ProductionPermissionProfile): void {
    try {
        localStorage.setItem(CANVAS_PRODUCTION_PERMISSION_LS_KEY, profile);
    } catch {
        /* ignore */
    }
}

export function canvasProductionPermissionLabel(profile: ProductionPermissionProfile): string {
    return CANVAS_PRODUCTION_PERMISSION_OPTIONS.find((item) => item.value === profile)?.title ?? '受监督';
}

export function canvasProductionMaxConcurrentJobs(profile: ProductionPermissionProfile): number {
    return CANVAS_PRODUCTION_PERMISSION_OPTIONS.find((item) => item.value === profile)?.maxConcurrentJobs ?? 3;
}

export function canvasProductionNeedsDiffApproval(input: {
    profile: ProductionPermissionProfile;
    hasApprovedInitialDiff: boolean;
}): boolean {
    if (input.profile === 'preview') return true;
    if (input.profile === 'supervised') return !input.hasApprovedInitialDiff;
    return false;
}

/** 自动档只免除常规推进询问，不覆盖用户明确要求的方案确认或高风险审批。 */
export function canvasProductionAutoContinues(profile: ProductionPermissionProfile, userText: string): boolean {
    if (profile !== 'production' && profile !== 'studio') return false;
    return !/(?:先|只).{0,16}(?:方案|计划|选项|方向|样稿|样张).{0,12}(?:确认|选择|挑选|看看)|(?:等我|让我|给我).{0,10}(?:确认|选择|挑选)|(?:不要|别|暂不|先不).{0,6}(?:执行|生成|出图)|确认后再|先问我/u.test(userText);
}
