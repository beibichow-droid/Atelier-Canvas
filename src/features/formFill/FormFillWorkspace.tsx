import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    Circle,
    Download,
    Images,
    Loader2,
    PanelLeft,
    Send,
    Sparkles,
    Square,
    Triangle,
    Upload,
    X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { FalToolCanvasSender } from '../../app/studioShell/StudioFalToolWorkspace';
import { apiConfigManager } from '../../config';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import {
    flowImageResolutions,
    flowImageThinking,
    isFlowWebModel,
    type FlowImageSize,
    type FlowThinkingLevel,
} from '../../config/flowWebModels';
import {
    conversationMediaModels,
    getChatAgentResolutionOptions,
} from '../../utils/chatAgentGenPrefs';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { motionCanvasAssets, motionHistoryAsset, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { probeFlowChannelConnection } from '../blueprintEditor/blueprintService';
import {
    FORM_FILL_FLOW_RES_KEY,
    FORM_FILL_FLOW_THINKING_KEY,
    FORM_FILL_MODEL_KEY,
    FORM_FONT_OPTIONS,
    FORM_MATERIAL_OPTIONS,
    FORM_RATIO_DIMENSIONS,
    FORM_WEIGHT_OPTIONS,
    type FormAspectRatio,
    type FormContainerItem,
    type FormFillImageItem,
    type FormFillMode,
    type FormLineMode,
    type FormMaskScale,
    type FormMaterialId,
    type FormViewMode,
} from './formFillTypes';
import {
    buildFormSilhouetteMaskDataUrl,
    createTomatoPresetUrl,
    renderContainerMaskCanvas,
    renderImageFillPreviewCanvas,
    renderPillowTerritoryMapDataUrl,
    renderTextFillPreviewCanvas,
    splitFormFillRows,
} from './formFillEngine';
import {
    renderFormFillImageWithAi,
    renderFormFillTextWithAi,
    saveFormFillPngAsHistory,
    type FormFillAiContext,
} from './formFillService';
import './formFill.css';

interface FormFillWorkspaceProps {
    host: HTMLElement | null;
    apiConfigs: ApiConfig[];
    runEditImage: EditImageRunner;
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[];
    onBack: () => void;
    onSendToCanvas?: FalToolCanvasSender;
}

function readStorage(key: string): string {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function writeStorage(key: string, val: string): void {
    try { localStorage.setItem(key, val); } catch { /* ignore */ }
}
function errorText(err: unknown): string {
    return err instanceof Error ? err.message || '操作失败' : String(err || '操作失败');
}
function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
    });
}

const DEFAULT_FORMS: FormContainerItem[] = [
    { id: 'form-tomato', name: '番茄', preset: 'tomato', imageUrl: createTomatoPresetUrl() },
    { id: 'form-circle', name: '圆形', preset: 'circle' },
    { id: 'form-pill', name: '胶囊', preset: 'pill' },
    { id: 'form-rect', name: '矩形', preset: 'rectangle' },
    { id: 'form-square', name: '方形', preset: 'square' },
    { id: 'form-tri', name: '三角', preset: 'triangle' },
];

export const FormFillWorkspace: React.FC<FormFillWorkspaceProps> = ({
    host,
    apiConfigs,
    runEditImage,
    history,
    setHistory,
    getCanvasNodes,
    onBack,
    onSendToCanvas,
}) => {
    const { isDark, vars } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [navSlotReady, setNavSlotReady] = useState(false);

    // 模型与 Flow 渠道（完整显示 Flow 模型 + 通用分辨率 + 思考档位 + 7x7 圆形状态点）
    const imageModels = useMemo(() => {
        const base = (apiConfigs || []).filter((c) => c.type === 'Image');
        return conversationMediaModels(base, 'image');
    }, [apiConfigs]);

    const [modelId, setModelId] = useState<string>(() => readStorage(FORM_FILL_MODEL_KEY));
    const activeModel = useMemo(
        () => imageModels.find((m) => m.id === modelId) || imageModels[0] || null,
        [imageModels, modelId],
    );
    const activeModelId = activeModel?.id || '';
    const isFlowActive = isFlowWebModel(activeModelId);

    const [flowResolution, setFlowResolution] = useState<FlowImageSize>(() => {
        const saved = readStorage(FORM_FILL_FLOW_RES_KEY);
        return (saved === '1K' || saved === '2K' || saved === '4K') ? saved : '1K';
    });
    const [flowThinking, setFlowThinking] = useState<FlowThinkingLevel>(() => {
        const saved = readStorage(FORM_FILL_FLOW_THINKING_KEY);
        return (saved === 'low' || saved === 'medium' || saved === 'high') ? saved : 'low';
    });
    const [imageResolution, setImageResolution] = useState<string>('1K');
    const [flowStatus, setFlowStatus] = useState<{ ready: boolean; label: string } | null>(null);

    const resolutionOptions = useMemo<NodeParamOption[]>(() => {
        const list = isFlowActive
            ? flowImageResolutions(activeModelId)
            : getChatAgentResolutionOptions(activeModelId);
        const raw = list.length > 0 ? list : ['1K', '2K'];
        return raw.map((r) => ({ value: r, label: r }));
    }, [activeModelId, isFlowActive]);

    const activeResolution = useMemo(() => {
        const cur = isFlowActive ? flowResolution : imageResolution;
        return resolutionOptions.some((o) => o.value === cur) ? cur : (resolutionOptions[0]?.value || '1K');
    }, [flowResolution, imageResolution, isFlowActive, resolutionOptions]);

    const showFlowThinking = useMemo(() => flowImageThinking(activeModelId), [activeModelId]);
    const [platformGroup, setPlatformGroup] = useState<string>(PLATFORM_GROUP_AUTO);
    const showGatewayPicker = useMemo(
        () => !isFlowActive && Boolean(activeModel) && shouldShowGatewayKeyPicker(activeModel || undefined, apiConfigManager.getGlobalBaseUrl()),
        [isFlowActive, activeModel],
    );
    const activePlatformGroup = platformGroup && platformGroup !== PLATFORM_GROUP_AUTO ? platformGroup : undefined;

    useEffect(() => {
        setNavSlotReady(Boolean(document.getElementById('studio-tools-nav-slot')));
    }, [host]);

    useEffect(() => {
        if (!isFlowActive) return;
        try { setFlowStatus(probeFlowChannelConnection()); } catch { setFlowStatus({ ready: false, label: '未检测' }); }
    }, [isFlowActive]);

    // 左侧面板状态：Form / Fill / Material
    const [leftOpen, setLeftOpen] = useState(true);
    const [forms, setForms] = useState<FormContainerItem[]>(DEFAULT_FORMS);
    const [activeFormId, setActiveFormId] = useState<string>('form-tomato');
    const activeForm = useMemo(() => forms.find((f) => f.id === activeFormId) || forms[0], [forms, activeFormId]);

    const [fillMode, setFillMode] = useState<FormFillMode>('text');
    const [fillImages, setFillImages] = useState<FormFillImageItem[]>([]);
    const [activeFillImgId, setActiveFillImgId] = useState<string>('');
    const activeFillImg = useMemo(() => fillImages.find((x) => x.id === activeFillImgId) || fillImages[0] || null, [fillImages, activeFillImgId]);

    const [materialId, setMaterialId] = useState<FormMaterialId>('custom');
    const [customMaterial, setCustomMaterial] = useState<string>('Tomato');

    // 右侧排版与画布参数
    const [lineMode, setLineMode] = useState<FormLineMode>('single');
    const [textInput, setTextInput] = useState<string>('TOMATO');
    const [fontFamily, setFontFamily] = useState<string>(FORM_FONT_OPTIONS[1].value);
    const [fontWeight, setFontWeight] = useState<string>('900');
    const [gapWidth, setGapWidth] = useState<number>(8);
    const [fgColor, setFgColor] = useState<string>('#F50A0A');

    const [shapeWidthPct, setShapeWidthPct] = useState<number>(100);
    const [shapeHeightPct, setShapeHeightPct] = useState<number>(100);
    const [maskScale, setMaskScale] = useState<FormMaskScale>('preserve');

    const [aspectRatio, setAspectRatio] = useState<FormAspectRatio>('1:1');
    const [bgColor, setBgColor] = useState<string>('#300100');
    const [transparentBg, setTransparentBg] = useState<boolean>(false);

    // 视图与对比
    const [viewMode, setViewMode] = useState<FormViewMode>('preview');
    const [compareSplit, setCompareSplit] = useState<number>(50);
    const [renderedUrl, setRenderedUrl] = useState<string>('');
    const [busyText, setBusyText] = useState<string>('');
    const [notice, setNotice] = useState<string>('');
    const noticeTimerRef = useRef<number | null>(null);
    const showNotice = useCallback((msg: string) => {
        setNotice(msg);
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = window.setTimeout(() => setNotice(''), 3600);
    }, []);

    // 画板尺寸自适应
    const stageRef = useRef<HTMLDivElement | null>(null);
    const dims = FORM_RATIO_DIMENSIONS[aspectRatio];
    const [artboardBox, setArtboardBox] = useState<{ w: number; h: number }>({ w: 500, h: 500 });

    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const update = () => {
            const aw = Math.max(200, el.clientWidth - 72);
            const ah = Math.max(200, el.clientHeight - 96);
            const ratio = dims.w / dims.h;
            let w = aw;
            let h = w / ratio;
            if (h > ah) {
                h = ah;
                w = h * ratio;
            }
            setArtboardBox({ w: Math.round(w), h: Math.round(h) });
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, [dims.w, dims.h]);

    // 实时本地预览渲染（文字膨胀 OR 图像裁剪预览）
    const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const latestMaskRef = useRef<HTMLCanvasElement | null>(null);
    const latestPreviewRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        let alive = true;
        (async () => {
            const maskCanvas = await renderContainerMaskCanvas({
                width: dims.w,
                height: dims.h,
                preset: activeForm.preset,
                customImageUrl: activeForm.imageUrl,
                shapeWidthPct,
                shapeHeightPct,
                maskScale,
            });
            if (!alive) return;
            latestMaskRef.current = maskCanvas;

            const target = previewCanvasRef.current;
            if (!target) return;
            const ctx = target.getContext('2d');
            if (!ctx) return;
            ctx.clearRect(0, 0, target.width, target.height);

            if (fillMode === 'text') {
                const { previewCanvas } = renderTextFillPreviewCanvas({
                    maskCanvas,
                    text: textInput,
                    lineMode,
                    fontFamily,
                    fontWeight,
                    gapWidth,
                    fgColor,
                });
                latestPreviewRef.current = previewCanvas;
                ctx.drawImage(previewCanvas, 0, 0);
            } else if (activeFillImg) {
                const imgCanvas = await renderImageFillPreviewCanvas(maskCanvas, activeFillImg.url);
                if (!alive) return;
                latestPreviewRef.current = imgCanvas;
                ctx.drawImage(imgCanvas, 0, 0);
            } else {
                // 未上传填充图时显示半透明容器轮廓引导
                ctx.save();
                ctx.globalAlpha = 0.25;
                ctx.drawImage(maskCanvas, 0, 0);
                ctx.restore();
                latestPreviewRef.current = maskCanvas;
            }
        })().catch(() => { /* ignore */ });
        return () => { alive = false; };
    }, [
        dims.w,
        dims.h,
        activeForm,
        shapeWidthPct,
        shapeHeightPct,
        maskScale,
        fillMode,
        textInput,
        lineMode,
        fontFamily,
        fontWeight,
        gapWidth,
        fgColor,
        activeFillImg,
    ]);

    // AI 塑形生成
    const handleGenerateAi = async () => {
        if (busyText) return;
        if (!activeModel) {
            showNotice('请先在顶部选择一个生图模型。');
            return;
        }
        const ctx: FormFillAiContext = {
            imageConfig: activeModel,
            resolution: activeResolution,
            platformGroup: activePlatformGroup,
            flowResolution: (isFlowActive ? activeResolution : flowResolution) as FlowImageSize,
            flowThinking,
            runEditImage,
            onStage: (s) => setBusyText(s),
        };
        try {
            if (fillMode === 'text') {
                const prev = latestPreviewRef.current;
                if (!prev) throw new Error('预览画布尚未就绪');
                setBusyText('正在生成 3D 枕形高度引导图（Pillow Map）…');
                const pillowGuideUrl = renderPillowTerritoryMapDataUrl(prev, fgColor);
                const rows = splitFormFillRows(textInput, lineMode);
                const url = await renderFormFillTextWithAi({
                    pillowGuideUrl,
                    rows,
                    fgColor,
                    materialId,
                    customMaterial,
                    moldLabel: activeForm.name,
                    gapWidth,
                    ratio: aspectRatio,
                    ctx,
                });
                setRenderedUrl(url);
                setViewMode('render');
                showNotice('3D 形态填充塑形完成！可切到「分屏对比」查看细节。');
            } else {
                if (!activeFillImg || !latestMaskRef.current) {
                    showNotice('请先在左侧上传或选择一张用于填充的源图片。');
                    return;
                }
                setBusyText('正在生成容器轮廓遮罩并调用 AI 有机塑形…');
                const maskUrl = buildFormSilhouetteMaskDataUrl(latestMaskRef.current);
                const url = await renderFormFillImageWithAi({
                    sourceSubjectUrl: activeFillImg.url,
                    containerMaskUrl: maskUrl,
                    ratio: aspectRatio,
                    ctx,
                });
                setRenderedUrl(url);
                setViewMode('render');
                showNotice('图像形态填充塑形完成！');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 导出 PNG / 发到画布
    const exportCurrentCanvasBlob = async (): Promise<Blob> => {
        const c = document.createElement('canvas');
        c.width = dims.w;
        c.height = dims.h;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('无法创建导出画布');
        if (!transparentBg) {
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, dims.w, dims.h);
        }
        const prevCanvas = latestPreviewRef.current;
        if (viewMode === 'preview' || !renderedUrl) {
            if (prevCanvas) ctx.drawImage(prevCanvas, 0, 0, dims.w, dims.h);
        } else if (viewMode === 'render') {
            const img = await loadHtmlImage(renderedUrl);
            ctx.drawImage(img, 0, 0, dims.w, dims.h);
        } else {
            // compare split
            const splitX = Math.round((compareSplit / 100) * dims.w);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, splitX, dims.h);
            ctx.clip();
            if (prevCanvas) ctx.drawImage(prevCanvas, 0, 0, dims.w, dims.h);
            ctx.restore();

            ctx.save();
            ctx.beginPath();
            ctx.rect(splitX, 0, dims.w - splitX, dims.h);
            ctx.clip();
            const img = await loadHtmlImage(renderedUrl);
            ctx.drawImage(img, 0, 0, dims.w, dims.h);
            ctx.restore();
        }
        return new Promise<Blob>((resolve, reject) => {
            c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png');
        });
    };

    const handleExport = async (sendToCanvas = false) => {
        if (busyText) return;
        setBusyText(sendToCanvas ? '正在发送到主画布…' : '正在导出高清 PNG…');
        try {
            const blob = await exportCurrentCanvasBlob();
            const label = fillMode === 'text' ? textInput.slice(0, 12) : activeForm.name;
            if (sendToCanvas) {
                const item = await saveFormFillPngAsHistory(blob, label);
                setHistory((prev) => [item, ...prev]);
                if (onSendToCanvas) await onSendToCanvas([item]);
                showNotice('已将形态填充成品发送到主画布。');
            } else {
                const res = await downloadBlobToUserFolder(blob, `形态填充-${label}-${Date.now()}.png`, 'image');
                showNotice(res.ok ? res.hint : res.error || 'PNG 已导出。');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 画布/历史选图弹窗
    const [galleryTarget, setGalleryTarget] = useState<'form' | 'fill' | null>(null);
    const galleryAssets = useMemo<MotionAsset[]>(() => {
        const fromCanvas = motionCanvasAssets(getCanvasNodes(), 'image');
        const fromHistory = history
            .filter((h) => h.type === 'image' && h.url)
            .slice(0, 24)
            .map((h) => motionHistoryAsset(h))
            .filter((x): x is MotionAsset => Boolean(x));
        const seen = new Set<string>();
        const out: MotionAsset[] = [];
        for (const a of [...fromCanvas, ...fromHistory]) {
            if (!a.thumbnail || seen.has(a.thumbnail)) continue;
            seen.add(a.thumbnail);
            out.push(a);
        }
        return out;
    }, [galleryTarget, getCanvasNodes, history]);

    const formUploadRef = useRef<HTMLInputElement | null>(null);
    const fillUploadRef = useRef<HTMLInputElement | null>(null);

    const navSlot = navSlotReady ? document.getElementById('studio-tools-nav-slot') : null;
    const topBarContent = (
        <div className={`ff-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="ff-nav-group">
                <button type="button" className="ff-btn" onClick={onBack}>
                    <ArrowLeft size={14} />
                    工具列表
                </button>
                <button type="button" className="ff-btn" onClick={() => setLeftOpen((v) => !v)} title="折叠/展开左侧面板">
                    <PanelLeft size={13} />
                </button>
            </div>

            <div className="ff-nav-group">
                <div className="ff-pill" title="3D 形态塑形使用的生图模型（支持 Flow 渠道与全生图模型）">
                    <span className="ff-pill-label">AI 模型</span>
                    <ChatModelDropdown
                        scopeId="studio-form-fill"
                        dropdownType="nav-model"
                        value={activeModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => {
                            setModelId(id);
                            writeStorage(FORM_FILL_MODEL_KEY, id);
                        }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="ff-model-dd"
                    />
                    <NodeParamDropdown
                        scopeId="studio-form-fill"
                        dropdownType="nav-res"
                        value={activeResolution}
                        options={resolutionOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="ff-dd"
                        onSelect={(v) => {
                            if (isFlowActive) {
                                setFlowResolution(v as FlowImageSize);
                                writeStorage(FORM_FILL_FLOW_RES_KEY, v);
                            } else {
                                setImageResolution(v);
                            }
                        }}
                    />
                    {isFlowActive ? (
                        <>
                            {showFlowThinking ? (
                                <NodeParamDropdown
                                    scopeId="studio-form-fill"
                                    dropdownType="nav-flow-thinking"
                                    value={flowThinking}
                                    options={[
                                        { value: 'low', label: '思考:低' },
                                        { value: 'medium', label: '思考:中' },
                                        { value: 'high', label: '思考:高' },
                                    ]}
                                    translateLabels={false}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    menuPlacement="below"
                                    menuZIndex={90}
                                    className="ff-dd"
                                    onSelect={(v) => {
                                        const lv = v as FlowThinkingLevel;
                                        setFlowThinking(lv);
                                        writeStorage(FORM_FILL_FLOW_THINKING_KEY, lv);
                                    }}
                                />
                            ) : null}
                            <span
                                className={`ff-flow-dot${flowStatus?.ready ? ' is-ok' : ' is-warn'}`}
                                title={flowStatus?.label || 'Flow 渠道状态'}
                            />
                        </>
                    ) : showGatewayPicker && activeModel ? (
                        <PlatformGroupPicker
                            platformGroup={platformGroup || PLATFORM_GROUP_AUTO}
                            modelId={activeModelId}
                            modelConfigId={activeModelId}
                            modelName={activeModel.modelName || activeModelId}
                            isDark={isDark}
                            compact
                            buttonVariant="bare"
                            menuPlacement="below"
                            showModelKeyOption
                            persistModelSettings={false}
                            onGroupChange={(g) => setPlatformGroup(g)}
                        />
                    ) : null}
                </div>
            </div>

            <div className="ff-nav-group">
                <button type="button" className="ff-btn" disabled={Boolean(busyText)} onClick={() => handleExport(false)}>
                    <Download size={13} />
                    导出 PNG
                </button>
                {onSendToCanvas ? (
                    <button type="button" className="ff-btn ff-btn-primary" disabled={Boolean(busyText)} onClick={() => handleExport(true)}>
                        <Send size={13} />
                        发到画布
                    </button>
                ) : null}
            </div>
        </div>
    );

    const isGeometricForm = activeForm.preset !== 'tomato' && activeForm.preset !== 'custom';

    if (!host) return null;

    return createPortal(
        <div className={`ff-root${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            {navSlot ? createPortal(topBarContent, navSlot) : null}

            <input
                ref={formUploadRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const url = await readFileAsDataUrl(f);
                    const next: FormContainerItem = {
                        id: `form-${crypto.randomUUID()}`,
                        name: f.name.replace(/\.[^.]+$/, '').slice(0, 8) || '自定义',
                        preset: 'custom',
                        imageUrl: url,
                    };
                    setForms((prev) => [next, ...prev]);
                    setActiveFormId(next.id);
                }}
            />
            <input
                ref={fillUploadRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const url = await readFileAsDataUrl(f);
                    const next: FormFillImageItem = {
                        id: `fill-${crypto.randomUUID()}`,
                        name: f.name.replace(/\.[^.]+$/, '').slice(0, 10) || '填充图',
                        url,
                    };
                    setFillImages((prev) => [next, ...prev]);
                    setActiveFillImgId(next.id);
                }}
            />

            <div className="ff-body">
                {/* 左侧栏：Form -> Fill -> Material */}
                {leftOpen ? (
                    <aside className="ff-pane">
                        <div className="ff-pane-scroll">
                            {/* ① 容器形态 */}
                            <div className="ff-box">
                                <div className="ff-box-title">
                                    <span>1. 容器形态 (Form)</span>
                                    <div style={{ display: 'flex', gap: 4 }}>
                                        <button type="button" className="ff-btn" style={{ height: 22, padding: '0 7px', fontSize: 11 }} onClick={() => formUploadRef.current?.click()}>
                                            <Upload size={11} />
                                            上传
                                        </button>
                                        <button type="button" className="ff-btn" style={{ height: 22, padding: '0 7px', fontSize: 11 }} onClick={() => setGalleryTarget('form')}>
                                            <Images size={11} />
                                        </button>
                                    </div>
                                </div>
                                <div className="ff-grid-3">
                                    {forms.map((f) => (
                                        <button
                                            key={f.id}
                                            type="button"
                                            className={`ff-shape-card${activeForm.id === f.id ? ' is-active' : ''}`}
                                            onClick={() => setActiveFormId(f.id)}
                                        >
                                            {f.imageUrl ? (
                                                <img src={f.imageUrl} alt={f.name} />
                                            ) : f.preset === 'circle' ? (
                                                <Circle size={22} />
                                            ) : f.preset === 'triangle' ? (
                                                <Triangle size={22} />
                                            ) : f.preset === 'pill' ? (
                                                <div style={{ width: 28, height: 14, borderRadius: 99, border: '2px solid currentColor' }} />
                                            ) : f.preset === 'rectangle' ? (
                                                <div style={{ width: 28, height: 18, borderRadius: 4, border: '2px solid currentColor' }} />
                                            ) : (
                                                <Square size={22} />
                                            )}
                                            <span>{f.name}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* ② 填充模式 */}
                            <div className="ff-box">
                                <div className="ff-box-title">
                                    <span>2. 填充内容 (Fill)</span>
                                </div>
                                <div className="ff-seg-2">
                                    <button type="button" className={`ff-seg-btn${fillMode === 'text' ? ' is-active' : ''}`} onClick={() => setFillMode('text')}>
                                        文字填充
                                    </button>
                                    <button type="button" className={`ff-seg-btn${fillMode === 'image' ? ' is-active' : ''}`} onClick={() => setFillMode('image')}>
                                        图像填充
                                    </button>
                                </div>

                                {fillMode === 'image' ? (
                                    <>
                                        <div className="ff-seg-2">
                                            <button type="button" className="ff-btn" style={{ height: 28 }} onClick={() => fillUploadRef.current?.click()}>
                                                <Upload size={12} />
                                                上传源图
                                            </button>
                                            <button type="button" className="ff-btn" style={{ height: 28 }} onClick={() => setGalleryTarget('fill')}>
                                                <Images size={12} />
                                                画布选图
                                            </button>
                                        </div>
                                        {fillImages.length > 0 ? (
                                            <div className="ff-grid-3">
                                                {fillImages.map((fi) => (
                                                    <button
                                                        key={fi.id}
                                                        type="button"
                                                        className={`ff-shape-card${activeFillImg?.id === fi.id ? ' is-active' : ''}`}
                                                        onClick={() => setActiveFillImgId(fi.id)}
                                                    >
                                                        <img src={fi.url} alt={fi.name} style={{ maxHeight: 54 }} />
                                                    </button>
                                                ))}
                                            </div>
                                        ) : (
                                            <div style={{ fontSize: 11, opacity: 0.6 }}>上传或从画布选择一张主体照片，AI 将把它有机塞进容器轮廓里。</div>
                                        )}
                                    </>
                                ) : null}
                            </div>

                            {/* ③ 物理材质（文字模式显示） */}
                            {fillMode === 'text' ? (
                                <div className="ff-box">
                                    <div className="ff-box-title">
                                        <span>3. 物理材质 (Material)</span>
                                    </div>
                                    <div className="ff-grid-3">
                                        {FORM_MATERIAL_OPTIONS.map((m) => (
                                            <button
                                                key={m.id}
                                                type="button"
                                                className={`ff-shape-card${materialId === m.id ? ' is-active' : ''}`}
                                                onClick={() => setMaterialId(m.id)}
                                            >
                                                <span className="ff-mat-orb" style={{ background: m.swatchCss }} />
                                                <span>{m.label}</span>
                                            </button>
                                        ))}
                                    </div>
                                    {materialId === 'custom' ? (
                                        <input
                                            type="text"
                                            className="ff-input"
                                            placeholder="输入自定义材质，如：Tomato、毛绒、冰块、烤面包…"
                                            value={customMaterial}
                                            onChange={(e) => setCustomMaterial(e.target.value)}
                                        />
                                    ) : null}
                                </div>
                            ) : null}
                        </div>

                        <div className="ff-pane-footer">
                            <button
                                type="button"
                                className="ff-btn ff-btn-primary"
                                style={{ width: '100%', height: 36 }}
                                disabled={Boolean(busyText)}
                                onClick={handleGenerateAi}
                            >
                                {busyText ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                AI 塑形生成
                            </button>
                        </div>
                    </aside>
                ) : null}

                {/* 中央舞台 */}
                <main className="ff-stage" ref={stageRef}>
                    <div className="ff-view-island">
                        <button type="button" className={`ff-island-btn${viewMode === 'preview' ? ' is-active' : ''}`} onClick={() => setViewMode('preview')}>
                            预览
                        </button>
                        <button type="button" className={`ff-island-btn${viewMode === 'render' ? ' is-active' : ''}`} disabled={!renderedUrl} onClick={() => setViewMode('render')}>
                            AI 成品
                        </button>
                        <button type="button" className={`ff-island-btn${viewMode === 'compare' ? ' is-active' : ''}`} disabled={!renderedUrl} onClick={() => setViewMode('compare')}>
                            分屏对比
                        </button>
                    </div>

                    <div
                        className={`ff-artboard${transparentBg ? ' is-checker' : ''}`}
                        style={{
                            width: artboardBox.w,
                            height: artboardBox.h,
                            backgroundColor: transparentBg ? undefined : bgColor,
                        }}
                    >
                        <canvas
                            ref={previewCanvasRef}
                            width={dims.w}
                            height={dims.h}
                            style={{
                                opacity: viewMode === 'render' && renderedUrl ? 0 : 1,
                                clipPath: viewMode === 'compare' ? `inset(0 ${100 - compareSplit}% 0 0)` : undefined,
                            }}
                        />
                        {renderedUrl && viewMode !== 'preview' ? (
                            <img
                                src={renderedUrl}
                                alt="AI 形态填充成品"
                                style={{
                                    clipPath: viewMode === 'compare' ? `inset(0 0 0 ${compareSplit}%)` : undefined,
                                }}
                            />
                        ) : null}
                        {renderedUrl && viewMode === 'compare' ? (
                            <div
                                className="ff-compare-bar"
                                style={{ left: `${compareSplit}%` }}
                                onPointerDown={(e) => {
                                    e.currentTarget.setPointerCapture(e.pointerId);
                                }}
                                onPointerMove={(e) => {
                                    if (e.buttons !== 1) return;
                                    const parent = e.currentTarget.parentElement;
                                    if (!parent) return;
                                    const rect = parent.getBoundingClientRect();
                                    const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
                                    setCompareSplit(pct);
                                }}
                            >
                                <div className="ff-compare-knob">↔</div>
                            </div>
                        ) : null}
                    </div>

                    {busyText || notice ? (
                        <div className="ff-toast">
                            {busyText ? <Loader2 size={13} className="animate-spin" /> : null}
                            <span>{busyText || notice}</span>
                            {!busyText && notice ? (
                                <button type="button" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex' }} onClick={() => setNotice('')}>
                                    <X size={12} />
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </main>

                {/* 右侧检视器 */}
                <aside className="ff-pane ff-pane-right">
                    <div className="ff-pane-scroll">
                        {fillMode === 'text' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                <div className="ff-box-title">文字排版 (Typography)</div>
                                <div className="ff-seg-2">
                                    <button type="button" className={`ff-seg-btn${lineMode === 'single' ? ' is-active' : ''}`} onClick={() => setLineMode('single')}>
                                        单行
                                    </button>
                                    <button type="button" className={`ff-seg-btn${lineMode === 'stacked' ? ' is-active' : ''}`} onClick={() => setLineMode('stacked')}>
                                        堆叠多行
                                    </button>
                                </div>
                                <input
                                    type="text"
                                    className="ff-input"
                                    placeholder="输入要填充的文字…"
                                    value={textInput}
                                    onChange={(e) => setTextInput(e.target.value)}
                                />
                                <div className="ff-dd-box">
                                    <NodeParamDropdown
                                        scopeId="studio-form-fill"
                                        dropdownType="font-family"
                                        value={fontFamily}
                                        options={FORM_FONT_OPTIONS}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        menuPlacement="below"
                                        menuZIndex={80}
                                        className="ff-dd"
                                        onSelect={setFontFamily}
                                    />
                                </div>
                                <div className="ff-dd-box">
                                    <NodeParamDropdown
                                        scopeId="studio-form-fill"
                                        dropdownType="font-weight"
                                        value={fontWeight}
                                        options={FORM_WEIGHT_OPTIONS}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        menuPlacement="below"
                                        menuZIndex={80}
                                        className="ff-dd"
                                        onSelect={setFontWeight}
                                    />
                                </div>
                                <div className="ff-slider-row">
                                    <div className="ff-slider-head">
                                        <span>字距缝隙</span>
                                        <span style={{ opacity: 0.65 }}>{gapWidth} px</span>
                                    </div>
                                    <input
                                        type="range"
                                        className="ff-slider"
                                        min={0}
                                        max={40}
                                        value={gapWidth}
                                        onChange={(e) => setGapWidth(Number(e.target.value))}
                                    />
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                                    <span style={{ opacity: 0.72 }}>文字基色</span>
                                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                                        <span style={{ fontSize: 11, opacity: 0.65 }}>{fgColor}</span>
                                        <input type="color" value={fgColor} onChange={(e) => setFgColor(e.target.value)} style={{ width: 24, height: 24, border: 'none', background: 'none', cursor: 'pointer' }} />
                                    </label>
                                </div>
                            </div>
                        ) : null}

                        {isGeometricForm ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                                <div className="ff-box-title">容器尺寸</div>
                                <div className="ff-slider-row">
                                    <div className="ff-slider-head"><span>宽度</span><span>{shapeWidthPct}%</span></div>
                                    <input type="range" className="ff-slider" min={20} max={180} value={shapeWidthPct} onChange={(e) => setShapeWidthPct(Number(e.target.value))} />
                                </div>
                                <div className="ff-slider-row">
                                    <div className="ff-slider-head"><span>高度</span><span>{shapeHeightPct}%</span></div>
                                    <input type="range" className="ff-slider" min={20} max={180} value={shapeHeightPct} onChange={(e) => setShapeHeightPct(Number(e.target.value))} />
                                </div>
                            </div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                <div className="ff-box-title">遮罩缩放</div>
                                <div className="ff-seg-2">
                                    <button type="button" className={`ff-seg-btn${maskScale === 'preserve' ? ' is-active' : ''}`} onClick={() => setMaskScale('preserve')}>
                                        保持原比例
                                    </button>
                                    <button type="button" className={`ff-seg-btn${maskScale === 'fill' ? ' is-active' : ''}`} onClick={() => setMaskScale('fill')}>
                                        铺满画布
                                    </button>
                                </div>
                            </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div className="ff-box-title">画布比例</div>
                            <div className="ff-seg-5">
                                {(['1:1', '3:4', '4:3', '16:9', '9:16'] as FormAspectRatio[]).map((r) => (
                                    <button key={r} type="button" className={`ff-seg-btn${aspectRatio === r ? ' is-active' : ''}`} style={{ fontSize: 10.5 }} onClick={() => setAspectRatio(r)}>
                                        {r}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div className="ff-box-title">背景设置</div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                                    <input type="color" value={bgColor} onChange={(e) => { setBgColor(e.target.value); setTransparentBg(false); }} style={{ width: 24, height: 24, border: 'none', background: 'none', cursor: 'pointer' }} />
                                    <span style={{ fontSize: 11, opacity: 0.7 }}>{bgColor}</span>
                                </label>
                                <button
                                    type="button"
                                    className={`ff-seg-btn${transparentBg ? ' is-active' : ''}`}
                                    style={{ padding: '0 10px', height: 26 }}
                                    onClick={() => setTransparentBg((v) => !v)}
                                >
                                    透明背景
                                </button>
                            </div>
                        </div>
                    </div>
                </aside>
            </div>

            {/* 画布/历史选图弹窗 */}
            {galleryTarget ? (
                <div className="ff-modal-backdrop" onClick={() => setGalleryTarget(null)}>
                    <div className="ff-modal" onClick={(e) => e.stopPropagation()}>
                        <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                                {galleryTarget === 'form' ? '从画布/历史选择容器形态图' : '从画布/历史选择填充源图'}
                            </span>
                            <button type="button" className="ff-btn" onClick={() => setGalleryTarget(null)}><X size={13} />关闭</button>
                        </div>
                        <div style={{ padding: 14, overflowY: 'auto' }}>
                            {galleryAssets.length === 0 ? (
                                <div style={{ padding: 32, textAlign: 'center', opacity: 0.6, fontSize: 12 }}>当前画布和历史记录暂无图片</div>
                            ) : (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
                                    {galleryAssets.map((a) => {
                                        const thumb = a.thumbnail || '';
                                        if (!thumb) return null;
                                        return (
                                            <div
                                                key={a.id}
                                                style={{ aspectRatio: '1/1', borderRadius: 10, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.12)', cursor: 'pointer' }}
                                                onClick={() => {
                                                    if (galleryTarget === 'form') {
                                                        const next: FormContainerItem = { id: `form-${crypto.randomUUID()}`, name: (a.name || '容器').slice(0, 8), preset: 'custom', imageUrl: thumb };
                                                        setForms((prev) => [next, ...prev]);
                                                        setActiveFormId(next.id);
                                                    } else {
                                                        const next: FormFillImageItem = { id: `fill-${crypto.randomUUID()}`, name: (a.name || '填充图').slice(0, 10), url: thumb };
                                                        setFillImages((prev) => [next, ...prev]);
                                                        setActiveFillImgId(next.id);
                                                    }
                                                    setGalleryTarget(null);
                                                }}
                                            >
                                                <img src={thumb} alt={a.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            ) : null}
        </div>,
        host,
    );
};

export default FormFillWorkspace;
