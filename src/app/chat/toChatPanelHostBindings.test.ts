import { expect, it, vi } from 'vitest';
import {
    toChatPanelHostCanvasBridge,
    toChatPanelHostChrome,
    toChatPanelHostSession,
} from './toChatPanelHostBindings';

it('uses canvas backdrop and close/font/resize owners without world props', () => {
    const closeChatPanel = vi.fn();
    const setChatFontSize = vi.fn();
    const handleChatResizeStart = vi.fn();
    const chrome = toChatPanelHostChrome({
        closeChatPanel,
        isDark: true,
        canvasBgColorDark: '#09090b',
        canvasBgColorLight: '#f4f4f5',
        chatWidth: 360,
        chatFontSize: 'medium',
        setChatFontSize,
        handleChatResizeStart,
        isResizingChat: true,
    });
    expect(chrome.onClose).toBe(closeChatPanel);
    expect(chrome.canvasBackdropColor).toBe('#09090b');
    expect(chrome.onSetChatFontSize).toBe(setChatFontSize);
    expect(chrome.onChatResizeStart).toBe(handleChatResizeStart);
    expect(chrome.isResizingChat).toBe(true);
    expect('nodes' in chrome).toBe(false);
    expect('generate' in chrome).toBe(false);
});

it('routes local-skill model/platform separately and aliases chatApiConfigs', () => {
    const setChatModel = vi.fn();
    const setLocalSkillChatModel = vi.fn();
    const setChatPlatformGroup = vi.fn();
    const setLocalSkillPlatformGroup = vi.fn();
    const chatApiConfigs = [{ id: 'chat' }];
    const setChatWebSearchEnabled = vi.fn();
    const setChatApiProtocol = vi.fn();
    const setChatReasoningEffort = vi.fn();
    const setChatUseAliyunOss = vi.fn();
    const base = {
        setChatPanelMode: vi.fn(),
        chatModel: 'gpt',
        localSkillChatModel: 'skill-model',
        setChatModel,
        setLocalSkillChatModel,
        chatPlatformGroup: 'default',
        localSkillPlatformGroup: 'skill-group',
        setChatPlatformGroup,
        setLocalSkillPlatformGroup,
        chatApiConfigs: chatApiConfigs as never,
        chatWebSearchEnabled: true,
        chatApiProtocol: 'responses' as const,
        chatGeminiApiFormat: 'openai' as const,
        chatReasoningEffort: 'high' as never,
        chatUseAliyunOss: true,
        chatOssImageBase64: false,
        setChatWebSearchEnabled,
        setChatApiProtocol,
        setChatGeminiApiFormat: vi.fn(),
        setChatReasoningEffort,
        setChatUseAliyunOss,
        setChatOssImageBase64: vi.fn(),
        chatSessions: [],
        currentChatId: 'c1',
        isChatSending: false,
        sendingChatSessionIds: [],
        historyMessageCount: 10,
        setCurrentChatId: vi.fn(),
        setHistoryMessageCount: vi.fn(),
        createNewChat: vi.fn(),
        deleteChatSession: vi.fn(),
        deleteChatMessages: vi.fn(),
        renameChatSession: vi.fn(),
        sendChatMessage: vi.fn(),
        cancelChatSend: vi.fn(),
        resendChatMessage: vi.fn(),
        sessionsForCurrentMode: [],
        chatSessionsForHistory: [],
        chatSessionLastTsById: {},
        selectChatSession: vi.fn(),
    };

    const skill = toChatPanelHostSession({ ...base, chatPanelMode: 'local-skill' });
    expect(skill.chatModel).toBe('skill-model');
    expect(skill.onSetChatModel).toBe(setLocalSkillChatModel);
    expect(skill.chatPlatformGroup).toBe('skill-group');
    expect(skill.onSetChatPlatformGroup).toBe(setLocalSkillPlatformGroup);
    expect(skill.apiConfigs).toBe(chatApiConfigs);
    expect(skill.chatWebSearchEnabled).toBe(true);
    expect(skill.onSetChatApiProtocol).toBe(setChatApiProtocol);
    expect('chatApiConfigs' in skill).toBe(false);
    expect('generate' in skill).toBe(false);

    const normal = toChatPanelHostSession({ ...base, chatPanelMode: 'normal' });
    expect(normal.chatModel).toBe('gpt');
    expect(normal.onSetChatModel).toBe(setChatModel);
    expect(normal.chatPlatformGroup).toBe('default');
    expect(normal.onSetChatPlatformGroup).toBe(setChatPlatformGroup);
});

it('aliases canvas @mention and drop commands without leaking document writes', () => {
    const handleAddMemoryFileTextNode = vi.fn();
    const handleSendChatImagesToCanvas = vi.fn();
    const handleSendLocalSkillImageToCanvas = vi.fn();
    const handleOpenSkillToWorkflow = vi.fn();
    const getCanvasAtMentionItems = vi.fn();
    const bridge = toChatPanelHostCanvasBridge({
        chatAgentGenPrefs: { foo: 1 } as never,
        setChatAgentGenPrefs: vi.fn(),
        resolveAgentChoice: vi.fn(),
        patchChatMessage: vi.fn(),
        bindLocalSkillRoot: vi.fn(),
        addLocalSkillWorkspace: vi.fn(),
        openLocalSkillWorkspace: vi.fn(),
        removeLocalSkillWorkspace: vi.fn(),
        localSkillWorkspaces: ['/skill'],
        localSkillPermission: 'ask' as never,
        setLocalSkillPermission: vi.fn(),
        undoLocalSkillEdit: vi.fn(),
        reviewLocalSkillFile: vi.fn(),
        handleOpenChatMediaLightbox: vi.fn(),
        getCanvasAtMentionItems,
        handleAddMemoryFileTextNode,
        handleSendChatImagesToCanvas,
        handleSendLocalSkillImageToCanvas,
        handleOpenSkillToWorkflow,
    });
    expect(bridge.onAddTextNodeToCanvas).toBe(handleAddMemoryFileTextNode);
    expect(bridge.onSendImageToCanvas).toBe(handleSendChatImagesToCanvas);
    expect(bridge.onSendLocalSkillImageToCanvas).toBe(handleSendLocalSkillImageToCanvas);
    expect(bridge.onOpenSkillToWorkflow).toBe(handleOpenSkillToWorkflow);
    expect(bridge.getCanvasAtMentionItems).toBe(getCanvasAtMentionItems);
    expect('setNodes' in bridge).toBe(false);
    expect('generate' in bridge).toBe(false);
    expect('onToggleChat' in bridge).toBe(false);
});
