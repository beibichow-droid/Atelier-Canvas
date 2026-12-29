import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { selectCanvasNodeForInteraction } from '../../../utils/canvasSelectionGuard';
import { subscribeCompactLightboxClose } from '../../../utils/compactGenVersions';
import { isGenVideoFramesMode } from '../../../utils/genVideoFramesConnection';
import { isGenPromptRefFloatingTarget } from '../../UI/PromptTextareaWithAssetAtMention';
import { isPromptComposerPopupEventTarget } from '../PromptComposerPopup';
import {
    clearCompactGenPromptAutoOpen,
    consumeCompactGenPromptAutoOpen,
    hasPendingCompactGenPromptAutoOpen,
    rearmCompactGenPromptAutoOpen,
    subscribeCompactGenPromptAutoOpen,
} from '../../../utils/compactGenPromptAutoOpen';
import { setGenPromptPanelOpen } from '../../../utils/genPromptPanelOpenStore';
import { flushGenNodePromptEditor } from '../../../utils/genNodePromptContentEditable';
import { prefetchGenFullBottomToolbar } from './GenFullBottomToolbarLazy';
import type { GenCompactUiBundle, UseGenCompactWidgetRuntimeParams } from './genCompactUiTypes';

const COMPACT_PREVIEW_BODY_CLICK_PX = 8;

/** 紧凑节点悬浮提示词 / 预览交互：仅紧凑 lazy chunk 导入 */
export function useGenCompactWidgetRuntime({
    node,
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    onGenPromptPanelUiChange,
    setActiveDropdown,
    storyboardCanvasPickTarget,
    compactRefCanvasPickTargetId = null,
    compactCanvasPickResumeSnap,
    focusEditPromptOpenSnap,
    currentModel,
    connectingSource,
    connectingTarget,
    isVideoNode,
    genOverlayUiOpen = false,
    focusEditActive = false,
}: UseGenCompactWidgetRuntimeParams): GenCompactUiBundle {
    const suppressCompactPromptOnPreviewClick = Boolean(
        storyboardCanvasPickTarget || compactRefCanvasPickTargetId,
    );
    const shouldSuspendCompactPromptForCanvasPick = Boolean(
        storyboardCanvasPickTarget ||
            (compactRefCanvasPickTargetId && compactRefCanvasPickTargetId !== node.id),
    );

    // 轻壳点击升完整壳时同步识别待打开意图，首帧直接渲染展开态，省去整轮关闭态 → effect 再展开的重渲染
    const [compactWidgetPromptOpen, setCompactWidgetPromptOpen] = useState<boolean>(
        () =>
            !focusEditActive &&
            !suppressCompactPromptOnPreviewClick &&
            hasPendingCompactGenPromptAutoOpen(node.id),
    );
    const [compactPromptAutoFocusSeq, setCompactPromptAutoFocusSeq] = useState(0);
    const compactWidgetPromptOpenRef = useRef(compactWidgetPromptOpen);
    compactWidgetPromptOpenRef.current = compactWidgetPromptOpen;
    /** 开/关回调里同步写，卸载时判断是否被壳切换「打断」的已打开面板 */
    const promptOpenIntentRef = useRef(compactWidgetPromptOpen);

    // 首次挂载即为打开态时，绘制前同步抬升 z-index，避免首帧被相邻节点压住
    useLayoutEffect(() => {
        if (compactWidgetPromptOpen) {
            setGenPromptPanelOpen(node.id, true);
        }
    }, [compactWidgetPromptOpen, node.id]);

    const compactWidgetRootRef = useRef<HTMLDivElement | null>(null);
    const compactGenPreviewRef = useRef<HTMLDivElement | null>(null);
    const compactGenPreviewAnchorRef = useRef<HTMLElement | null>(null);
    const compactGenStackRef = useRef<HTMLDivElement | null>(null);
    const computeCompactStackAlignRef = useRef<() => void>(() => {});
    const compactGenAlignSettleUntilRef = useRef(0);
    const compactPickResumeNonceRef = useRef(0);
    const focusEditPromptOpenNonceRef = useRef(0);
    const wasCompactWidgetRef = useRef(true);
    const compactPreviewDragListenersRef = useRef<{
        move: (e: PointerEvent) => void;
        up: (e: PointerEvent) => void;
    } | null>(null);
    const genOverlayUiOpenRef = useRef(genOverlayUiOpen);
    genOverlayUiOpenRef.current = genOverlayUiOpen;

    const restoreGenNodeCanvasSelection = useCallback(() => {
        selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, {
            forceSingle: true,
        });
    }, [node.id, setSelectedNodeId, setSelectedNodeIds]);

    const openCompactWidgetPromptPanel = useCallback(() => {
        restoreGenNodeCanvasSelection();
        // 先写 store/DOM 抬升 z-index，再本地开面板；不经 App setState
        promptOpenIntentRef.current = true;
        setGenPromptPanelOpen(node.id, true);
        prefetchGenFullBottomToolbar();
        onGenPromptPanelUiChange?.(node.id, true);
        setCompactWidgetPromptOpen(true);
    }, [node.id, onGenPromptPanelUiChange, restoreGenNodeCanvasSelection]);

    // 紧凑节点一挂载就预取底栏 chunk；预取完成后首次点开可同步挂完整栏，避免壳→交互栏闪一下
    useEffect(() => {
        prefetchGenFullBottomToolbar();
    }, []);
    useEffect(() => {
        if (selectedNodeId === node.id) prefetchGenFullBottomToolbar();
    }, [selectedNodeId, node.id]);

    const openCompactWidgetPromptPanelAndFocus = useCallback(() => {
        openCompactWidgetPromptPanel();
        setCompactPromptAutoFocusSeq((seq) => seq + 1);
    }, [openCompactWidgetPromptPanel]);

    const isCompactFloatingPromptPanel = compactWidgetPromptOpen;

    const closeCompactWidgetPromptPanel = useCallback(() => {
        // 关面板会立刻卸载 PromptInputWithTags；须在 setState 前同步 flush，
        // 否则 useEffect cleanup 时 editableRef 已空，未过 220ms 防抖的输入会丢。
        flushGenNodePromptEditor(node.id);
        promptOpenIntentRef.current = false;
        clearCompactGenPromptAutoOpen(node.id);
        setCompactWidgetPromptOpen(false);
        setGenPromptPanelOpen(node.id, false);
        onGenPromptPanelUiChange?.(node.id, false);
        setActiveDropdown?.((prev) => (prev?.nodeId === node.id ? null : prev));
    }, [node.id, onGenPromptPanelUiChange, setActiveDropdown]);

    const clearCompactPreviewPointerListeners = useCallback(() => {
        const L = compactPreviewDragListenersRef.current;
        if (!L) return;
        window.removeEventListener('pointermove', L.move);
        window.removeEventListener('pointerup', L.up);
        window.removeEventListener('pointercancel', L.up);
        compactPreviewDragListenersRef.current = null;
    }, []);

    const handleCompactPreviewPointerDown = useCallback(
        (e: React.PointerEvent) => {
            if (e.button !== 0) return;
            if (e.ctrlKey || e.metaKey) return;
            const target = e.target as HTMLElement;
            if (target.closest('[data-simple-video-controls]')) return;

            // Selection feedback belongs to pointer-down, not the later
            // pointer-up that opens the prompt panel.
            restoreGenNodeCanvasSelection();
            clearCompactPreviewPointerListeners();
            prefetchGenFullBottomToolbar();
            const startX = e.clientX;
            const startY = e.clientY;
            const pointerId = e.pointerId;
            let clickStillValid = true;
            const onMove = (ev: PointerEvent) => {
                if (ev.pointerId !== pointerId) return;
                if (focusEditActive) return;
                if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > COMPACT_PREVIEW_BODY_CLICK_PX) {
                    clickStillValid = false;
                    // 拖节点只取消「松手当点击」；已打开的提示词保持挂载，
                    // 由 .node-dragging-self 淡出、松手后再淡入。这里关掉会卸载浮层，松手后就不会出现。
                }
            };
            const onUp = (ev: PointerEvent) => {
                if (ev.pointerId !== pointerId) return;
                clearCompactPreviewPointerListeners();
                if (!clickStillValid) return;
                if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > COMPACT_PREVIEW_BODY_CLICK_PX) return;
                if (suppressCompactPromptOnPreviewClick && !focusEditActive) return;
                // 仅打开面板；占位符在用户点击提示词输入区后再进入编辑态
                openCompactWidgetPromptPanel();
            };
            compactPreviewDragListenersRef.current = { move: onMove, up: onUp };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
        },
        [
            clearCompactPreviewPointerListeners,
            openCompactWidgetPromptPanel,
            suppressCompactPromptOnPreviewClick,
            focusEditActive,
            restoreGenNodeCanvasSelection,
        ],
    );

    useEffect(
        () => () => {
            clearCompactPreviewPointerListeners();
        },
        [clearCompactPreviewPointerListeners],
    );

    useEffect(() => {
        const consumeAndOpen = (targetNodeId: string) => {
            if (targetNodeId !== node.id) return;
            if (focusEditActive) {
                consumeCompactGenPromptAutoOpen(node.id);
                return;
            }
            if (suppressCompactPromptOnPreviewClick) {
                consumeCompactGenPromptAutoOpen(node.id);
                return;
            }
            if (consumeCompactGenPromptAutoOpen(node.id)) {
                // 轻壳升完整壳：只开面板，不自动 focus 提示词区
                openCompactWidgetPromptPanel();
            }
        };

        consumeAndOpen(node.id);
        return subscribeCompactGenPromptAutoOpen(consumeAndOpen);
    }, [node.id, openCompactWidgetPromptPanel, suppressCompactPromptOnPreviewClick, focusEditActive]);

    useEffect(() => {
        if (!focusEditActive) return;
        closeCompactWidgetPromptPanel();
    }, [focusEditActive, closeCompactWidgetPromptPanel]);

    useEffect(() => {
        if (!compactCanvasPickResumeSnap) return;
        if (compactCanvasPickResumeSnap.genNodeId !== node.id) return;
        if (compactCanvasPickResumeSnap.t === compactPickResumeNonceRef.current) return;
        compactPickResumeNonceRef.current = compactCanvasPickResumeSnap.t;
        openCompactWidgetPromptPanel();
    }, [node.id, compactCanvasPickResumeSnap, openCompactWidgetPromptPanel]);

    useEffect(() => {
        if (!focusEditPromptOpenSnap) return;
        if (focusEditPromptOpenSnap.genNodeId !== node.id) return;
        if (focusEditPromptOpenSnap.t === focusEditPromptOpenNonceRef.current) return;
        focusEditPromptOpenNonceRef.current = focusEditPromptOpenSnap.t;
        openCompactWidgetPromptPanelAndFocus();
    }, [node.id, focusEditPromptOpenSnap, openCompactWidgetPromptPanelAndFocus]);

    useEffect(() => {
        return subscribeCompactLightboxClose(closeCompactWidgetPromptPanel);
    }, [closeCompactWidgetPromptPanel]);

    useEffect(() => {
        if (!shouldSuspendCompactPromptForCanvasPick) return;
        flushGenNodePromptEditor(node.id);
        promptOpenIntentRef.current = false;
        clearCompactGenPromptAutoOpen(node.id);
        setCompactWidgetPromptOpen(false);
        setGenPromptPanelOpen(node.id, false);
        onGenPromptPanelUiChange?.(node.id, false);
        setActiveDropdown?.((prev) => (prev?.nodeId === node.id ? null : prev));
    }, [shouldSuspendCompactPromptForCanvasPick, node.id, onGenPromptPanelUiChange, setActiveDropdown]);

    useEffect(() => {
        if (!compactWidgetPromptOpen) return;

        const shouldKeepCompactPromptOpenForFrameWire =
            compactWidgetPromptOpen && isGenVideoFramesMode(node);

        const onDocPointerDown = (evt: PointerEvent) => {
            const target = evt.target as Node | null;
            if (!target) return;
            if (isPromptComposerPopupEventTarget(target)) return;
            if (genOverlayUiOpenRef.current) return;
            if (compactWidgetRootRef.current?.contains(target)) return;
            const targetEl = target instanceof Element ? target : target.parentElement;
            if (targetEl?.closest('[data-gen-model-overlay-root], [data-gen-model-overlay-panel], [data-kling-overlay-backdrop]')) {
                return;
            }
            if (targetEl?.closest('.node-dropdown-menu, [data-gen-node-portal-dropdown]')) return;
            if (targetEl?.closest('[data-asset-at-mention-dropdown]')) return;
            if (targetEl?.closest('[data-focus-edit-mode-banner]')) return;
            if (isGenPromptRefFloatingTarget(target)) return;

            const isConnectorPointerDown = !!targetEl?.closest(
                '.node-output-connector-hit, .node-input-connector-hit, .connector',
            );
            if (
                shouldKeepCompactPromptOpenForFrameWire &&
                (connectingSource || connectingTarget || isConnectorPointerDown)
            ) {
                return;
            }

            // 焦点编辑：点击画布空白关闭提示词；点击节点时由节点自身逻辑处理
            if (focusEditActive) {
                const clickedNode = targetEl?.closest('.node-wrapper');
                if (!clickedNode) {
                    closeCompactWidgetPromptPanel();
                }
                return;
            }

            closeCompactWidgetPromptPanel();
        };
        window.addEventListener('pointerdown', onDocPointerDown, true);
        return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
    }, [
        closeCompactWidgetPromptPanel,
        compactWidgetPromptOpen,
        node.type,
        node.settings?.veoFramesMode,
        node.settings?.geminiOmniFlashWorkflowMode,
        node.settings?.klingNative4kWorkflowMode,
        node.settings?.happyHorseWorkflowMode,
        node.settings?.klingV4FalWorkflowMode,
        node.settings?.model,
        currentModel,
        connectingSource,
        connectingTarget,
        focusEditActive,
    ]);

    useEffect(() => {
        if (
            selectedNodeId != null &&
            selectedNodeId !== node.id &&
            compactWidgetPromptOpen &&
            !focusEditActive
        ) {
            closeCompactWidgetPromptPanel();
        }
    }, [selectedNodeId, node.id, compactWidgetPromptOpen, closeCompactWidgetPromptPanel, focusEditActive]);

    useEffect(() => {
        if (!compactWidgetPromptOpen) {
            setGenPromptPanelOpen(node.id, false);
            onGenPromptPanelUiChange?.(node.id, false);
        }
    }, [compactWidgetPromptOpen, node.id, onGenPromptPanelUiChange]);

    useEffect(() => {
        return () => {
            // 打开中被壳切换卸载（轻壳/完整壳、画质升级等）：交给紧接着挂载的新实例继续打开
            if (promptOpenIntentRef.current) rearmCompactGenPromptAutoOpen(node.id);
            setGenPromptPanelOpen(node.id, false);
        };
    }, [node.id]);

    useEffect(() => {
        if (!wasCompactWidgetRef.current) {
            setCompactWidgetPromptOpen(false);
        }
        wasCompactWidgetRef.current = true;
    }, []);

    return {
        compactWidgetPromptOpen,
        compactWidgetPromptOpenRef,
        compactPromptAutoFocusSeq,
        isCompactFloatingPromptPanel,
        suppressCompactPromptOnPreviewClick,
        compactWidgetRootRef,
        compactGenPreviewRef,
        compactGenPreviewAnchorRef,
        compactGenStackRef,
        computeCompactStackAlignRef,
        compactGenAlignSettleUntilRef,
        openCompactWidgetPromptPanel,
        closeCompactWidgetPromptPanel,
        restoreGenNodeCanvasSelection,
        handleCompactPreviewPointerDown,
    };
}
