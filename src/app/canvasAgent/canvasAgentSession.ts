import type { MutableRefObject } from 'react';
import type { CanvasAgentControllerBindings } from './canvasAgentControllerBindings';
import type { CanvasChatAgentBridge } from '../../services/canvasChatAgent.service';
import type { ChatAgentImageAssetHint } from '../../utils/codexImageBridge';
import { createCanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';
import { DEFAULT_CHAT_AGENT_GEN_PREFS } from '../../utils/chatAgentGenPrefs';
import {
    buildCanvasAgentPlatformGroupsCapability,
    type CanvasAgentPlatformGroupsCapability,
} from '../../utils/canvasAgentPlatformGroups';
import type { PlatformGroupTokenItem, PricingCache } from '../../utils/platformGroupTokens';
import { buildCanvasAgentCapabilities, type CanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import { hasLocalExtensionBridgeHost } from '../../config/extensionBridge';
import { pushCanvasAgentCapabilities } from '../../utils/localBridge';

type Ref<T> = MutableRefObject<T>;

export type CanvasAgentSessionChat = {
    bridgeRef: Ref<CanvasChatAgentBridge | null>;
    imageAssetsRef: Ref<ChatAgentImageAssetHint[]>;
    imageAssetCursorRef: Ref<number>;
    layoutRef: CanvasAgentControllerBindings['session']['layoutRef'];
    forceNewRef: Ref<boolean>;
    createdNodeIdsRef: Ref<Set<string>>;
};

export type CanvasAgentSessionFlush = {
    deferredNodeCommitQueuedRef: Ref<boolean>;
    deferredConnectionCommitQueuedRef: Ref<boolean>;
};

export type CanvasAgentSession = {
    chat: CanvasAgentSessionChat;
    flush: CanvasAgentSessionFlush;
    session: CanvasAgentControllerBindings['session'];
    dispatchRef: Ref<Set<string>>;
    flushStateRef: Ref<() => void>;
    undoRef: Ref<() => boolean>;
    redoRef: Ref<() => boolean>;
    capabilitiesRef: Ref<CanvasAgentCapabilities>;
};

/** Mutable agent session only. Not a document store and not the generate() path. */
export function createCanvasAgentSession(): CanvasAgentSession {
    const imageAssetsRef: Ref<ChatAgentImageAssetHint[]> = { current: [] };
    const imageAssetCursorRef: Ref<number> = { current: 0 };
    const layoutRef = { current: createCanvasAgentAutoLayoutState() };
    const forceNewRef: Ref<boolean> = { current: false };
    /** 本轮 Agent 新建的 gen 节点 id：允许 update_node 写 prompt，避免误拦后无法 run_generation */
    const createdNodeIdsRef: Ref<Set<string>> = { current: new Set() };
    const redesignGateRef: Ref<boolean> = { current: false };
    const platformGroupsRef: Ref<CanvasAgentPlatformGroupsCapability> = {
        current: buildCanvasAgentPlatformGroupsCapability([], null),
    };
    const preferencesRef: CanvasAgentControllerBindings['session']['preferencesRef'] = {
        current: { ...DEFAULT_CHAT_AGENT_GEN_PREFS },
    };

    return {
        chat: {
            bridgeRef: { current: null },
            imageAssetsRef,
            imageAssetCursorRef,
            layoutRef,
            forceNewRef,
            createdNodeIdsRef,
        },
        flush: {
            deferredNodeCommitQueuedRef: { current: false },
            deferredConnectionCommitQueuedRef: { current: false },
        },
        session: {
            preferencesRef,
            platformGroupsRef,
            redesignGateRef,
            forceNewRef,
            createdNodeIdsRef,
            layoutRef,
            imageAssetsRef,
            imageAssetCursorRef,
        },
        /** Agent 已实际调度、尚未结束的生成；与节点视觉 isGenerating 分离，避免视觉状态反向拦截 API。 */
        dispatchRef: { current: new Set() },
        /** 本地桥接 create_node 后需尽快同步桥接 state，避免 state 仍显示 nodeCount:0 */
        flushStateRef: { current: () => {} },
        undoRef: { current: () => false },
        redoRef: { current: () => false },
        capabilitiesRef: {
            current: buildCanvasAgentCapabilities({ platformGroups: platformGroupsRef.current }),
        },
    };
}

/** Chat hook aliases. Project id stays on the document/session owner. */
export function toCanvasAgentChatHookBindings(session: CanvasAgentSession) {
    return {
        canvasChatAgentBridgeRef: session.chat.bridgeRef,
        chatAgentImageAssetsRef: session.chat.imageAssetsRef,
        chatAgentImageAssetCursorRef: session.chat.imageAssetCursorRef,
        chatAgentLayoutRef: session.chat.layoutRef,
        chatAgentForceNewGenImageRef: session.chat.forceNewRef,
        chatAgentSessionCreatedGenNodeIdsRef: session.chat.createdNodeIdsRef,
    };
}

/** Catalog write. Tokens/pricing stay owned by the model catalog, not App. */
export function syncCanvasAgentCapabilityCatalog(
    session: Pick<CanvasAgentSession, 'session' | 'capabilitiesRef'>,
    tokens: PlatformGroupTokenItem[],
    pricing?: PricingCache | null,
): CanvasAgentPlatformGroupsCapability {
    const platformGroups = buildCanvasAgentPlatformGroupsCapability(tokens, pricing);
    session.session.platformGroupsRef.current = platformGroups;
    session.capabilitiesRef.current = buildCanvasAgentCapabilities({ platformGroups });
    if (hasLocalExtensionBridgeHost()) {
        void pushCanvasAgentCapabilities(buildCanvasAgentCapabilities({ platformGroups }));
    }
    return platformGroups;
}
