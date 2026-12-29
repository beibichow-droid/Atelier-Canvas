import React, { forwardRef, memo, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { registerCanvasNodeLabel } from '../../utils/canvasNodeLabelScale';
import type { CanvasNode } from '../../types';
import { sanitizeCanvasDisplayText } from '../../utils/canvasDisplayText';
import { formatInputImageResolutionLabel, formatPreviewNodeHeaderSizeLabel, formatNodeNameLabelDisplay,
    isDefaultPreviewNodeTitle, resolveInputImageHeaderLabel, resolveCanonicalNodeHeaderLabel, localizeNodeHeaderLabel } from './nodeTitleLabels';
import { canvasNodeMenuTypeIcon } from './nodeTitleIcon';
import { CanvasPinColorDots } from './pin/CanvasPinChrome';
import { parseColorPins } from '../../utils/canvasColorPins';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 绘画/视频节点右上角分辨率标签（如 1440 × 2560）的屏幕宽度 + 间距 */
const GEN_HEADER_SIZE_RESERVE_PX = 96;

export type CanvasNodeTitleHandle = { startEditing: () => void };
export type CanvasNodeTitleProps = {
    node: CanvasNode; visible: boolean; isDark: boolean; width: number; isPaintToolMode: boolean;
    /** 删除钮/计时仍随缩放带淡出；标题本身保持可见。 */
    zoomBandUiOpacity?: number;
    useFloatScaleChrome?: boolean;
    hideAllInputImagePreviews: boolean; inputImageLocalPreviewHidden: boolean;
    hideMediaResolutionLabelOnLightThumb: boolean;
    updateNode?: (id: string, patch: Partial<CanvasNode>) => void;
    handleNodeHoverChromeEnter: () => void;
    handleNodeHoverChromeBodyLeave: (event: React.MouseEvent) => void;
};

/** Title owns its draft; keystrokes do not rerun the node shell or media subtree. */
export const CanvasNodeTitle = memo(forwardRef<CanvasNodeTitleHandle, CanvasNodeTitleProps>(function CanvasNodeTitle({
    node, visible, isDark, width, isPaintToolMode, useFloatScaleChrome = false, updateNode,
    hideAllInputImagePreviews, inputImageLocalPreviewHidden, hideMediaResolutionLabelOnLightThumb,
    handleNodeHoverChromeEnter, handleNodeHoverChromeBodyLeave,
}, ref) {
    useUiLanguage();
    const [isEditingName, setIsEditingName] = useState(false);
    const [editingName, setEditingName] = useState(() => sanitizeCanvasDisplayText(node.nodeName));
    const nameInputRef = useRef<HTMLInputElement>(null);
    const editing = useRef(false);
    const startEditing = () => { editing.current = true; setEditingName(sanitizeCanvasDisplayText(node.nodeName)); setIsEditingName(true); };
    useImperativeHandle(ref, () => ({ startEditing }), [node.nodeName]);
    useEffect(() => {
        if (!isEditingName) setEditingName(sanitizeCanvasDisplayText(node.nodeName));
        if (isEditingName && visible) { nameInputRef.current?.focus(); nameInputRef.current?.select(); }
    }, [node.nodeName, isEditingName, visible]);
    const handleSaveName = () => {
        if (!editing.current) return;
        editing.current = false;
        updateNode?.(node.id, { nodeName: sanitizeCanvasDisplayText(editingName) || undefined });
        setIsEditingName(false);
    };
    const handleCancelEdit = () => {
        editing.current = false; setEditingName(sanitizeCanvasDisplayText(node.nodeName)); setIsEditingName(false);
    };
    const labelChromeRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = labelChromeRef.current;
        if (!el) return undefined;
        return registerCanvasNodeLabel(el);
    }, [visible, useFloatScaleChrome]);
    const labelScale = 'var(--node-label-scale, 1)', labelMaxLogicalWidth = width;
    /** 预览节点标题：部分模型名为占位符「TISP」时不显示在标签栏 */
    const previewSettingsForLabel = node.settings as Record<string, unknown> | undefined;
    const rawPreviewExpandName = previewSettingsForLabel?.expandModelName;
    const rawPreviewEraserName = previewSettingsForLabel?.eraserModelName;
    const showPreviewExpandModelLabel =
        node.type === 'preview' &&
        typeof rawPreviewExpandName === 'string' &&
        rawPreviewExpandName.trim() !== '' &&
        rawPreviewExpandName.trim().toUpperCase() !== 'TISP';
    const showPreviewEraserModelLabel =
        node.type === 'preview' &&
        typeof rawPreviewEraserName === 'string' &&
        rawPreviewEraserName.trim() !== '' &&
        rawPreviewEraserName.trim().toUpperCase() !== 'TISP';
    const gridStitchProgress = Number(
        (node.settings as Record<string, unknown> | undefined)?._gridStitchProgress,
    );
    const showGridStitchProgress =
        node.type === 'preview' &&
        Number.isFinite(gridStitchProgress) &&
        gridStitchProgress > 0 &&
        gridStitchProgress < 100;
    // 宫格拼接进度与标签同显时收紧与节点顶边间距；无进度时 8px（对齐 tapnow 标题行）
    const labelChromeMarginBottom = showGridStitchProgress ? '2px' : '8px';
    const hideDefaultPreviewName =
        node.type === 'preview' &&
        !showPreviewExpandModelLabel &&
        !showPreviewEraserModelLabel &&
        isDefaultPreviewNodeTitle(node.nodeName);
    const previewSizeLabel =
        node.type === 'preview'
            ? formatPreviewNodeHeaderSizeLabel(
                  previewSettingsForLabel?.previewActualSize,
                  previewSettingsForLabel?.previewSize,
              )
            : '';
    const previewGenerationTime =
        node.type === 'preview' && typeof node.settings?.generationTime === 'string'
            ? node.settings.generationTime
            : '';
    const previewEraserResolution =
        node.type === 'preview' &&
        typeof (node.settings as { eraserResolution?: unknown } | undefined)?.eraserResolution === 'string'
            ? String((node.settings as { eraserResolution?: string }).eraserResolution)
            : '';
    const previewTitleRowEmpty =
        hideDefaultPreviewName &&
        !previewSizeLabel &&
        !previewGenerationTime &&
        !previewEraserResolution &&
        !showGridStitchProgress &&
        (node.type === 'preview' || parseColorPins(node).length === 0);

    if (!visible || (previewTitleRowEmpty && !isEditingName)) return null;
    return (
            <div 
                    ref={labelChromeRef}
                    data-node-label-chrome
                    data-node-hover-chrome-body
                    onMouseEnter={handleNodeHoverChromeEnter}
                    onMouseLeave={handleNodeHoverChromeBodyLeave}
                    className={`absolute left-0 z-50 min-w-0 overflow-hidden transition-opacity duration-200 ease-out flex flex-col gap-1${useFloatScaleChrome ? ' node-float-chrome' : ''}`}
                    style={{
                        bottom: '100%',
                        left: 4,
                        // 标题只留一行缝，不跟提示词浮层共用 --float-offset（那会把文本/Agent 标题抬得过高）
                        // 间距是世界像素，跟画布一起缩放（对齐 tapnow 的 pb-2）
                        marginBottom: labelChromeMarginBottom,
                        transform: `scale(${labelScale})`,
                        transformOrigin: 'left bottom', // 以底部为锚点，标签向上放大，不进入节点内
                        // 上传节点等：标题行用 100% 跟随外壳实时宽度（缩放只改 DOM，不改 React state）
                        // 分辨率 ml-auto 才能贴住当前右缘，而不是等 mouseup 后才跳过去
                        // 所有缩放档共用标题比例，切换远景轻壳时不跳变。
                        ...(node.type === 'input-image' ||
                        node.type === 'topaz-upscale' ||
                        node.type === 'jimeng-super-resolution' ||
                        node.type === 'image-wash' || node.type === 'image-upscale' || node.type === 'fal-rembg' || node.type === 'layer-decomposition' ||
                        node.type === 'motion-control' || node.type === 'virtual-try-on' || node.type === 'video-relight'
                            ? {
                                width: `calc(100% / ${labelScale})`,
                                maxWidth: 'none',
                            }
                            : node.type === 'gen-image' || node.type === 'gen-video'
                              ? {
                                // 右侧分辨率与标题同比例缩放，这里在标题坐标里给它留出位置，避免远景重叠
                                width: useFloatScaleChrome ? `calc(${labelMaxLogicalWidth}px / ${labelScale} - ${GEN_HEADER_SIZE_RESERVE_PX}px)` : undefined,
                                maxWidth: `calc(${labelMaxLogicalWidth}px / ${labelScale} - ${GEN_HEADER_SIZE_RESERVE_PX}px)`,
                              }
                              : {
                                width: useFloatScaleChrome ? `calc(${labelMaxLogicalWidth}px / ${labelScale})` : undefined,
                                maxWidth: `calc(${labelMaxLogicalWidth}px / ${labelScale})`,
                            }),
                        pointerEvents: useFloatScaleChrome ? undefined : (isPaintToolMode ? 'none' : 'auto'), // 【裁剪/标记】工具模式下标题行穿透，避免中断绘制/打点
                        // 极小缩放档不写 inline opacity，交给 zoom-oss-lod-tiny 的标题规则；其余档保持不透明
                        opacity: useFloatScaleChrome ? undefined : 1,
                    }}
                >
                    {showGridStitchProgress && (
                            <div
                                className="h-1 w-full min-w-[120px] overflow-hidden rounded-full bg-red-500/20"
                                aria-hidden
                            >
                                <div
                                    className="h-full rounded-full bg-red-500 transition-[width] duration-200 ease-out"
                                    style={{
                                        width: `${Math.max(4, Math.min(100, gridStitchProgress))}%`,
                                    }}
                                />
                            </div>
                    )}
                    {isEditingName ? (
                        <input
                            ref={nameInputRef}
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onBlur={handleSaveName}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveName();
                                } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    handleCancelEdit();
                                }
                            }}
                            className={`px-1.5 py-0.5 text-xs font-medium border-transparent rounded outline-none bg-transparent ${
                                isDark 
                                    ? 'text-zinc-100' 
                                    : 'text-zinc-900'
                            }`}
                            style={{ 
                                minWidth: '80px', 
                                maxWidth: `${labelMaxLogicalWidth}px`,
                            }}
                        />
                    ) : (
                        <div
                            data-node-title
                            className={
                                node.type === 'input-image' ||
                                node.type === 'topaz-upscale' ||
                                node.type === 'jimeng-super-resolution' ||
                                node.type === 'image-wash' || node.type === 'image-upscale' || node.type === 'fal-rembg' || node.type === 'layer-decomposition' ||
                                node.type === 'motion-control' || node.type === 'virtual-try-on' || node.type === 'video-relight'
                                    ? 'flex min-w-0 flex-1 w-full items-center gap-1.5 overflow-hidden'
                                    : `flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden ${useFloatScaleChrome ? 'w-full' : ''}`
                            }
                        >
                            {/* 图片输入节点：标题行占满节点宽，分辨率 ml-auto 贴最右侧 */}
                            {/* 标题左侧图标：与画布插入菜单 NODE_TYPES 一致；图片输入可点此切换画布内预览显隐 */}
                            {node.type === 'input-image' && updateNode ? (
                                <button
                                    type="button"
                                    disabled={hideAllInputImagePreviews}
                                    className={`shrink-0 rounded p-0.5 -m-0.5 flex items-center justify-center border-0 bg-transparent outline-none ${
                                        hideAllInputImagePreviews
                                            ? 'cursor-not-allowed'
                                            : 'cursor-pointer'
                                    }`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        if (hideAllInputImagePreviews) return;
                                        const cur = Boolean((node.settings as Record<string, unknown>)?.inputImagePreviewHidden);
                                        updateNode(node.id, {
                                            settings: { ...node.settings, inputImagePreviewHidden: !cur },
                                        });
                                    }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    data-tip={
                                        hideAllInputImagePreviews
                                            ? tUi("已全局隐藏图片预览，请点右上角「隐图」恢复")
                                            : inputImageLocalPreviewHidden
                                              ? tUi("显示画布预览")
                                              : tUi("隐藏画布预览（减轻渲染，不影响连线）")
                                    }
                                >
                                    {canvasNodeMenuTypeIcon(node, isDark)}
                                </button>
                            ) : hideDefaultPreviewName ? null : (
                                canvasNodeMenuTypeIcon(node, isDark)
                            )}
                            {node.type === 'preview' &&
                                (() => {
                                    const label = previewSizeLabel;
                                    return label ? (
                                <span 
                                    className={`text-[9px] font-light shrink-0 ${
                                        isDark ? 'text-zinc-200' : 'text-zinc-700'
                                    }`}
                                >
                                    {label}
                                </span>
                                    ) : null;
                                })()}
                            {/* 节点名称/文件名：绘画/视频/上传（含生产历史拖入）固定 8 字 + ...；其它按节点宽度 CSS 省略。完整名悬停 title；编辑时仍用全名 */}
                            {/* 图片输入：空态 Upload，有素材时按类型显示 Image/Video/Audio；文本/绘画/视频/音乐/Agent 用英文类型标签 */}
                            {!hideDefaultPreviewName && (() => {
                                const namedFromNode = sanitizeCanvasDisplayText(node.nodeName);
                                const fallbackRoleOrMusic =
                                    sanitizeCanvasDisplayText(node.settings?.aiRoleName) ||
                                    sanitizeCanvasDisplayText(node.settings?.musicTitle) ||
                                    '';
                                const storedNodeName = namedFromNode || fallbackRoleOrMusic;
                                const canonicalHeaderLabel = resolveCanonicalNodeHeaderLabel(node);
                                const fullNodeNameLabel = localizeNodeHeaderLabel(node,
                                    node.type === 'director-3d'
                                        ? (node.settings?.smartBuild ? '智能搭建' : '3D导演台')
                                        : node.type === 'preview' && showPreviewExpandModelLabel
                                          ? tUi('智能扩图 · {0}', sanitizeCanvasDisplayText(rawPreviewExpandName, tUi('模型')))
                                          : node.type === 'preview' && showPreviewEraserModelLabel
                                            ? tUi('智能擦除 · {0}', sanitizeCanvasDisplayText(rawPreviewEraserName, tUi('模型')))
                                            : node.type === 'input-image'
                                              ? resolveInputImageHeaderLabel(node)
                                              : namedFromNode
                                                ? canonicalHeaderLabel || namedFromNode
                                                : fallbackRoleOrMusic ||
                                                  canonicalHeaderLabel ||
                                                  '未命名节点');
                                // 分镜产物（含 MCP 写入的「S01｜…」）同样单行 8 字截断，不再两行折行
                                const isFixedEightCharLabel =
                                    node.type === 'gen-image' ||
                                    node.type === 'gen-video' ||
                                    node.type === 'input-image';
                                const shortNodeNameLabel = isFixedEightCharLabel
                                    ? formatNodeNameLabelDisplay(fullNodeNameLabel, 8)
                                    : fullNodeNameLabel;
                                const tooltipName =
                                    node.type === 'input-image' &&
                                    storedNodeName &&
                                    storedNodeName !== fullNodeNameLabel
                                        ? storedNodeName
                                        : fullNodeNameLabel;
                                return (
                            <span 
                                data-node-name-label
                                onClick={() => {
                                    startEditing();
                                }}
                                onDoubleClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    startEditing();
                                }}
                                className="text-xs font-medium cursor-pointer min-w-0 flex-1 truncate overflow-hidden whitespace-nowrap"
                                style={{ 
                                    writingMode: 'horizontal-tb',
                                    textOrientation: 'mixed',
                                    letterSpacing: '-0.03em',
                                    lineHeight: 1.5,
                                }}
                                title={tooltipName}
                            >
                                {shortNodeNameLabel}
                            </span>
                                );
                            })()}
                            {node.type === 'preview' || node.type === 'table-editor-node' ? null : <CanvasPinColorDots pins={parseColorPins(node)} />}
                            {node.type === 'input-image' &&
                                !hideMediaResolutionLabelOnLightThumb &&
                                !!node.settings?.imageSize && (
                                <span
                                    data-node-media-resolution
                                    className={`ml-auto text-[9px] font-light shrink-0 whitespace-nowrap tabular-nums ${
                                        isDark ? 'text-zinc-200' : 'text-zinc-500'
                                    }`}
                                >
                                    {formatInputImageResolutionLabel(String(node.settings!.imageSize))}
                                </span>
                            )}
                            {(node.type === 'topaz-upscale' ||
                                node.type === 'jimeng-super-resolution' ||
                                node.type === 'image-wash' || node.type === 'image-upscale' || node.type === 'fal-rembg' || node.type === 'virtual-try-on' || node.type === 'layer-decomposition') &&
                                !hideMediaResolutionLabelOnLightThumb &&
                                (() => {
                                    const st = node.settings as Record<string, unknown> | undefined;
                                    const label = formatPreviewNodeHeaderSizeLabel(
                                        st?.previewActualSize,
                                        st?.previewSize,
                                    );
                                    // 缩略图常见边长不当作真实分辨率展示
                                    const parsed = label.match(/(\d+)\s*[×xX]\s*(\d+)/);
                                    if (parsed) {
                                        const w = Number(parsed[1]);
                                        const h = Number(parsed[2]);
                                        if (
                                            Number.isFinite(w) &&
                                            Number.isFinite(h) &&
                                            Math.max(w, h) <= 560
                                        ) {
                                            return null;
                                        }
                                    }
                                    return label ? (
                                        <span
                                            data-node-media-resolution
                                            className={`ml-auto text-[9px] font-light shrink-0 whitespace-nowrap tabular-nums ${
                                                isDark ? 'text-zinc-200' : 'text-zinc-500'
                                            }`}
                                            title={label}
                                        >
                                            {label}
                                        </span>
                                    ) : null;
                                })()}
                            {/* 紧凑 AI 绘画/视频：分辨率已移至 GenImageVideoNodeInline 顶栏，与「开始生成」同组（在按钮左侧；无按钮时单独贴右） */}

                            {/* 【新增】预览节点生成耗时标签（灰色小字体） */}
                            {previewGenerationTime ? (
                                <span
                                    className={`ml-1 px-1 py-0.5 rounded text-[10px] font-light shrink-0 ${
                                        isDark ? 'text-zinc-500' : 'text-zinc-500'
                                    }`}
                                >
                                    {previewGenerationTime}
                                </span>
                            ) : null}
                            {/* 【智能擦除】精度标签（Auto/1K/2K/4K） */}
                            {previewEraserResolution ? (
                                <span
                                    className={`ml-1 px-1 py-0.5 rounded text-[10px] font-light shrink-0 ${
                                        isDark ? 'text-zinc-500' : 'text-zinc-500'
                                    }`}
                                >
                                    {tUi("精度 ")}{previewEraserResolution}
                                </span>
                            ) : null}
                        </div>
                    )}
                    
                </div>
    );
}));
