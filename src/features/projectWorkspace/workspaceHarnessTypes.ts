import type { HarnessQuestionRequest } from '../../utils/studioHarnessInteraction';
import type { LocalSkillApiMessage } from '../../utils/localSkillContext';
import type { HarnessFact } from '../../utils/harnessFacts';
import type { ReasoningEffort } from '../../utils/reasoningEffort';
import type { StudioHomeLocalSkillMessage } from '../../app/studioShell/studioHomeLocalSkillMessages';

/** 三种执行方式，对应 Flova 输入条左侧的权限模式。 */
export type WorkspaceAskMode = 'direct' | 'when-needed' | 'before-generation';

export type WorkspaceThread = {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    /** false = 标签已关闭，只在历史里出现。关闭不删除会话。 */
    open: boolean;
};

export type WorkspaceChatSettings = {
    modelId: string;
    effort: ReasoningEffort;
    canvasSkillId?: string;
    /** 选用的技能包（harnessSkillPackages）；与 canvasSkillId 互斥。 */
    skillPackageId?: string;
    askMode: WorkspaceAskMode;
    /** 对话模型用哪个 Key（平台分组），与首页 Harness 的 Key 选择同一套取值。 */
    platformGroup?: string;
    /** Harness 会话预设，默认创作台模式。 */
    preset?: string;
};

export type WorkspaceThreadBody = {
    messages: StudioHomeLocalSkillMessage[];
    facts?: HarnessFact[];
    apiHistory?: LocalSkillApiMessage[];
    codexThreadId?: string;
    contextLog?: string;
    updatedAt: number;
};

export type WorkspaceIndex = {
    threads: WorkspaceThread[];
    activeId: string | null;
    settings: WorkspaceChatSettings;
    updatedAt: number;
};

export type WorkspaceThreadView = WorkspaceThreadBody & {
    id: string;
    sending: boolean;
    statusDetail: string;
    questions?: HarnessQuestionRequest;
    loaded: boolean;
};
