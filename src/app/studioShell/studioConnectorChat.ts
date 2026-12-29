import { conversationScopeKey } from '../../utils/conversationBinding';
import { sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { setStudioHomeDraftValue } from './studioHomeDrafts';
import { createStudioHomeLocalSkillThread, getStudioHomeLocalSkill, listStudioHomeLocalSkillWorkspaces } from './studioHomeLocalSkill';
import { setStudioHomeProductMode } from './studioHomeMode';
import { goStudioHome } from './studioShellStore';
import type { StudioConnector, StudioConnectorExample } from './studioConnectorCatalog';

/**
 * "去对话试试"：在当前工作区新建 Harness 对话，输入框预填 `@连接器 示例`，不自动发送。
 * 还没有工作区时回到首页，发送时由首页按原流程自动建工作区。
 */
export function tryStudioConnectorInChat(connector: StudioConnector, example: StudioConnectorExample): void {
    const text = connector.runtime ? `${connector.runtime.mention} ${example.text}` : example.text;
    const current = getStudioHomeLocalSkill().rootPath;
    const workspaces = listStudioHomeLocalSkillWorkspaces();
    const path = workspaces.find(item => sameLocalSkillRoot(item, current)) || workspaces[0];
    if (!path) {
        setStudioHomeProductMode('local-skill');
        setStudioHomeDraftValue('local-skill:home', text);
        goStudioHome(true);
        return;
    }
    createStudioHomeLocalSkillThread(path);
    const next = getStudioHomeLocalSkill();
    setStudioHomeDraftValue(`local-skill:${conversationScopeKey('studio-home', next.rootPath, next.threadId)}`, text);
    goStudioHome(false);
}
