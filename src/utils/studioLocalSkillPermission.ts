import type { LocalSkillPermissionMode } from './localSkillPermission';

export const STUDIO_PERMISSION_DESCRIPTIONS: Record<LocalSkillPermissionMode, string> = {
    ask: '工作区内直接读写；工作区外操作及通用命令请求批准',
    assist: '工作区内直接读写，外部读取自动允许；外部写入及通用命令仍请求批准',
    full: '直接读写文件并执行命令；以当前系统用户权限运行',
};

export function studioLocalSkillPermissionPrompt(mode: LocalSkillPermissionMode, root: string) {
    return `【当前执行权限】${mode}：${STUDIO_PERMISSION_DESCRIPTIONS[mode]}。工作区：${root}。
三个档位的工作区都可写，没有只读档位。write_file / edit_file / run_command 由客户端执行，权限以本段和实际工具返回为准。
非完全访问时，通用命令不具备操作系统级工作区隔离，因此每条命令由用户批准；帮我批准尚未接入 OpenAI 自动审批服务，不会自动放行任意命令。
需要审批时直接请求目标工具，由应用展示审批；已选完全访问时不要再次要求用户开启写入。遇到真实拒绝或错误如实报告，不声称操作成功。`;
}
