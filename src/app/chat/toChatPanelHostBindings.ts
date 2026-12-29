import type { ChatPanelHostProps } from '../ChatPanelHost';
import type { ChatSessionMode } from '../../types';

export type ChatPanelHostChrome = Pick<
    ChatPanelHostProps,
    | 'onClose'
    | 'isDark'
    | 'canvasBackdropColor'
    | 'chatWidth'
    | 'chatFontSize'
    | 'onSetChatFontSize'
    | 'onChatResizeStart'
    | 'isResizingChat'
>;

export type ChatPanelHostSession = Pick<
    ChatPanelHostProps,
    | 'chatModel'
    | 'onSetChatModel'
    | 'chatPlatformGroup'
    | 'onSetChatPlatformGroup'
    | 'apiConfigs'
    | 'chatPanelMode'
    | 'onSetChatPanelMode'
    | 'chatWebSearchEnabled'
    | 'chatApiProtocol'
    | 'chatGeminiApiFormat'
    | 'chatReasoningEffort'
    | 'chatUseAliyunOss'
    | 'chatOssImageBase64'
    | 'onSetChatWebSearchEnabled'
    | 'onSetChatApiProtocol'
    | 'onSetChatGeminiApiFormat'
    | 'onSetChatReasoningEffort'
    | 'onSetChatUseAliyunOss'
    | 'onSetChatOssImageBase64'
    | 'chatSessions'
    | 'currentChatId'
    | 'isChatSending'
    | 'sendingChatSessionIds'
    | 'historyMessageCount'
    | 'onSetCurrentChatId'
    | 'onSetHistoryMessageCount'
    | 'onCreateNewChat'
    | 'onDeleteChatSession'
    | 'onDeleteChatMessages'
    | 'onRenameChatSession'
    | 'onSendChatMessage'
    | 'onCreateSkillFromChat'
    | 'onCancelChatSend'
    | 'onResendChatMessage'
    | 'sessionsForCurrentMode'
    | 'chatSessionsForHistory'
    | 'chatSessionLastTsById'
    | 'onSelectChatSession'
>;

export type ChatPanelHostCanvasBridge = Pick<
    ChatPanelHostProps,
    | 'chatAgentGenPrefs'
    | 'onSetChatAgentGenPrefs'
    | 'onResolveAgentChoice'
    | 'onPatchChatMessage'
    | 'onBindLocalSkillRoot'
    | 'onAddLocalSkillWorkspace'
    | 'onOpenLocalSkillWorkspace'
    | 'onRemoveLocalSkillWorkspace'
    | 'localSkillWorkspaces'
    | 'localSkillPermission'
    | 'onSetLocalSkillPermission'
    | 'onUndoLocalSkillEdit'
    | 'onReviewLocalSkillFile'
    | 'onOpenChatMediaLightbox'
    | 'getCanvasAtMentionItems'
    | 'onAddTextNodeToCanvas'
    | 'onSendImageToCanvas'
    | 'onSendLocalSkillImageToCanvas'
    | 'onOpenSkillToWorkflow'
>;

function isLocalSkillChatMode(mode: ChatSessionMode | undefined): boolean {
    return mode === 'local-skill';
}

/** Viewport chrome. Backdrop follows the canvas, not a second theme. */
export function toChatPanelHostChrome(params: {
    closeChatPanel: NonNullable<ChatPanelHostChrome['onClose']>;
    isDark: ChatPanelHostChrome['isDark'];
    canvasBgColorDark: string;
    canvasBgColorLight: string;
    chatWidth: ChatPanelHostChrome['chatWidth'];
    chatFontSize: ChatPanelHostChrome['chatFontSize'];
    setChatFontSize: NonNullable<ChatPanelHostChrome['onSetChatFontSize']>;
    handleChatResizeStart: ChatPanelHostChrome['onChatResizeStart'];
    isResizingChat: ChatPanelHostChrome['isResizingChat'];
}): ChatPanelHostChrome {
    return {
        onClose: params.closeChatPanel,
        isDark: params.isDark,
        canvasBackdropColor: params.isDark ? params.canvasBgColorDark : params.canvasBgColorLight,
        chatWidth: params.chatWidth,
        chatFontSize: params.chatFontSize,
        onSetChatFontSize: params.setChatFontSize,
        onChatResizeStart: params.handleChatResizeStart,
        isResizingChat: params.isResizingChat,
    };
}

/**
 * Conversation + protocol. Local-skill uses its own model/platform pair.
 * Chat-filtered configs become apiConfigs. No Record casts, no generate().
 */
export function toChatPanelHostSession(params: {
    chatPanelMode: NonNullable<ChatPanelHostSession['chatPanelMode']>;
    setChatPanelMode: NonNullable<ChatPanelHostSession['onSetChatPanelMode']>;
    chatModel: ChatPanelHostSession['chatModel'];
    localSkillChatModel: ChatPanelHostSession['chatModel'];
    setChatModel: ChatPanelHostSession['onSetChatModel'];
    setLocalSkillChatModel: ChatPanelHostSession['onSetChatModel'];
    chatPlatformGroup: ChatPanelHostSession['chatPlatformGroup'];
    localSkillPlatformGroup: ChatPanelHostSession['chatPlatformGroup'];
    setChatPlatformGroup: NonNullable<ChatPanelHostSession['onSetChatPlatformGroup']>;
    setLocalSkillPlatformGroup: NonNullable<ChatPanelHostSession['onSetChatPlatformGroup']>;
    chatApiConfigs: ChatPanelHostSession['apiConfigs'];
    chatWebSearchEnabled: ChatPanelHostSession['chatWebSearchEnabled'];
    chatApiProtocol: ChatPanelHostSession['chatApiProtocol'];
    chatGeminiApiFormat: ChatPanelHostSession['chatGeminiApiFormat'];
    chatReasoningEffort: ChatPanelHostSession['chatReasoningEffort'];
    chatUseAliyunOss: ChatPanelHostSession['chatUseAliyunOss'];
    chatOssImageBase64: ChatPanelHostSession['chatOssImageBase64'];
    setChatWebSearchEnabled: NonNullable<ChatPanelHostSession['onSetChatWebSearchEnabled']>;
    setChatApiProtocol: NonNullable<ChatPanelHostSession['onSetChatApiProtocol']>;
    setChatGeminiApiFormat: NonNullable<ChatPanelHostSession['onSetChatGeminiApiFormat']>;
    setChatReasoningEffort: NonNullable<ChatPanelHostSession['onSetChatReasoningEffort']>;
    setChatUseAliyunOss: NonNullable<ChatPanelHostSession['onSetChatUseAliyunOss']>;
    setChatOssImageBase64: NonNullable<ChatPanelHostSession['onSetChatOssImageBase64']>;
    chatSessions: ChatPanelHostSession['chatSessions'];
    currentChatId: ChatPanelHostSession['currentChatId'];
    isChatSending: ChatPanelHostSession['isChatSending'];
    sendingChatSessionIds: ChatPanelHostSession['sendingChatSessionIds'];
    historyMessageCount: ChatPanelHostSession['historyMessageCount'];
    setCurrentChatId: ChatPanelHostSession['onSetCurrentChatId'];
    setHistoryMessageCount: ChatPanelHostSession['onSetHistoryMessageCount'];
    createNewChat: ChatPanelHostSession['onCreateNewChat'];
    deleteChatSession: ChatPanelHostSession['onDeleteChatSession'];
    deleteChatMessages: ChatPanelHostSession['onDeleteChatMessages'];
    renameChatSession: ChatPanelHostSession['onRenameChatSession'];
    sendChatMessage: ChatPanelHostSession['onSendChatMessage'];
    startSkillCreatorFromChat?: ChatPanelHostSession['onCreateSkillFromChat'];
    cancelChatSend: ChatPanelHostSession['onCancelChatSend'];
    resendChatMessage: ChatPanelHostSession['onResendChatMessage'];
    sessionsForCurrentMode: ChatPanelHostSession['sessionsForCurrentMode'];
    chatSessionsForHistory: ChatPanelHostSession['chatSessionsForHistory'];
    chatSessionLastTsById: ChatPanelHostSession['chatSessionLastTsById'];
    selectChatSession: ChatPanelHostSession['onSelectChatSession'];
}): ChatPanelHostSession {
    const localSkill = isLocalSkillChatMode(params.chatPanelMode);
    return {
        chatPanelMode: params.chatPanelMode,
        onSetChatPanelMode: params.setChatPanelMode,
        chatModel: localSkill ? params.localSkillChatModel : params.chatModel,
        onSetChatModel: localSkill ? params.setLocalSkillChatModel : params.setChatModel,
        chatPlatformGroup: localSkill ? params.localSkillPlatformGroup : params.chatPlatformGroup,
        onSetChatPlatformGroup: localSkill ? params.setLocalSkillPlatformGroup : params.setChatPlatformGroup,
        apiConfigs: params.chatApiConfigs,
        chatWebSearchEnabled: params.chatWebSearchEnabled,
        chatApiProtocol: params.chatApiProtocol,
        chatGeminiApiFormat: params.chatGeminiApiFormat,
        chatReasoningEffort: params.chatReasoningEffort,
        chatUseAliyunOss: params.chatUseAliyunOss,
        chatOssImageBase64: params.chatOssImageBase64,
        onSetChatWebSearchEnabled: params.setChatWebSearchEnabled,
        onSetChatApiProtocol: params.setChatApiProtocol,
        onSetChatGeminiApiFormat: params.setChatGeminiApiFormat,
        onSetChatReasoningEffort: params.setChatReasoningEffort,
        onSetChatUseAliyunOss: params.setChatUseAliyunOss,
        onSetChatOssImageBase64: params.setChatOssImageBase64,
        chatSessions: params.chatSessions,
        currentChatId: params.currentChatId,
        isChatSending: params.isChatSending,
        sendingChatSessionIds: params.sendingChatSessionIds,
        historyMessageCount: params.historyMessageCount,
        onSetCurrentChatId: params.setCurrentChatId,
        onSetHistoryMessageCount: params.setHistoryMessageCount,
        onCreateNewChat: params.createNewChat,
        onDeleteChatSession: params.deleteChatSession,
        onDeleteChatMessages: params.deleteChatMessages,
        onRenameChatSession: params.renameChatSession,
        onSendChatMessage: params.sendChatMessage,
        onCreateSkillFromChat: params.startSkillCreatorFromChat,
        onCancelChatSend: params.cancelChatSend,
        onResendChatMessage: params.resendChatMessage,
        sessionsForCurrentMode: params.sessionsForCurrentMode,
        chatSessionsForHistory: params.chatSessionsForHistory,
        chatSessionLastTsById: params.chatSessionLastTsById,
        onSelectChatSession: params.selectChatSession,
    };
}

/**
 * Agent / Local Skill / canvas @mention / drop-to-canvas.
 * Does not leak generate(), node document, or world-layer props.
 */
export function toChatPanelHostCanvasBridge(params: {
    chatAgentGenPrefs: ChatPanelHostCanvasBridge['chatAgentGenPrefs'];
    setChatAgentGenPrefs: ChatPanelHostCanvasBridge['onSetChatAgentGenPrefs'];
    resolveAgentChoice: ChatPanelHostCanvasBridge['onResolveAgentChoice'];
    patchChatMessage: ChatPanelHostCanvasBridge['onPatchChatMessage'];
    bindLocalSkillRoot: ChatPanelHostCanvasBridge['onBindLocalSkillRoot'];
    addLocalSkillWorkspace: ChatPanelHostCanvasBridge['onAddLocalSkillWorkspace'];
    openLocalSkillWorkspace: ChatPanelHostCanvasBridge['onOpenLocalSkillWorkspace'];
    removeLocalSkillWorkspace: ChatPanelHostCanvasBridge['onRemoveLocalSkillWorkspace'];
    localSkillWorkspaces: ChatPanelHostCanvasBridge['localSkillWorkspaces'];
    localSkillPermission: ChatPanelHostCanvasBridge['localSkillPermission'];
    setLocalSkillPermission: ChatPanelHostCanvasBridge['onSetLocalSkillPermission'];
    undoLocalSkillEdit: ChatPanelHostCanvasBridge['onUndoLocalSkillEdit'];
    reviewLocalSkillFile: ChatPanelHostCanvasBridge['onReviewLocalSkillFile'];
    handleOpenChatMediaLightbox: ChatPanelHostCanvasBridge['onOpenChatMediaLightbox'];
    getCanvasAtMentionItems: ChatPanelHostCanvasBridge['getCanvasAtMentionItems'];
    handleAddMemoryFileTextNode: ChatPanelHostCanvasBridge['onAddTextNodeToCanvas'];
    handleSendChatImagesToCanvas: ChatPanelHostCanvasBridge['onSendImageToCanvas'];
    handleSendLocalSkillImageToCanvas: ChatPanelHostCanvasBridge['onSendLocalSkillImageToCanvas'];
    handleOpenSkillToWorkflow: ChatPanelHostCanvasBridge['onOpenSkillToWorkflow'];
}): ChatPanelHostCanvasBridge {
    return {
        chatAgentGenPrefs: params.chatAgentGenPrefs,
        onSetChatAgentGenPrefs: params.setChatAgentGenPrefs,
        onResolveAgentChoice: params.resolveAgentChoice,
        onPatchChatMessage: params.patchChatMessage,
        onBindLocalSkillRoot: params.bindLocalSkillRoot,
        onAddLocalSkillWorkspace: params.addLocalSkillWorkspace,
        onOpenLocalSkillWorkspace: params.openLocalSkillWorkspace,
        onRemoveLocalSkillWorkspace: params.removeLocalSkillWorkspace,
        localSkillWorkspaces: params.localSkillWorkspaces,
        localSkillPermission: params.localSkillPermission,
        onSetLocalSkillPermission: params.setLocalSkillPermission,
        onUndoLocalSkillEdit: params.undoLocalSkillEdit,
        onReviewLocalSkillFile: params.reviewLocalSkillFile,
        onOpenChatMediaLightbox: params.handleOpenChatMediaLightbox,
        getCanvasAtMentionItems: params.getCanvasAtMentionItems,
        onAddTextNodeToCanvas: params.handleAddMemoryFileTextNode,
        onSendImageToCanvas: params.handleSendChatImagesToCanvas,
        onSendLocalSkillImageToCanvas: params.handleSendLocalSkillImageToCanvas,
        onOpenSkillToWorkflow: params.handleOpenSkillToWorkflow,
    };
}
