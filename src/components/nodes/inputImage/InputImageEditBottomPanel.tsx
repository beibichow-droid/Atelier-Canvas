import { EditImageSizeParameters } from './editor/EditImageSizeParameters';
import { EditImageOutputFormat } from './editor/EditImageOutputFormat';
import { EditImageModelOptions } from './editor/EditImageModelOptions';
import { prepareEditImageModelSettings } from './editor/prepareEditImageModelSettings';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Image as ImageIcon,
    Scissors,
    PenTool,
    Eraser,
    Move,
    ArrowUp,
    Loader2,
    Undo2,
    Redo2,
} from 'lucide-react';
import { asElementRef } from '../../../utils/asElementRef';
import { contentStore } from '../../../utils/contentStore';
import type { InputImageEditToolbarApi } from './inputImageEditToolbarApi';
import {
    EditImagePortalMenu,
    EditImageEraserToolbar,
    EDIT_IMAGE_MAX_REFERENCES,
} from './inputImageEditImagePrimitives';
import {
    editImagePanelShellClass,
    resolveEditImageUiResolution,
    resolveEditImageUiRatio,
    storeEditImageModelId,
} from './utils/inputImageEditImageHelpers';
import { isGptImage2FalModel } from '../../../config/api.constants';
import {
    saveModelSettings,
} from '../../../utils/modelSettingsMemory';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
} from '../../../utils/mediaHostingOss';
import { compactGenImageOssToolbarLabel } from '../../../utils/genImageToolbarLayout';
import { PlatformGroupPicker } from '../../UI/PlatformGroupPicker';
import { ModelBrandLogo } from '../../UI/ModelBrandLogo';
import { GenNodePortalDropdownMenu } from '../../UI/GenNodePortalDropdownMenu';
import { GenModelChannelBar, GenModelChannelRail, GenModelChannelSubBar } from '../genImageVideo/GenModelChannelBar';
import { useModelChannelStyle } from '../../../utils/modelChannelStyle';
import { formatGenModelChannelLabel, useGenModelChannelFilter } from '../genImageVideo/useGenModelChannelFilter';
import { resolveGenModelChannel } from '../../../utils/genModelChannel';
import { collectNonEmptyChannelValues } from '../../../utils/modelChannelVisibility';
import { ConnectedReferenceImageStrip } from '../ConnectedReferenceImageStrip';
import { CanvasReferencePickerButton } from '../genImageVideo/CanvasReferencePickerButton';
import { EditImagePromptArea } from '../EditImagePromptArea';
import { PromptComposerPopup } from '../PromptComposerPopup';
import { usePromptExpandMode } from '../../../utils/promptExpandMode';
import {
    GPT_IMAGE_2_MODEL_FAMILY_IDS,
} from '../../../utils/dropdownScrollToSelected';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';

export type InputImageEditBottomPanelProps = {
    api: InputImageEditToolbarApi;
    embedded?: boolean;
};

export function InputImageEditBottomPanel({ api, embedded = false }: InputImageEditBottomPanelProps) {
    useUiLanguage();
    const isSplitChannelStyle = useModelChannelStyle() === 'split';
    const promptExpandMode = usePromptExpandMode();
    const [composerPopup, setComposerPopup] = useState(false);
    const closeComposerPopup = useCallback(() => setComposerPopup(false), []);
    const {
        editImageBottomAnchorRef,
        editImageToolsAnchorRef,
        isDark,
        node,
        updateNode,
        connections,
        nodes,
        setConnections,
        getConnectedInputImages,
        getConnectedInputItems,
        activeDropdown,
        setActiveDropdown,
        suppressDropdownCloseBriefly,
        closeEditImageTool,
        editLayersCanUndo,
        editLayersCanRedo,
        undoEditImageLayers,
        redoEditImageLayers,
        editImageCanvasWorkspace,
        editImageMode,
        setEditImageMode,
        editImageRegionConfirmed,
        setEditImageRegionConfirmed,
        isEditImageEraserPainting,
        setIsEditImageEraserPainting,
        setIsEraserPainting,
        isEditImageLayerMoveMode,
        setIsEditImageLayerMoveMode,
        editImageExtraLayers,
        editImageError,
        setEditImageError,
        eraserBrushWidth,
        editImageEraserOpacity,
        editImageEraserFeather,
        setEraserBrushWidth,
        setEditImageEraserOpacity,
        setEditImageEraserFeather,
        setEditImageLayerEraserBlob,
        setEditImageEraserResetKey,
        setEraserModelId,
        setEditImageEraserReadyLayerKey,
        editImageModelId,
        setEditImageModelId,
        editImageConfigList,
        isEditImageToolbarCompact,
        editImageGpt2CustomToolbarReservedPx,
        editImageModelBtnRef,
        editImageModelConfig,
        isEditingImage,
        isEditImageModelDropdownOpen,
        editImageActiveNodeId,
        editImageModelDropdownMenuWidth,
        editImageModelMenuRef,
        getEraserModelDisplayName,
        setEditImageResolution,
        setEditImageRatio,
        editImageGlobalOssEnabled,
        editImageOssConfigured,
        editImageMediaHostingProvider,
        editImageGenUseAliyunOss,
        setEditImageGenUseAliyunOss,
        nodeSettingsRef,
        showEditImageThirdPartyPlatformUi,
        editImagePlatformGroup,
        isEditImageGpt2SizeToolbar,
        editImageRatio,
        editImageRatioOptions,
        editImageResolution,
        editImageResolutionOptions,
        isEditImageGpt2FmtDropdownOpen,
        insertEditImageAtReference,
        editImageSourceLeadingSlot,
        editImagePromptExpandControl,
        setEditImagePromptExpandControl,
        editImagePromptRef,
        editImagePrompt,
        setEditImagePrompt,
        handleEditImageUse,
        editImageSourcePreviewSrc,
        editImageAllRefs,
        editImagePromptReferenceItems,
        editImageMergedAtMentionItems,
        editImageAssetAtMentionCategories,
        handleEditImageSelectAssetAtMention,
        handleEditImageRefPaste,
        appendEditImageUploadedRefs,
        onStartCanvasReferencePick,
        canvasPickActive = false,
    } = api;

    const editImageRefFileInputRef = useRef<HTMLInputElement>(null);
    const {
        visibleModels: channelEditImageConfigs,
        selectedChannel: editImageChannel,
        onSelectChannel: onSelectEditImageChannel,
        menuWidth: editImageChannelMenuWidth,
        activeGatewayHidden: editImageActiveGatewayHidden,
    } = useGenModelChannelFilter(editImageConfigList);
    const editImageNonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(editImageConfigList, resolveGenModelChannel),
        [editImageConfigList],
    );
    const editImageModelOptionKeys = useMemo(
        () => channelEditImageConfigs.map((c) => c.id),
        [channelEditImageConfigs],
    );
    const editImageTriggerLabel = editImageModelConfig
        ? formatGenModelChannelLabel(editImageModelConfig)
        : 'Model';
    const editImageSubmitDisabled = isEditingImage || !editImageModelId;
    const canAddEditImageRef = editImageAllRefs.length < EDIT_IMAGE_MAX_REFERENCES;
    const showComposer =
        !isEditImageEraserPainting &&
        !isEditImageLayerMoveMode &&
        (editImageMode === 'whole' || editImageRegionConfirmed);
    useEffect(() => {
        if (promptExpandMode !== 'popup' || !showComposer) setComposerPopup(false);
    }, [promptExpandMode, showComposer]);
    const activeToolHint = isEditImageEraserPainting
        ? '在当前图层上涂抹要移除的区域'
        : isEditImageLayerMoveMode
          ? '按住图片中的当前图层拖动位置'
          : editImageMode === 'region' && !editImageRegionConfirmed
            ? '在图片上拖拽框选需要修改的区域'
            : '';
    void editImageGpt2CustomToolbarReservedPx;

    const handleEditImageRefFiles = async (files: FileList | null) => {
        if (!files?.length) return;
        const urls: string[] = [];
        for (const file of Array.from(files)) {
            if (!file.type.startsWith('image/')) continue;
            try {
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result || ''));
                    reader.onerror = () => reject(reader.error);
                    reader.readAsDataURL(file);
                });
                urls.push(await contentStore.storeImageUrlAsRef(dataUrl));
            } catch {
                setEditImageError('参考图上传失败');
            }
        }
        if (urls.length) {
            setEditImageError(null);
            await appendEditImageUploadedRefs(urls);
        }
    };

    const toolBtnClass = (active: boolean) =>
        `flex h-8 items-center justify-center gap-1 rounded-xl text-xs transition-colors ${
            editImageCanvasWorkspace ? 'w-8 px-0' : 'px-2'
        } ${
            active
                ? isDark
                    ? 'bg-white/12 text-white'
                    : 'bg-[#1f1f1f] text-white'
                : isDark
                  ? 'text-zinc-300 hover:bg-white/10'
                  : 'text-zinc-600 hover:bg-zinc-100'
        }`;

    const toolsRow = (
        <div
            className={`flex min-h-11 items-center gap-1 px-2 py-1 overflow-x-auto rh-scroll-minimal ${
                editImageCanvasWorkspace
                    ? `w-max max-w-[calc(100vw-24px)] rounded-full border ${
                          isDark ? 'border-zinc-800 bg-[#1f1f1f]' : 'border-[rgba(0,0,0,0.18)] bg-white'
                      }`
                    : `${showComposer || isEditImageEraserPainting ? 'border-b' : ''} ${
                          isDark ? 'border-white/[0.08] bg-black/10' : 'border-zinc-200 bg-zinc-50'
                      }`
            }`}
        >
            {!editImageCanvasWorkspace || !showComposer ? (
                <button
                    type="button"
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm transition-colors ${
                        isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-500'
                    }`}
                    onClick={() => void closeEditImageTool()}
                    title={tUi("关闭改图")}
                >
                    ×
                </button>
            ) : null}
            {editImageCanvasWorkspace ? (
                <>
                    <button
                        type="button"
                        disabled={!editLayersCanUndo}
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
                            editLayersCanUndo
                                ? isDark
                                    ? 'text-zinc-200 hover:bg-white/10'
                                    : 'text-zinc-700 hover:bg-zinc-100'
                                : 'cursor-not-allowed opacity-30'
                        }`}
                        title={tUi("撤销图层操作")}
                        onClick={undoEditImageLayers}
                    >
                        <Undo2 size={14} />
                    </button>
                    <button
                        type="button"
                        disabled={!editLayersCanRedo}
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
                            editLayersCanRedo
                                ? isDark
                                    ? 'text-zinc-200 hover:bg-white/10'
                                    : 'text-zinc-700 hover:bg-zinc-100'
                                : 'cursor-not-allowed opacity-30'
                        }`}
                        title={tUi("重做图层操作")}
                        onClick={redoEditImageLayers}
                    >
                        <Redo2 size={14} />
                    </button>
                </>
            ) : null}
            <div className={`mr-1 h-6 w-px ${isDark ? 'bg-white/10' : 'bg-zinc-200'}`} />
            <button
                type="button"
                className={toolBtnClass(
                    editImageMode === 'whole' && !isEditImageEraserPainting && !isEditImageLayerMoveMode,
                )}
                onClick={() => {
                    setIsEditImageEraserPainting(false);
                    setIsEditImageLayerMoveMode(false);
                    setEditImageMode('whole');
                }}
                title={tUi("整图改图")}
            >
                <ImageIcon size={14} />
                <span className={editImageCanvasWorkspace ? 'sr-only' : ''}>{tUi("整图")}</span>
            </button>
            <button
                type="button"
                className={toolBtnClass(editImageMode === 'region')}
                onClick={() => {
                    if (editImageMode === 'region') {
                        setEditImageMode('whole');
                        setEditImageRegionConfirmed(false);
                    } else {
                        setEditImageMode('region');
                        setEditImageRegionConfirmed(false);
                        const nextSettings = { ...(node.settings || {}) } as Record<string, unknown>;
                        delete nextSettings.editImageSelection;
                        updateNode(node.id, { settings: nextSettings });
                    }
                }}
                title={editImageMode === 'region' ? tUi("退出局部框选（切回整图）") : tUi("局部框选改图：在图片上拖出选区")}
            >
                <Scissors size={14} />
                <span className={editImageCanvasWorkspace ? 'sr-only' : ''}>{tUi("局部")}</span>
            </button>
            <button
                type="button"
                className={`flex h-8 items-center justify-center gap-1 rounded-xl text-xs ${editImageCanvasWorkspace ? 'w-8 px-0' : 'px-2'} ${
                    isDark ? 'text-zinc-400 hover:bg-white/10' : 'text-zinc-500 hover:bg-zinc-100'
                }`}
                onClick={() => setEditImageMode('region')}
                title={tUi("画笔蒙版后续接入；当前会切到局部选区")}
            >
                <PenTool size={14} />
                <span className={editImageCanvasWorkspace ? 'sr-only' : ''}>{tUi("画笔")}</span>
            </button>
            <button
                type="button"
                className={toolBtnClass(isEditImageEraserPainting)}
                title={
                    editImageExtraLayers.length
                        ? tUi("在选中的改图图层上涂抹并补缺")
                        : tUi("请先生成改图结果图层")
                }
                disabled={!editImageExtraLayers.length}
                onClick={() => {
                    if (!editImageExtraLayers.length) {
                        setEditImageError('请先生成改图结果图层后再使用橡皮');
                        return;
                    }
                    setEditImageError(null);
                    setIsEraserPainting(false);
                    setIsEditImageLayerMoveMode(false);
                    if (editImageModelId) setEraserModelId(editImageModelId);
                    setEditImageEraserReadyLayerKey(null);
                    setIsEditImageEraserPainting((v) => !v);
                }}
            >
                <Eraser size={14} />
                <span className={editImageCanvasWorkspace ? 'sr-only' : ''}>{tUi("橡皮")}</span>
            </button>
            <button
                type="button"
                className={toolBtnClass(isEditImageLayerMoveMode)}
                title={
                    editImageExtraLayers.length
                        ? tUi("在图片区域内拖动移动当前选中图层")
                        : tUi("请先生成改图结果图层")
                }
                disabled={!editImageExtraLayers.length}
                onClick={() => {
                    if (!editImageExtraLayers.length) {
                        setEditImageError('请先生成改图结果图层后再使用移动');
                        return;
                    }
                    setEditImageError(null);
                    setIsEditImageEraserPainting(false);
                    setIsEditImageLayerMoveMode((v) => !v);
                }}
            >
                <Move size={14} />
                <span className={editImageCanvasWorkspace ? 'sr-only' : ''}>{tUi("移动")}</span>
            </button>
            {!editImageCanvasWorkspace ? (
                <div className={`mx-1 h-6 w-px ${isDark ? 'bg-white/10' : 'bg-zinc-200'}`} />
            ) : null}
            <span
                className={`${editImageCanvasWorkspace ? 'sr-only' : ''} whitespace-nowrap text-[11px] ${
                    isDark ? 'text-zinc-500' : 'text-zinc-400'
                }`}
            >
                {activeToolHint || tUi("生成结果输出为新节点，不覆盖原图")}
            </span>
            {editImageCanvasWorkspace ? (
                <>
                    <div className={`mx-1 h-6 w-px shrink-0 ${isDark ? 'bg-white/10' : 'bg-zinc-200'}`} />
                    <EditImageEraserToolbar
                        isDark={isDark}
                        compact
                        brushWidth={eraserBrushWidth}
                        brushOpacity={editImageEraserOpacity}
                        brushFeather={editImageEraserFeather}
                        onBrushWidth={setEraserBrushWidth}
                        onBrushOpacity={setEditImageEraserOpacity}
                        onBrushFeather={setEditImageEraserFeather}
                        onClear={() => {
                            setEditImageLayerEraserBlob(null);
                            setEditImageEraserResetKey((k) => k + 1);
                        }}
                    />
                </>
            ) : null}
        </div>
    );

    const errorBanner = editImageError ? (
        <div
            className={`mx-auto mt-2 max-w-[560px] rounded-lg px-3 py-1.5 text-xs shadow-lg ${
                isDark
                    ? 'bg-red-950/95 text-red-200 border border-red-500/30'
                    : 'bg-red-50 text-red-700 border border-red-200'
            }`}
        >
            {editImageError}
        </div>
    ) : null;

    return (
        <>
            {editImageCanvasWorkspace ? (
                <EditImagePortalMenu
                    open
                    anchorRef={editImageToolsAnchorRef}
                    isDark={isDark}
                    placement="below"
                    align="center"
                    gap={8}
                    matchAnchorWidth={false}
                    unstyled
                    dataPortalAttr="data-edit-image-tools-toolbar"
                    className="w-fit max-w-[calc(100vw-24px)]"
                >
                    {toolsRow}
                    {showComposer ? null : errorBanner}
                </EditImagePortalMenu>
            ) : null}

            {showComposer || (!embedded && !editImageCanvasWorkspace) || (embedded && Boolean(editImageError)) ? (
                <EditImagePortalMenu
                    inline={embedded}
                    open
                    anchorRef={editImageBottomAnchorRef}
                    isDark={isDark}
                    placement="below"
                    align="center"
                    gap={embedded ? 16 : editImageCanvasWorkspace ? 8 : 28}
                    matchAnchorWidth={editImageCanvasWorkspace && showComposer}
                    unstyled
                    dataPortalAttr="data-edit-image-bottom-panel"
                    className={
                        showComposer
                            ? editImageCanvasWorkspace
                                ? 'w-[min(860px,calc(100vw-48px))]'
                                : 'w-[min(860px,94vw)]'
                            : 'w-[min(650px,calc(100vw-32px))] max-w-[calc(100vw-32px)]'
                    }
                >
                    <PromptComposerPopup open={composerPopup} isDark={isDark} onClose={closeComposerPopup}>
                    <div data-edit-image-composer data-prompt-expanded={!!node.settings?.editImagePromptExpanded} className={`${editImagePanelShellClass(isDark)} relative`}>
                        <input
                            ref={editImageRefFileInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                                void handleEditImageRefFiles(e.target.files);
                                e.target.value = '';
                            }}
                        />
                        {showComposer && !embedded ? (
                            <div className="px-2 pt-2">
                                <ConnectedReferenceImageStrip
                                    scopeNodeId={node.id}
                                    nodeSettings={(node.settings || {}) as Record<string, unknown>}
                                    isDark={isDark}
                                    connections={connections}
                                    nodes={nodes}
                                    getConnectedInputImages={getConnectedInputImages}
                                    getConnectedInputItems={getConnectedInputItems}
                                    setConnections={setConnections}
                                    updateNode={updateNode}
                                    settingsReferenceImagesKey="editImageReferenceImages"
                                    settingsOrderKey="editImageInputImageOrder"
                                    maxCount={EDIT_IMAGE_MAX_REFERENCES}
                                    onInsertAtReference={insertEditImageAtReference}
                                    leadingSlot={editImageSourceLeadingSlot}
                                    trailingSlot={editImagePromptExpandControl}
                                    showPlusSlot={canAddEditImageRef}
                                    plusSlotContent={
                                        canAddEditImageRef ? (
                                            <CanvasReferencePickerButton
                                                isDark={isDark}
                                                active={canvasPickActive}
                                                title={tUi("从画布选择可连接的参考节点")}
                                                onClick={() => {
                                                    if (onStartCanvasReferencePick) {
                                                        onStartCanvasReferencePick();
                                                        return;
                                                    }
                                                    editImageRefFileInputRef.current?.click();
                                                }}
                                            />
                                        ) : undefined
                                    }
                                    className="overflow-visible"
                                    showHoverPreview={false}
                                />
                            </div>
                        ) : null}
                        {!editImageCanvasWorkspace && !embedded ? toolsRow : null}
                        {isEditImageEraserPainting && !editImageCanvasWorkspace && (
                            <div className="px-3 pb-2">
                                <EditImageEraserToolbar
                                    isDark={isDark}
                                    brushWidth={eraserBrushWidth}
                                    brushOpacity={editImageEraserOpacity}
                                    brushFeather={editImageEraserFeather}
                                    onBrushWidth={setEraserBrushWidth}
                                    onBrushOpacity={setEditImageEraserOpacity}
                                    onBrushFeather={setEditImageEraserFeather}
                                    onClear={() => {
                                        setEditImageLayerEraserBlob(null);
                                        setEditImageEraserResetKey((k) => k + 1);
                                    }}
                                />
                            </div>
                        )}

                        {showComposer ? (
                            <div className="flex min-h-0 w-full min-w-0 flex-col px-2 pb-2.5 pt-0">
                                <div
                                    data-edit-image-prompt
                                    className="group/prompt relative mb-1 min-w-0 w-full shrink-0 overflow-hidden px-0.5"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onWheel={(e) => e.stopPropagation()}
                                >
                                    <EditImagePromptArea
                                        nodeId={node.id}
                                        inputRef={editImagePromptRef}
                                        value={editImagePrompt}
                                        onChange={setEditImagePrompt}
                                        isDark={isDark}
                                        isEditingImage={isEditingImage}
                                        editImageModelId={editImageModelId}
                                        onSubmit={() => void handleEditImageUse()}
                                        promptExpanded={composerPopup || !!node.settings?.editImagePromptExpanded}
                                        onPromptExpandedChange={(expanded) => {
                                            updateNode(node.id, {
                                                settings: { ...node.settings, editImagePromptExpanded: expanded },
                                            });
                                        }}
                                        onComposerPopupToggle={
                                            promptExpandMode === 'popup'
                                                ? () => setComposerPopup((open) => !open)
                                                : undefined
                                        }
                                        expandControlOnReferenceStrip={
                                            Boolean(editImageSourcePreviewSrc) || editImageAllRefs.length > 0
                                        }
                                        onExpandControlChange={setEditImagePromptExpandControl}
                                        alwaysShowExpandControl={editImageCanvasWorkspace}
                                        showSubmitButton={false}
                                        assetItems={editImageMergedAtMentionItems}
                                        assetCategories={editImageAssetAtMentionCategories}
                                        onSelectAsset={handleEditImageSelectAssetAtMention}
                                        referenceItems={editImagePromptReferenceItems}
                                        onPasteReferenceUrl={(url) => void handleEditImageRefPaste(url)}
                                    />
                                </div>
                                <div
                                    data-qiaodoumayi-gen-toolbar="true"
                                    className="qiaodoumayi-gen-toolbar flex items-center justify-start shrink-0 relative min-h-[34px] w-full min-w-0 overflow-visible px-0.5 gap-2 rounded-b-[18px]"
                                >
                                    {editImageCanvasWorkspace ? (
                                        <button
                                            type="button"
                                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm transition-colors ${
                                                isDark
                                                    ? 'hover:bg-white/10 text-zinc-300'
                                                    : 'hover:bg-zinc-100 text-zinc-500'
                                            }`}
                                            onClick={() => void closeEditImageTool()}
                                            title={tUi("关闭改图")}
                                        >
                                            ×
                                        </button>
                                    ) : null}
                                    {editImageConfigList.length > 0 ? (
                                        <div className="relative overflow-visible shrink-0" data-model-select-area>
                                            <button
                                                ref={asElementRef(editImageModelBtnRef)}
                                                type="button"
                                                data-qiaodoumayi-gen-model="true"
                                                disabled={isEditingImage}
                                                title={editImageModelConfig ? editImageTriggerLabel : undefined}
                                                onPointerDown={(e) => {
                                                    if (e.button !== 0) return;
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    if (!setActiveDropdown || isEditingImage) return;
                                                    if (!isEditImageModelDropdownOpen) suppressDropdownCloseBriefly();
                                                    setActiveDropdown((prev) =>
                                                        prev?.nodeId === editImageActiveNodeId &&
                                                        prev?.type === 'edit-image-model'
                                                            ? null
                                                            : {
                                                                  nodeId: editImageActiveNodeId,
                                                                  type: 'edit-image-model',
                                                              },
                                                    );
                                                }}
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                }}
                                                className={`node-dropdown-button flex items-center gap-1 pl-1 py-1 rounded text-[10px] transition-colors border w-full max-w-full pr-1 ${
                                                    isDark
                                                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                                        : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                                                }`}
                                            >
                                                <ModelBrandLogo
                                                    modelId={editImageModelId}
                                                    kind="image"
                                                    isDark={isDark}
                                                    config={editImageModelConfig}
                                                    size={13}
                                                    fallback={
                                                        <ImageIcon size={13} className="shrink-0 block" aria-hidden />
                                                    }
                                                />
                                                <span className="min-w-0 flex-1 truncate font-semibold leading-none self-center">
                                                    {tUi(editImageTriggerLabel)}
                                                </span>
                                            </button>
                                            <GenNodePortalDropdownMenu
                                                open={Boolean(setActiveDropdown && isEditImageModelDropdownOpen)}
                                                anchorRef={editImageModelBtnRef}
                                                isDark={isDark}
                                                menuWidth={Math.max(editImageModelDropdownMenuWidth, editImageChannelMenuWidth)}
                                                maxHeight={360}
                                                placement="above"
                                                scrollToSelectedKey={editImageModelId}
                                                scrollFamilyIds={GPT_IMAGE_2_MODEL_FAMILY_IDS}
                                                orderedOptionKeys={editImageModelOptionKeys}
                                                sidebar={isSplitChannelStyle ? (
                                                    <GenModelChannelRail
                                                        isDark={isDark}
                                                        selected={editImageChannel}
                                                        onSelect={onSelectEditImageChannel}
                                                        nonEmptyChannelValues={editImageNonEmptyChannelValues}
                                                    />
                                                ) : undefined}
                                                header={isSplitChannelStyle ? (
                                                    <GenModelChannelSubBar
                                                        isDark={isDark}
                                                        selected={editImageChannel}
                                                    />
                                                ) : (
                                                    <GenModelChannelBar
                                                        isDark={isDark}
                                                        selected={editImageChannel}
                                                        onSelect={onSelectEditImageChannel}
                                                        nonEmptyChannelValues={editImageNonEmptyChannelValues}
                                                    />
                                                )}
                                            >
                                                <div ref={asElementRef(editImageModelMenuRef)}>
                                                    <EditImageModelOptions configs={channelEditImageConfigs} selectedId={editImageModelId} isDark={isDark} variant="edit"
                                                        label={config => formatGenModelChannelLabel(config) || getEraserModelDisplayName(config)}
                                                        emptyText={editImageActiveGatewayHidden ? tUi('当前网关已隐藏，请先切换至其他可见网关') : undefined}
                                                        onSelect={id => {
                                                            const newSettings = prepareEditImageModelSettings(id, node.settings || {}, true);
                                                            updateNode(node.id, { settings: newSettings });
                                                            setEditImageModelId(id);
                                                            setEditImageResolution(
                                                                resolveEditImageUiResolution(
                                                                    id,
                                                                    String(
                                                                        newSettings.gptImage2Resolution ||
                                                                            newSettings.resolution ||
                                                                            '',
                                                                    ),
                                                                ),
                                                            );
                                                            setEditImageRatio(
                                                                resolveEditImageUiRatio(
                                                                    id,
                                                                    String(
                                                                        newSettings.gptImage2AspectRatio ||
                                                                            newSettings.ratio ||
                                                                            editImageRatio,
                                                                    ),
                                                                ),
                                                            );
                                                            storeEditImageModelId(id);
                                                            setActiveDropdown?.(null);
                                                        }} />
                                                </div>
                                            </GenNodePortalDropdownMenu>
                                        </div>
                                    ) : null}

                                    <EditImageSizeParameters nodeId={editImageActiveNodeId} isDark={isDark}
                                        activeDropdown={activeDropdown ?? null} setActiveDropdown={setActiveDropdown}
                                        officialSize={isEditImageGpt2SizeToolbar} modelId={editImageModelId} settings={node.settings || {}}
                                        ratio={editImageRatio} resolution={editImageResolution} ratios={editImageRatioOptions} resolutions={editImageResolutionOptions}
                                        onPatch={patch => {
                                            updateNode(node.id, { settings: { ...(node.settings || {}), ...patch } });
                                            const ratio = patch.gptImage2AspectRatio ?? patch.ratio;
                                            const resolution = patch.gptImage2Resolution ?? patch.resolution;
                                            if (ratio != null) setEditImageRatio(String(ratio));
                                            if (resolution != null) setEditImageResolution(String(resolution));
                                        }}
                                        onRemember={patch => saveModelSettings(editImageModelId, patch)} />

                                    <div className="qiaodoumayi-gen-params min-w-0 flex shrink-0 flex-nowrap items-center gap-x-0.5 overflow-visible">
                                        {!editImageGlobalOssEnabled && editImageOssConfigured ? (
                                            <label
                                                className={`${isEditImageToolbarCompact ? 'px-1.5' : 'px-2'} py-1 text-[10px] rounded border transition-colors flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${
                                                    isDark
                                                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                                        : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                title={getMediaHostingNodeToggleTitle(editImageMediaHostingProvider)}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={editImageGenUseAliyunOss}
                                                    disabled={isEditingImage}
                                                    onChange={(e) => {
                                                        const next = e.target.checked;
                                                        setEditImageGenUseAliyunOss(next);
                                                        const latest = {
                                                            ...(nodeSettingsRef.current as Record<string, unknown>),
                                                        };
                                                        updateNode(node.id, {
                                                            settings: { ...latest, genUseAliyunOss: next },
                                                        });
                                                    }}
                                                    className="h-3 w-3 cursor-pointer shrink-0"
                                                />
                                                <span
                                                    className="whitespace-nowrap"
                                                    title={getMediaHostingNodeToggleLabel(editImageMediaHostingProvider)}
                                                >
                                                    {compactGenImageOssToolbarLabel(
                                                        getMediaHostingNodeToggleLabel(editImageMediaHostingProvider),
                                                        isEditImageToolbarCompact,
                                                    )}
                                                </span>
                                            </label>
                                        ) : null}
                                        {showEditImageThirdPartyPlatformUi ? (
                                            <div className="shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                                                <PlatformGroupPicker
                                                    nodeId={node.id}
                                                    platformGroup={editImagePlatformGroup}
                                                    modelName={editImageModelConfig?.modelName || editImageModelId}
                                                    modelId={editImageModelId}
                                                    modelConfigId={editImageModelId}
                                                    uiResolution={editImageResolution}
                                                    isDark={isDark}
                                                    nodeSettings={node.settings as Record<string, unknown> | undefined}
                                                    updateNode={updateNode}
                                                    compact={false}
                                                    truncateHead3={false}
                                                    plainTextButtonLabel
                                                    buttonVariant="square"
                                                    menuPlacement="above"
                                                    className="!max-w-none"
                                                />
                                            </div>
                                        ) : null}
                                        {isGptImage2FalModel(editImageModelId) ? (
                                            <EditImageOutputFormat value={String(node.settings?.gptImageOutputFormat || 'png')}
                                                open={isEditImageGpt2FmtDropdownOpen} disabled={isEditingImage} isDark={isDark}
                                                onToggle={() => {
                                                    if (!setActiveDropdown) return;
                                                    if (!isEditImageGpt2FmtDropdownOpen) suppressDropdownCloseBriefly();
                                                    setActiveDropdown(previous => previous?.nodeId === editImageActiveNodeId && previous.type === 'edit-gpt2_fmt'
                                                        ? null : { nodeId: editImageActiveNodeId, type: 'edit-gpt2_fmt' });
                                                }}
                                                onSelect={format => {
                                                    updateNode(node.id, { settings: { ...(node.settings || {}), gptImageOutputFormat: format } });
                                                    saveModelSettings(editImageModelId, { gptImageOutputFormat: format });
                                                    setActiveDropdown?.(null);
                                                }} />
                                        ) : null}
                                    </div>

                                    <span className="qiaodoumayi-gen-submit-wrap inline-flex items-center shrink-0 ml-auto">
                                        <button
                                            type="button"
                                            aria-label={tUi("开始改图")}
                                            className="qiaodoumayi-gen-submit shrink-0 active:scale-95"
                                            disabled={editImageSubmitDisabled}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (!editImageSubmitDisabled) void handleEditImageUse();
                                            }}
                                            title={isEditingImage ? tUi("改图生成中") : tUi("开始改图（Ctrl+Enter）")}
                                        >
                                            {isEditingImage ? (
                                                <Loader2 size={16} className="animate-spin" aria-hidden />
                                            ) : (
                                                <ArrowUp size={16} strokeWidth={2.5} aria-hidden />
                                            )}
                                        </button>
                                    </span>
                                </div>
                            </div>
                        ) : null}
                    </div>
                    </PromptComposerPopup>
                    {errorBanner}
                </EditImagePortalMenu>
            ) : null}
        </>
    );
}
