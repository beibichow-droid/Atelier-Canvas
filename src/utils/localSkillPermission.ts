/**
 * Local Skill 权限：对齐 DeepSeek Harness / Codex —
 * sandbox（能碰到哪些路径）与 approval（要不要先问你）是两套旋钮。
 * 默认工作区可写 + 越界要批准；「完全访问」才允许读写本机用户目录。
 */

export type LocalSkillPermissionMode = 'ask' | 'assist' | 'full';
export type LocalSkillPathAccess = 'workspace' | 'full';
export type LocalSkillOperationKind = 'read' | 'write' | 'command-safe' | 'command-mutate' | 'command-destructive';
export type LocalSkillApprovalDecision = 'allow' | 'ask';

export const LOCAL_SKILL_PERMISSION_LS_KEY = 'qiaodoumayi_local_skill_permission';

export const LOCAL_SKILL_PERMISSION_OPTIONS: Array<{
    value: LocalSkillPermissionMode;
    title: string;
    description: string;
    tone: 'default' | 'warn';
}> = [
    {
        value: 'ask',
        title: '请求批准',
        description: '工作区内自动读写；越过工作区或执行命令时询问',
        tone: 'default',
    },
    {
        value: 'assist',
        title: '帮我批准',
        description: '自动通过安全读取和常规操作；外部写入与危险操作仍询问',
        tone: 'default',
    },
    {
        value: 'full',
        title: '完全访问',
        description: '可读写本机用户目录下的文件（文档 / 下载 / 桌面 / 图片等）',
        tone: 'warn',
    },
];

function isPermissionMode(value: unknown): value is LocalSkillPermissionMode {
    return value === 'ask' || value === 'assist' || value === 'full';
}

function permissionStorageKey(scope: 'canvas' | 'studio-home' = 'canvas', workspace?: string): string {
    if (workspace) return `${permissionStorageKey(scope)}:workspace:${encodeURIComponent(workspace)}`;
    return scope === 'studio-home'
        ? 'qiaodoumayi_studio_home_local_skill_permission'
        : LOCAL_SKILL_PERMISSION_LS_KEY;
}

export function loadLocalSkillPermission(scope: 'canvas' | 'studio-home' = 'canvas', workspace?: string): LocalSkillPermissionMode {
    try {
        const raw = localStorage.getItem(permissionStorageKey(scope, workspace));
        if (isPermissionMode(raw)) return raw;
    } catch {
        /* ignore */
    }
    return 'ask';
}

export function saveLocalSkillPermission(mode: LocalSkillPermissionMode, scope: 'canvas' | 'studio-home' = 'canvas', workspace?: string): void {
    try {
        localStorage.setItem(permissionStorageKey(scope, workspace), mode);
    } catch {
        /* ignore */
    }
}

export function localSkillPermissionLabel(mode: LocalSkillPermissionMode | undefined): string {
    const hit = LOCAL_SKILL_PERMISSION_OPTIONS.find((opt) => opt.value === mode);
    return hit?.title || '请求批准';
}

export function localSkillPathAccess(mode: LocalSkillPermissionMode | undefined): LocalSkillPathAccess {
    return mode === 'full' || mode === 'assist' ? 'full' : 'workspace';
}

export function localSkillAllowsOutsideWrite(mode: LocalSkillPermissionMode | undefined): boolean {
    return mode === 'full';
}

/**
 * Codex 式的两层决策：路径边界决定是否越界，approval 决定是否暂停询问。
 * 它只做策略判定，真正的文件/命令执行仍由原生层完成。
 */
export function localSkillApprovalDecision(
    mode: LocalSkillPermissionMode | undefined,
    operation: LocalSkillOperationKind,
    outsideWorkspace = false,
): LocalSkillApprovalDecision {
    const current = mode || 'ask';
    if (current === 'full') return 'allow';

    if (operation === 'command-destructive') return 'ask';
    if (operation === 'command-mutate') return current === 'assist' ? 'allow' : 'ask';
    if (operation === 'command-safe') return 'allow';

    if (!outsideWorkspace) return 'allow';
    if (operation === 'write') return 'ask';
    return current === 'assist' ? 'allow' : 'ask';
}

export function localSkillPermissionPrompt(
    mode: LocalSkillPermissionMode | undefined,
    workspacePath?: string,
): string {
    const current = mode || 'ask';
    const workspace = String(workspacePath || '').trim();
    const workspaceLine = workspace ? `当前工作区：${workspace}` : '';
    if (current === 'full') {
        return [
            '【权限】完全访问。',
            workspaceLine,
            '用 move_file / copy_file / delete_file / write_file / edit_file / mkdir 直接改工作区和本机用户目录。',
            '用户要重命名、整理、修改文件时立刻调用对应工具，禁止写脚本让用户自己跑。',
            '不要改系统目录，不要假装能执行 PowerShell / cmd。',
        ].filter(Boolean).join('\n');
    }
    if (current === 'assist') {
        return [
            '【权限】帮我批准。',
            workspaceLine,
            '工作区内可直接读写、重命名、复制、删除。',
            '读取工作区外文件和安全 CLI 可自动执行；外部写入和危险操作会暂停请用户批准。',
            '禁止写脚本代替文件操作。',
        ].filter(Boolean).join('\n');
    }
    return [
        '【权限】请求批准（工作区沙箱）。',
        workspaceLine,
        '只在当前工作区内用 list_dir / move_file / write_file 等工具直接改文件。',
        '需要读写工作区外或执行会产生副作用的 CLI 时，系统会弹出单次批准；不要让用户切换模式后重试。',
        '禁止写 .ps1/.bat 让用户手工执行。',
    ].filter(Boolean).join('\n');
}
