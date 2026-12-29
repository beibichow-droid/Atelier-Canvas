import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { Expand, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager, getResolutionsForModel } from '../../config';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { resolveGenQualityControls } from '../../components/nodes/genImageVideo/resolveGenQualityControls';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { getLastUsedModel, getModelSettings, saveLastUsedModel, saveModelSettings } from '../../utils/modelSettingsMemory';
import { PLATFORM_GROUP_MODEL_KEY, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { openSettingsPanel } from '../../utils/settingsStorageModalStore';
import { tUi } from '../../i18n/uiLanguage';
import { fillBarPosition } from './fill';
import type { PhotoCraftSelection } from './persistence';

const AssetPicker = lazy(() => import('../../app/studioShell/StudioMotionAssetPicker'));

export type PhotoCraftFillInput = { config: ApiConfig; references: string[]; prompt: string; resolution: string; platformGroup?: string; settings: Record<string, unknown> };
export function PhotoCraftFillBar({ selection, dragging, busy, ready, active, isDark, models: allModels, progress, notice, failed, onCommand, onGenerate, history, getCanvasNodes }: {
    history: HistoryItem[]; getCanvasNodes: () => CanvasNode[];
    selection: PhotoCraftSelection | null; dragging: boolean; busy: boolean; ready: boolean; active: boolean; isDark: boolean;
    models: ApiConfig[]; progress: number | null; notice: string; failed: boolean;
    onCommand: (id: string) => void; onGenerate: (input: PhotoCraftFillInput) => void;
}) {
    const models = useMemo(() => buildEditImageConfigList(allModels).filter(c => c.enabled !== false), [allModels]);
    const [modelId, setModelId] = useState(() => getLastUsedModel('edit-image') || getLastUsedModel('gen-image') || '');
    const config = models.find(c => c.id === modelId) || models[0];
    const [prompt, setPrompt] = useState('');
    const [references, setReferences] = useState<{ name: string; url: string }[]>([]);
    const [picker, setPicker] = useState(false), [reading, setReading] = useState(false), [referenceError, setReferenceError] = useState('');
    const [dropActive, setDropActive] = useState(false);
    const upload = useRef<HTMLInputElement>(null);
    const addFiles = async (files: File[]) => {
        const images = files.filter(file => file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name));
        if (!images.length) return;
        setReading(true); setReferenceError('');
        try {
            const added = await Promise.all(images.map(async file => {
                const bitmap = await createImageBitmap(file); bitmap.close();
                const url = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('参考图读取失败')); reader.readAsDataURL(file); });
                return { name: file.name || '粘贴图片', url };
            }));
            setReferences(current => [...current, ...added]);
        } catch { setReferenceError('参考图读取失败，请选择有效图片'); }
        finally { setReading(false); }
    };
    const [open, setOpen] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [resolution, setResolution] = useState('2K');
    const [group, setGroup] = useState<string | undefined>();
    const [qualityValues, setQualityValues] = useState<{ gptImageQuality?: string; grokImageQuality?: string }>({});
    const quality = resolveGenQualityControls('gen-image', config?.id || '', qualityValues);
    const field = useRef<HTMLTextAreaElement>(null), toolbar = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
    const [barSize, setBarSize] = useState({ width: 224, height: 36 });
    const [panelSize, setPanelSize] = useState({ width: 560, height: 86 });
    const resolutions = getResolutionsForModel(config?.id || '');
    useEffect(() => {
        const memory = config && getModelSettings(config.id);
        setQualityValues({ gptImageQuality: memory?.gptImageQuality, grokImageQuality: memory?.grokImageQuality });
        const available = getResolutionsForModel(config?.id || '');
        setResolution(memory?.resolution && (!available.length || available.includes(memory.resolution)) ? memory.resolution : available.includes('2K') ? '2K' : available[0] || '2K');
        setGroup(memory?.platformGroup || (shouldShowGatewayKeyPicker(config, apiConfigManager.getGlobalBaseUrl()) ? '' : PLATFORM_GROUP_MODEL_KEY));
    }, [config?.id]);
    useEffect(() => { if (!active || (!selection && !busy)) { setOpen(false); setPicker(false); setActiveDropdown(null); setDropActive(false); } }, [active, selection, busy]);
    useLayoutEffect(() => {
        if (!toolbar.current) return;
        const measure = () => { const r = toolbar.current?.getBoundingClientRect(); if (r) setBarSize({ width: r.width, height: r.height }); };
        const observer = new ResizeObserver(measure); observer.observe(toolbar.current); measure();
        return () => observer.disconnect();
    }, [selection != null, active, open]);
    useLayoutEffect(() => {
        if (!panel.current) return;
        const measure = () => { const r = panel.current?.getBoundingClientRect(); if (r) setPanelSize({ width: r.width, height: r.height }); };
        const observer = new ResizeObserver(measure); observer.observe(panel.current); measure();
        return () => observer.disconnect();
    }, [open, active, references.length, prompt, notice, failed, referenceError, busy]);
    // Auto-grow the single-line prompt field up to 96px without a manual resize grip.
    useLayoutEffect(() => {
        const el = field.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(96, Math.max(30, el.scrollHeight))}px`;
    }, [prompt, open]);
    const canGenerate = !!selection && !selection.editing && !dragging && !!config && ready && !busy && !reading;
    const submit = () => {
        if (!canGenerate || !config) return;
        const settings = { ...getModelSettings(config.id), resolution, platformGroup: group, ...(quality.options?.length && quality.selected ? { [quality.field]: quality.selected } : {}) };
        saveLastUsedModel('edit-image', config.id); saveModelSettings(config.id, settings);
        onGenerate({ config, references: references.map(r => r.url), prompt, resolution, platformGroup: group, settings });
    };
    const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
        if (busy || reading) return;
        const files = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'));
        if (files.length) {
            event.preventDefault();
            void addFiles(files);
        }
    };
    const onDragOver = (event: DragEvent<HTMLDivElement>) => {
        if (busy || reading || !Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        setDropActive(true);
    };
    const onDrop = (event: DragEvent<HTMLDivElement>) => {
        setDropActive(false);
        if (busy || reading) return;
        const files = Array.from(event.dataTransfer.files || []);
        if (files.length) {
            event.preventDefault();
            void addFiles(files);
        }
    };
    const showToolbar = active && ready && selection && !selection.editing && !dragging && !busy && !open;
    const statusText = !config
        ? tUi('请先配置可用的改图模型')
        : busy
            ? `${tUi('正在生成填充…')}${progress == null ? '' : ` ${progress}%`}`
            : selection?.editing
                ? tUi('完成选区调整后按 Enter，再生成填充')
                : notice;
    const showStatus = !config || busy || !!selection?.editing || !!notice || failed;
    return <>
        {active && selection && !open && <div ref={toolbar} className="pc-selection-bar" style={{ ...fillBarPosition(selection, barSize.width, barSize.height), visibility: showToolbar ? 'visible' : 'hidden', maxWidth: Math.max(120, selection.viewport.width - 16) }} role="toolbar" aria-label={tUi('选区操作')}>
            <button type="button" className="pc-selection-primary" onClick={() => { setOpen(true); requestAnimationFrame(() => field.current?.focus()); }}><Sparkles size={13} strokeWidth={1.85} />{tUi('生成式填充')}</button>
            <span className="pc-selection-sep" aria-hidden="true" />
            <button type="button" onClick={() => onCommand('select.transformSelection')}><Expand size={13} strokeWidth={1.75} />{tUi('调整选区')}</button>
            <span className="pc-selection-sep" aria-hidden="true" />
            <button type="button" className="pc-selection-close" title={tUi('取消选择')} aria-label={tUi('取消选择')} onClick={() => { setOpen(false); onCommand('select.deselect'); }}><X size={13} strokeWidth={1.75} /></button>
        </div>}
        {active && open && (selection || busy) && <div ref={panel} className={`pc-fill-bar${dropActive ? ' is-drop' : ''}`}
            style={selection ? { ...fillBarPosition(selection, panelSize.width, panelSize.height), bottom: 'auto', transform: 'none', maxWidth: Math.max(0, selection.viewport.width - 16) } : undefined}
            aria-label={tUi('生成式填充')}
            onDragOver={onDragOver} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false); }} onDrop={onDrop}
            onKeyDown={e => { if (e.key === 'Escape' && !busy && !activeDropdown) { e.preventDefault(); setOpen(false); } }}>
            <input ref={upload} type="file" hidden multiple accept="image/*" aria-label="上传填充参考图" onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; void addFiles(files); }} />
            {(references.length > 0 || reading) && <div className="pc-fill-references">
                {references.map((ref, index) => <div className="pc-fill-reference" key={index} title={ref.name}>
                    <img src={ref.url} alt={`参考图 ${index + 1}`} /><small>{index + 1}</small>
                    <button type="button" disabled={busy} aria-label={`移除参考图 ${index + 1}`} onClick={() => setReferences(current => current.filter((_, i) => i !== index))}><X size={10} /></button>
                </div>)}
                {reading && <Loader2 size={14} className="motion-spin" aria-label="正在读取参考图" />}
            </div>}
            <div className="pc-fill-input">
                <button type="button" className="pc-icon pc-fill-attach" aria-label="添加参考图" title={tUi('添加参考图（支持粘贴或拖入）')} disabled={busy || reading} onClick={() => setPicker(true)}><ImagePlus size={15} strokeWidth={1.75} /></button>
                <textarea ref={field} aria-label={tUi('填充描述')} value={prompt} disabled={busy} rows={1}
                    placeholder={tUi('描述要修改的内容，留空补全背景')}
                    onPaste={onPaste}
                    onChange={e => setPrompt(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); } }} />
                {prompt.length > 0 && !busy && <button type="button" className="pc-icon pc-fill-clear" aria-label={tUi('清空描述')} title={tUi('清空描述')} onClick={() => { setPrompt(''); field.current?.focus(); }}><X size={13} strokeWidth={1.75} /></button>}
                <button type="button" className="pc-primary pc-fill-submit" title={prompt.trim() ? undefined : tUi('留空时自动补全背景')} disabled={!canGenerate} onClick={submit}>{busy ? <><Loader2 size={13} className="motion-spin" />{tUi('生成中')}</> : tUi('生成')}</button>
            </div>
            <div className="pc-fill-footer">
                <div className="pc-fill-model" data-model-select-area><ChatModelDropdown scopeId="photocraft-fill" dropdownType="photocraft-fill-model" value={config?.id || ''}
                    models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={setModelId} disabled={busy}
                    showChannelBar channelKind="gen" logoKind="image" buttonVariant="bare" menuPlacement="above" menuAlign="start" menuClassName="pc-fill-menu" menuMaxHeight={340} menuZIndex={10320} />
                {config && <PlatformGroupPicker platformGroup={group || ''} modelId={config.id} modelConfigId={config.id} modelName={config.modelName || config.id} uiResolution={resolution}
                    isDark={isDark} compact plainTextButtonLabel disabled={busy} buttonVariant="bare" menuPlacement="above" menuClassName="pc-fill-menu" showModelKeyOption onGroupChange={setGroup} />}
                {resolutions.length > 0 && <NodeParamDropdown scopeId="photocraft-fill" dropdownType="photocraft-fill-resolution" ariaLabel={tUi('填充分辨率')}
                    value={resolution} options={resolutions.map(value => ({ value, label: value }))} onSelect={setResolution} isDark={isDark} disabled={busy}
                    activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} buttonVariant="bare" menuPlacement="above" menuAlign="end"
                    menuClassName="pc-fill-menu" menuZIndex={10320} trackAnchorAnimation={false} />}
                {!!quality.options?.length && <NodeParamDropdown scopeId="photocraft-fill" dropdownType="photocraft-fill-quality" ariaLabel={tUi('填充质量')}
                    value={quality.selected || ''} options={quality.options} onSelect={value => { const patch = { [quality.field]: value }; setQualityValues(patch); if (config) saveModelSettings(config.id, patch); }}
                    isDark={isDark} disabled={busy} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} buttonVariant="bare" menuPlacement="above" menuAlign="end"
                    menuClassName="pc-fill-menu" menuZIndex={10320} trackAnchorAnimation={false} />}</div>
                <div className="pc-fill-footer-actions">
                    <button type="button" className="pc-fill-tool-btn" disabled={busy || !selection} aria-label={tUi('调整选区')} title={tUi('调整选区')} onClick={() => onCommand('select.transformSelection')}><Expand size={12} strokeWidth={1.75} /></button>
                    <button type="button" className="pc-fill-tool-btn" aria-label={tUi('关闭填充栏')} title={tUi('收起')} disabled={busy} onClick={() => setOpen(false)}><X size={13} strokeWidth={1.75} /></button>
                </div>
            </div>
            {referenceError && <div role="alert" className="pc-fill-note is-error">{referenceError}</div>}
            {showStatus && <div className={`pc-fill-note${failed ? ' is-error' : ''}`} role={failed ? 'alert' : 'status'}>
                <span>{statusText}</span>
                {!config && <button type="button" className="pc-fill-link" onClick={() => openSettingsPanel('ApiAccess')}>{tUi('打开设置')}</button>}
                {failed && config && !busy && <button type="button" className="pc-fill-link" onClick={() => openSettingsPanel('ApiAccess')}>{tUi('模型设置')}</button>}
            </div>}
        </div>}
        {active && picker && <Suspense fallback={null}><AssetPicker title="添加填充参考图" kind="image" history={history} getCanvasNodes={getCanvasNodes} onClose={() => setPicker(false)}
            onUpload={() => { setPicker(false); upload.current?.click(); }} onPick={file => { setPicker(false); void addFiles([file]); }}
            onPickAsset={asset => { setPicker(false); setReading(true); void readMotionAssetFile(asset).then(file => addFiles([file])).catch(() => { setReading(false); setReferenceError('素材原图无法读取，请重新选择'); }); }} /></Suspense>}
    </>;
}
