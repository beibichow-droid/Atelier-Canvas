import { useEffect } from 'react';
import { toastError, toastInfo } from '../../components/UI/Toast';
import { getStudioView, goStudioCanvas, goStudioHome, goStudioProjects, setStudioView } from '../studioShell/studioShellStore';
import { getStudioHomeProductMode, setStudioHomeProductMode } from '../studioShell/studioHomeMode';
import { beginNewStudioHomeChat, getStudioHomeChat, openStudioHomeChat } from '../studioShell/studioHomeChat';
import { bindStudioHomeLocalSkillRoot, createStudioHomeLocalSkillThread, getStudioHomeLocalSkillNavigation } from '../studioShell/studioHomeLocalSkill';
import { getStudioHomeThreads } from '../studioShell/studioHomeThreads';
import { deriveConversationList, readConversationView, selectHomeSidebarThreads } from '../studioShell/studioConversationListState';
import { WORKAXIS_CANVAS_EVENT, readWorkAxisShortcut, relativeWorkAxisThread, type WorkAxisCanvasCommand, type WorkAxisCanvasRequest } from './workAxisShortcuts';

const navigation = new Set(['home', 'harness', 'chat', 'generation', 'plugins', 'profile', 'canvas', 'projects', 'new-chat']);

/** One event listener; read existing stores only on a press, never subscribe to streaming messages. */
export function installWorkAxisShortcuts(): () => void {
    let pendingThread = '';
    const hasDraft = () => {
        const composer = document.querySelector<HTMLElement>('[data-chat-file-drop-zone="studio-home"]');
        return !!composer && (!!composer.querySelector('textarea')?.value.trim() || composer.dataset.composerLayout === 'expanded');
    };
    const switchThread = async (step: -1 | 1) => {
        const state = getStudioHomeLocalSkillNavigation();
        const mode = getStudioHomeProductMode();
        const threads = selectHomeSidebarThreads(getStudioHomeThreads(), state.workspaces).filter(thread => !thread.archived);
        const { visible } = deriveConversationList(threads, state.workspaces, { ...readConversationView(), archivedFilter: 'hide' }, '', mode);
        const activeId = pendingThread || (mode === 'local-skill' ? state.threadId : getStudioHomeChat().threadId);
        const next = relativeWorkAxisThread(visible, activeId, step);
        if (!next) { toastInfo('当前类型还没有可切换的对话'); return; }
        pendingThread = next.id;
        try {
            if (next.kind === 'chat') openStudioHomeChat(next.id);
            else if (!await bindStudioHomeLocalSkillRoot(next.rootPath, next.id, false)) return;
            goStudioHome(false);
        } finally { if (pendingThread === next.id) pendingThread = ''; }
    };
    const canvas = (command: WorkAxisCanvasCommand) => {
        const detail: WorkAxisCanvasRequest = { command, handled: false };
        window.dispatchEvent(new CustomEvent(WORKAXIS_CANVAS_EVENT, { detail }));
        if (!detail.handled) toastInfo('请先打开画布，并结束当前编辑或加载后再操作');
    };
    const onKeyDown = (event: KeyboardEvent) => {
        const command = readWorkAxisShortcut(event);
        if (!command) return;
        // Closed help panels stay mounted inside an inert, aria-hidden wrapper.
        const hasOpenModal = Array.from(document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]'))
            .some(dialog => !dialog.closest('[inert], [hidden], [aria-hidden="true"]'));
        if (hasOpenModal || document.body.dataset.director3dControl === '1') return;
        event.preventDefault(); event.stopImmediatePropagation();
        const view = getStudioView();
        if ((navigation.has(command) || (view === 'home' && (command === 'dial-left' || command === 'dial-right'))) && hasDraft()) {
            toastInfo('输入框里还有未发送内容，请先处理草稿再切换'); return;
        }
        switch (command) {
            case 'home': goStudioHome(); return;
            case 'harness': setStudioHomeProductMode('local-skill'); goStudioHome(!getStudioHomeLocalSkillNavigation().rootPath); return;
            case 'chat': setStudioHomeProductMode('chat'); goStudioHome(!getStudioHomeChat().messages.length); return;
            case 'generation': case 'plugins': case 'profile': setStudioView(command); return;
            case 'canvas': goStudioCanvas(); return;
            case 'projects': goStudioProjects(); return;
            case 'new-chat': {
                if (getStudioHomeProductMode() === 'chat') beginNewStudioHomeChat();
                else {
                    const state = getStudioHomeLocalSkillNavigation();
                    const root = state.rootPath || state.workspaces[0];
                    if (!root) { goStudioHome(); toastInfo('先在 Harness 中选择工作区'); return; }
                    createStudioHomeLocalSkillThread(root);
                }
                goStudioHome(false); return;
            }
            case 'dial-left': case 'dial-right': {
                if (view === 'canvas') canvas(command === 'dial-left' ? 'zoom-out' : 'zoom-in');
                else if (view === 'home') void switchThread(command === 'dial-left' ? -1 : 1).catch(error => toastError(String(error)));
                else toastInfo('旋钮在画布中缩放，在主页对话中切换会话');
                return;
            }
            case 'dial-press':
                if (view === 'canvas') canvas('fit');
                else if (view === 'home') document.querySelector<HTMLTextAreaElement>('[data-chat-file-drop-zone="studio-home"] textarea')?.focus();
                return;
            default: canvas(command);
        }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
}

export function useWorkAxisShortcuts(): void {
    useEffect(installWorkAxisShortcuts, []);
}
