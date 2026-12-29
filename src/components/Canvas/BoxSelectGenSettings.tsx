import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { apiConfigManager } from '../../config/api.manager';
import { getCustomModelConfig } from '../../config/customModelTemplates';
import { useChatModelChannelFilter, useGenModelChannelFilter, formatChatModelChannelLabel, formatGenModelChannelLabel } from '../nodes/genImageVideo/useGenModelChannelFilter';
import { GenModelChannelBar } from '../nodes/genImageVideo/GenModelChannelBar';
import { CHAT_MODEL_CHANNEL_TABS, resolveChatModelChannel, resolveGenModelChannel } from '../../utils/genModelChannel';
import { collectNonEmptyChannelValues } from '../../utils/modelChannelVisibility';
import { withCodexChatModels } from '../../utils/codexChat';
import { rememberTextNodeChatModel } from '../../utils/promptEnhance';
import { saveLastUsedModel, saveModelSettings } from '../../utils/modelSettingsMemory';
import { usePlatformGroupTokens } from '../../hooks/usePlatformGroupTokens';
import {
    PLATFORM_GROUP_AUTO,
    PLATFORM_GROUP_MODEL_KEY,
    formatPlatformGroupDisplayLabel,
    listSelectablePlatformGroups,
} from '../../utils/platformGroupTokens';
import {
    SAVED_API_KEYS_CHANGED_EVENT,
    listUserCustomSavedApiKeys,
    platformGroupForSavedApiKey,
} from '../../utils/savedApiKeys';
import { leftToolbarSurfaceClass } from '../../utils/selectionFrameStyles';
import {
    armCompactGenViewportSizeTransition,
    commitCompactGenViewportSizeTransitionStart,
} from '../../utils/canvasNodeViewportSizeTransition';
import { clearCanvasNodeSizeLive } from '../../utils/canvasNodeSizeLive';
import { ModelMenuSwitcher } from '../UI/ModelMenuSwitcher';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { CanvasNode } from '../../types';
import {
    buildChatModelPatch,
    buildGenAspectPatch,
    buildGenKeyPatch,
    buildGenModelPatch,
    buildGenResolutionPatch,
    isBoxSelectGenNode,
    isChatBoxSelectKind,
    listBatchAspectRatios,
    listBatchResolutions,
    readBatchAspectRatio,
    readBatchResolution,
    readChatModelId,
    readGenModelId,
    readGenPlatformGroup,
    sharedField,
    type BoxSelectGenKind,
} from './boxSelectGenSettingsApply';

const MENU_Z = 10300;
const BUBBLE_CLASS = 'box-select-gen-bubbles';

type Props = {
    nodes: CanvasNode[];
    selectedNodeIds: Set<string>;
    isDark: boolean;
    onUpdateNode: (id: string, updates: Partial<CanvasNode>) => void;
};

function commitNodePatch(node: CanvasNode, patch: Partial<CanvasNode>, onUpdateNode: Props['onUpdateNode']) {
    const widthChanged = patch.width != null && Math.abs(patch.width - node.width) > 0.5;
    const heightChanged = patch.height != null && Math.abs(patch.height - node.height) > 0.5;
    if (widthChanged || heightChanged) {
        clearCanvasNodeSizeLive(node.id);
        flushSync(() => {
            armCompactGenViewportSizeTransition(node.id);
        });
        commitCompactGenViewportSizeTransitionStart(node.id);
    }
    onUpdateNode(node.id, patch);
}

export function BoxSelectGenSettings({ nodes, selectedNodeIds, isDark, onUpdateNode }: Props) {
    useUiLanguage();
    const imageNodes = useMemo(
        () => nodes.filter((node) => selectedNodeIds.has(node.id) && node.type === 'gen-image'),
        [nodes, selectedNodeIds],
    );
    const videoNodes = useMemo(
        () => nodes.filter((node) => selectedNodeIds.has(node.id) && node.type === 'gen-video'),
        [nodes, selectedNodeIds],
    );
    const textNodes = useMemo(
        () => nodes.filter((node) => selectedNodeIds.has(node.id) && node.type === 'text-node'),
        [nodes, selectedNodeIds],
    );
    const agentNodes = useMemo(
        () => nodes.filter((node) => selectedNodeIds.has(node.id) && node.type === 'custom-agent'),
        [nodes, selectedNodeIds],
    );
    const presentKinds = useMemo(() => {
        const kinds: Array<{ kind: BoxSelectGenKind; label: string; count: number }> = [];
        if (imageNodes.length) kinds.push({ kind: 'gen-image', label: '绘画', count: imageNodes.length });
        if (videoNodes.length) kinds.push({ kind: 'gen-video', label: '视频', count: videoNodes.length });
        if (textNodes.length) kinds.push({ kind: 'text-node', label: '文本', count: textNodes.length });
        if (agentNodes.length) kinds.push({ kind: 'custom-agent', label: 'Agent', count: agentNodes.length });
        return kinds;
    }, [agentNodes.length, imageNodes.length, textNodes.length, videoNodes.length]);
    const [preferredKind, setPreferredKind] = useState<BoxSelectGenKind>(presentKinds[0]?.kind ?? 'gen-image');
    const kind = presentKinds.some((item) => item.kind === preferredKind)
        ? preferredKind
        : (presentKinds[0]?.kind ?? 'gen-image');
    const isChatKind = isChatBoxSelectKind(kind);
    const targets = kind === 'gen-image' ? imageNodes
        : kind === 'gen-video' ? videoNodes
        : kind === 'text-node' ? textNodes
        : agentNodes;

    const [configs, setConfigs] = useState(() => apiConfigManager.getConfigs());
    useEffect(() => apiConfigManager.subscribe(() => setConfigs(apiConfigManager.getConfigs())), []);
    const genCatalog = useMemo(
        () => configs.filter((config) => config.type === (kind === 'gen-video' ? 'Video' : 'Image')),
        [configs, kind],
    );
    const chatCatalog = useMemo(
        () => withCodexChatModels(configs.filter((config) => config.type === 'Chat')),
        [configs],
    );
    const genChannel = useGenModelChannelFilter(genCatalog);
    const chatChannel = useChatModelChannelFilter(chatCatalog, { channels: CHAT_MODEL_CHANNEL_TABS });
    const genNonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(genCatalog, resolveGenModelChannel),
        [genCatalog],
    );
    const chatNonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(chatCatalog, resolveChatModelChannel),
        [chatCatalog],
    );
    const catalog = isChatKind ? chatCatalog : genCatalog;
    const visibleModels = isChatKind ? chatChannel.visibleModels : genChannel.visibleModels;
    const modelOptions = useMemo(
        () => visibleModels.map((model) => ({
            value: model.id,
            label: isChatKind ? formatChatModelChannelLabel(model) : formatGenModelChannelLabel(model),
            logoConfig: model,
        })),
        [isChatKind, visibleModels],
    );

    const sharedModel = sharedField(targets, isChatKind ? readChatModelId : readGenModelId);
    const sharedAspect = isChatKind ? null : sharedField(targets, readBatchAspectRatio);
    const sharedResolution = isChatKind ? null : sharedField(targets, readBatchResolution);
    const sharedKey = sharedField(targets, readGenPlatformGroup);
    const modelConfig = sharedModel ? catalog.find((item) => item.id === sharedModel) || configs.find((item) => item.id === sharedModel) : undefined;
    const aspectOptions = useMemo(
        () => (!isChatKind && sharedModel ? listBatchAspectRatios(sharedModel).map((ratio) => ({ value: ratio, label: ratio })) : []),
        [isChatKind, sharedModel],
    );
    const resolutionOptions = useMemo(
        () => (!isChatKind && sharedModel && (kind === 'gen-image' || kind === 'gen-video')
            ? listBatchResolutions(sharedModel, kind, (targets[0]?.settings || {}) as Record<string, unknown>)
            : []),
        [isChatKind, kind, sharedModel, targets],
    );
    const mixedLabel = tUi('多种');

    const applyModel = (modelId: string) => {
        if (!modelId || modelId === sharedModel) return;
        if (isChatKind) {
            for (const node of targets) onUpdateNode(node.id, buildChatModelPatch(node, modelId));
            if (kind === 'text-node') rememberTextNodeChatModel(modelId);
            else saveLastUsedModel(kind, modelId);
            return;
        }
        for (const node of targets) commitNodePatch(node, buildGenModelPatch(node, modelId), onUpdateNode);
        saveLastUsedModel(kind, modelId);
    };
    const applyAspect = (ratio: string) => {
        if (!sharedModel || !ratio || ratio === sharedAspect) return;
        for (const node of targets) commitNodePatch(node, buildGenAspectPatch(node, ratio), onUpdateNode);
        const sample = targets[0] ? buildGenAspectPatch(targets[0], ratio).settings : undefined;
        saveModelSettings(sharedModel, {
            aspectRatio: String(sample?.ratio || ratio),
            ...(sample?.gptImage2AspectRatio ? { gptImage2AspectRatio: String(sample.gptImage2AspectRatio) } : {}),
            ...(sample?.gptImage2Resolution ? { gptImage2Resolution: String(sample.gptImage2Resolution) } : {}),
        });
    };
    const applyResolution = (resolution: string) => {
        if (!sharedModel || !resolution || resolution === sharedResolution) return;
        for (const node of targets) commitNodePatch(node, buildGenResolutionPatch(node, resolution), onUpdateNode);
        const sample = targets[0] ? buildGenResolutionPatch(targets[0], resolution).settings : undefined;
        if (sample?.gptImage2Resolution) {
            saveModelSettings(sharedModel, {
                gptImage2Resolution: String(sample.gptImage2Resolution),
                ...(sample.gptImage2AspectRatio ? { gptImage2AspectRatio: String(sample.gptImage2AspectRatio) } : {}),
                ...(sample.ratio ? { aspectRatio: String(sample.ratio) } : {}),
            });
        } else {
            saveModelSettings(sharedModel, { resolution });
        }
    };
    const { tokens, pricing } = usePlatformGroupTokens();
    const [customKeys, setCustomKeys] = useState(() => listUserCustomSavedApiKeys());
    useEffect(() => {
        const reload = () => setCustomKeys(listUserCustomSavedApiKeys());
        window.addEventListener(SAVED_API_KEYS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(SAVED_API_KEYS_CHANGED_EVENT, reload);
    }, []);
    const customModel = sharedModel ? getCustomModelConfig(sharedModel) : undefined;
    const keyOptions = useMemo(() => {
        if (!sharedModel || customModel) return [];
        const modelName = modelConfig?.modelName || sharedModel;
        const groups = listSelectablePlatformGroups(tokens, pricing, modelName, sharedModel);
        return [
            { value: PLATFORM_GROUP_AUTO, label: tUi('自动') },
            { value: PLATFORM_GROUP_MODEL_KEY, label: tUi('模型 Key') },
            ...groups.map((group) => ({ value: group, label: formatPlatformGroupDisplayLabel(group) })),
            ...customKeys.map((item) => ({ value: platformGroupForSavedApiKey(item.id), label: item.label })),
        ];
    }, [customKeys, customModel, modelConfig?.modelName, pricing, sharedModel, tokens]);
    const applyKey = (group: string) => {
        if (!sharedModel || !group || group === sharedKey) return;
        saveModelSettings(sharedModel, { platformGroup: group });
        const patch = buildGenKeyPatch(group);
        for (const node of targets) onUpdateNode(node.id, patch);
    };

    const kindButton = (next: BoxSelectGenKind, label: string, count: number) => (
        <button
            type="button"
            aria-pressed={kind === next}
            className={`h-7 rounded-full px-2.5 text-[12px] ${
                kind === next
                    ? isDark ? 'bg-white/15 text-white' : 'bg-black/10 text-zinc-900'
                    : isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800'
            }`}
            onClick={(event) => {
                event.stopPropagation();
                setPreferredKind(next);
            }}
        >
            {tUi(label)} {count}
        </button>
    );

    return (
        <div
            data-box-select-gen-settings=""
            data-model-select-area=""
            className={`mb-2 flex max-w-[min(920px,calc(100vw-32px))] items-center gap-0.5 overflow-x-auto rounded-full border px-1.5 py-0.5 pointer-events-auto ${leftToolbarSurfaceClass(isDark)}`}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
        >
            {presentKinds.length > 1 && (
                <div className="flex shrink-0 items-center pr-1">
                    {presentKinds.map((item) => kindButton(item.kind, item.label, item.count))}
                </div>
            )}
            {isChatKind ? (
                <GenModelChannelBar
                    isDark={isDark}
                    channels={CHAT_MODEL_CHANNEL_TABS}
                    selected={chatChannel.selectedChannel}
                    onSelect={chatChannel.onSelectChannel}
                    nonEmptyChannelValues={chatNonEmptyChannelValues}
                    menuZIndex={MENU_Z}
                    trackAnchorAnimation
                    menuClassName={BUBBLE_CLASS}
                    className="flex min-w-0 items-center pb-0"
                />
            ) : (
                <GenModelChannelBar
                    isDark={isDark}
                    selected={genChannel.selectedChannel}
                    onSelect={genChannel.onSelectChannel}
                    nonEmptyChannelValues={genNonEmptyChannelValues}
                    menuZIndex={MENU_Z}
                    trackAnchorAnimation
                    menuClassName={BUBBLE_CLASS}
                    className="flex min-w-0 items-center pb-0"
                />
            )}
            <ModelMenuSwitcher
                label="模型"
                value={sharedModel || ''}
                unmatchedLabel={sharedModel ? undefined : mixedLabel}
                options={modelOptions}
                onSelect={applyModel}
                isDark={isDark}
                menuZIndex={MENU_Z}
                disabled={!modelOptions.length}
                brandLogoKind={isChatKind ? 'chat' : kind === 'gen-video' ? 'video' : 'image'}
                trackAnchorAnimation
                menuClassName={BUBBLE_CLASS}
            />
            {!isChatKind && (
                <ModelMenuSwitcher
                    label="比例"
                    value={sharedAspect || ''}
                    unmatchedLabel={!sharedModel || !sharedAspect ? mixedLabel : undefined}
                    options={aspectOptions}
                    onSelect={applyAspect}
                    isDark={isDark}
                    menuZIndex={MENU_Z}
                    disabled={!sharedModel || !aspectOptions.length}
                    trackAnchorAnimation
                    menuClassName={BUBBLE_CLASS}
                />
            )}
            {!isChatKind && resolutionOptions.length > 0 && (
                <ModelMenuSwitcher
                    label="分辨率"
                    value={sharedResolution || ''}
                    unmatchedLabel={!sharedModel || sharedResolution === null ? mixedLabel : undefined}
                    options={resolutionOptions}
                    onSelect={applyResolution}
                    isDark={isDark}
                    menuZIndex={MENU_Z}
                    disabled={!sharedModel}
                    trackAnchorAnimation
                    menuClassName={BUBBLE_CLASS}
                />
            )}
            <ModelMenuSwitcher
                label="Key"
                value={customModel ? 'custom' : (sharedKey === null ? '' : (sharedKey || PLATFORM_GROUP_AUTO))}
                unmatchedLabel={sharedKey === null && !customModel ? mixedLabel : undefined}
                options={customModel ? [{ value: 'custom', label: tUi('自定义 Key') }] : keyOptions}
                onSelect={applyKey}
                isDark={isDark}
                menuZIndex={MENU_Z}
                disabled={!sharedModel || !!customModel || !keyOptions.length}
                trackAnchorAnimation
                menuClassName={BUBBLE_CLASS}
            />
        </div>
    );
}

export function selectionHasBoxSelectGenNode(nodes: CanvasNode[], selectedNodeIds: Set<string>): boolean {
    for (const node of nodes) {
        if (selectedNodeIds.has(node.id) && isBoxSelectGenNode(node)) return true;
    }
    return false;
}
