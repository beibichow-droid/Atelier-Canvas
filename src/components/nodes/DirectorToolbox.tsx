import { RoundedSelect } from '../UI/RoundedSelect';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clapperboard, Palette, Plus, RotateCcw, Sparkles, Video, X } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { buildDirectorCameraPrompt, buildDirectorLookPrompt, DIRECTOR_CAMERA_OPTIONS, DIRECTOR_MAX_MOTIONS, DIRECTOR_MOTIONS, DIRECTOR_PALETTES, DIRECTOR_STYLES, createPaletteHarmony, directorTargetFor, isDirectorHex, readDirectorCamera, readDirectorLook, type DirectorCameraAxis, type DirectorLookConfig, type DirectorPalette, type DirectorTarget, type PaletteHarmony } from '../../config/directorToolbox';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { DirectorScene, frame } from './DirectorScene';
import { CameraSceneArt, PaletteSceneArt, StyleSceneArt } from './DirectorSceneArt';
import './directorToolbox.css';

type CameraDraft = Record<DirectorCameraAxis, string | null>;
const EMPTY_CAMERA: CameraDraft = { cameraId: null, lensId: null, focalLengthId: null, apertureId: null };
type Panel = 'camera' | 'palette' | 'style' | 'motion';
const SECTIONS = [
    { id: 'camera' as const, title: '相机', subtitle: '机身、镜头与景深', Icon: Camera },
    { id: 'palette' as const, title: '配色', subtitle: '为画面定下色彩', Icon: Palette },
    { id: 'style' as const, title: '风格', subtitle: '选择画面的表达方式', Icon: Sparkles },
    { id: 'motion' as const, title: '运镜', subtitle: '设置镜头运动', Icon: Video },
];

/** 主体在画面里跑动的运镜；其余运镜主体站定，只有镜头在动。 */
const MOTION_RUN = new Set(['lead_follow', 'side_tracking', 'fpv_drone', 'oner', 'pov']);
/** 每张卡片的静态取景，让 20 张卡不悬停时也各不相同。 */
const MOTION_FRAMES: Record<string, string> = {
    lead_follow: frame(1.12, 70, 80),
    side_tracking: frame(1.06, 70, 80),
    pedestal_up: frame(1.12, 70, 80, 0, -8),
    pedestal_down: frame(1.12, 70, 80, 0, 8),
    rapid_dolly_in: frame(0.6),
    rapid_dolly_out: frame(2.1),
    fpv_drone: frame(1.3, 70, 92, 0, 4),
    low_angle_orbit: frame(1.4, 70, 80, 0, 6),
    pov: frame(0.9, 70, 80),
    bullet_time: frame(1.12),
};

/** 运镜卡片：悬停/选中时按运镜移动“镜头”，前景、主体、背景各自按景深视差移动。 */
function MotionArt({ id }: { id: string }) {
    return <DirectorScene className="director-motion-art" data-motion={id} data-run={MOTION_RUN.has(id) || undefined} transform={MOTION_FRAMES[id]} over={<>
        {(id === 'rapid_dolly_in' || id === 'rapid_dolly_out') && <path className="dmm-fx is-speed" d="M0 8l30 22M140 8l-30 22M0 104l30-22M140 104l-30-22M0 56h22M140 56h-22M70 0v12M70 112v-12" />}
        {id === 'whip_pan' && <path className="dmm-fx is-streak" d="M8 30h60M40 48h80M4 64h70M60 82h76M20 96h44" />}
        {id === 'pov' && <g className="dmm-fx is-pov">
            <path d="M8 20V8h12M132 20V8h-12M8 92v12h12M132 92v12h-12" />
            <circle className="dmm-rec" cx="22" cy="20" r="2.4" />
        </g>}
    </>} />;
}

function Swatches({ colors }: { colors: string[] }) {
    return <span className="director-swatches" aria-label={colors.join(', ')}>{colors.map((color, index) => <i key={index} style={{ background: color }} title={color} />)}</span>;
}

/** 滚轮卡片里的小图：每个选项单独套用在机器人场景上，一眼看出这一项的效果。 */
function CameraGlyph({ field, id }: { field: DirectorCameraAxis; id: string }) {
    return <span className="director-axis-art"><CameraSceneArt config={id ? { [field]: id } : {}} /></span>;
}

function CameraAxis({ title, field, value, onChange, isDark }: {
    title: string; field: DirectorCameraAxis; value: string | null; onChange: (value: string | null) => void; isDark: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const items = [{ id: '', name: '自动' }, ...DIRECTOR_CAMERA_OPTIONS[field]];
    const index = Math.max(0, items.findIndex(item => item.id === value));
    const cycle = (direction: number) => onChange(items[(index + direction + items.length) % items.length].id || null);
    const cycleRef = useRef(cycle);
    cycleRef.current = cycle;
    useEffect(() => {
        const el = ref.current;
        let last = 0;
        const wheel = (event: WheelEvent) => {
            event.preventDefault(); event.stopPropagation();
            if (Math.abs(event.deltaY) < 4 || Date.now() - last < 150) return;
            last = Date.now(); cycleRef.current(event.deltaY > 0 ? 1 : -1);
        };
        el?.addEventListener('wheel', wheel, { passive: false });
        return () => el?.removeEventListener('wheel', wheel);
    }, []);
    const item = items[index];
    return <div ref={ref} className="director-camera-axis" role="group" aria-label={tUi(title)}>
        <label className="director-axis-title">{tUi(title)}<ChevronDown size={10} /><RoundedSelect isDark={isDark} aria-label={tUi(`选择${title}`)} value={item.id} onValueChange={selectedValue => onChange(selectedValue || null)}>{items.map(option => <option key={option.id} value={option.id}>{tUi(option.name)}</option>)}</RoundedSelect></label>
        <div className="director-axis-wheel" tabIndex={0} aria-label={tUi(`${title}滚轮，使用上下方向键切换`)} onKeyDown={e => { if (['ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); cycle(e.key === 'ArrowUp' ? -1 : 1); } }}>
            {items.map((entry, n) => {
                let offset = (n - index + items.length) % items.length;
                if (offset > items.length / 2) offset -= items.length;
                return Math.abs(offset) <= 2 && <button key={entry.id} tabIndex={offset === 0 ? 0 : -1} aria-hidden={offset !== 0} className="director-axis-card" data-current={offset === 0} style={{ transform: `translateY(${offset * 94}px)` }} onClick={() => offset ? onChange(entry.id || null) : cycle(1)} aria-label={tUi(`${title}：${entry.name}，点击切换下一项`)}>
                    <CameraGlyph field={field} id={entry.id} /><strong>{tUi(entry.name)}</strong>
                </button>;
            })}
        </div>
        <button className="director-icon-button director-axis-prev" aria-label={tUi(`上一${title}`)} onClick={() => cycle(-1)}><ChevronUp size={15} /></button>
        <button className="director-icon-button director-axis-next" aria-label={tUi(`下一${title}`)} onClick={() => cycle(1)}><ChevronDown size={15} /></button>
    </div>;
}

function ColorWheel({ color, onChange }: { color: string; onChange: (color: string) => void }) {
    const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255);
    const max = Math.max(...rgb), min = Math.min(...rgb), delta = max - min;
    const hue = !delta ? 0 : (60 * (max === rgb[0] ? (rgb[1] - rgb[2]) / delta : max === rgb[1] ? (rgb[2] - rgb[0]) / delta + 2 : (rgb[0] - rgb[1]) / delta + 4) + 360) % 360;
    const sat = max ? delta / max : 0;
    const pick = (e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width * 2 - 1, y = (e.clientY - rect.top) / rect.height * 2 - 1;
        const h = (Math.atan2(y, x) / Math.PI * 180 + 450) % 360 / 60, s = Math.min(1, Math.hypot(x, y));
        const c = s, v = c * (1 - Math.abs(h % 2 - 1)), m = 1 - c;
        const channels = h < 1 ? [c, v, 0] : h < 2 ? [v, c, 0] : h < 3 ? [0, c, v] : h < 4 ? [0, v, c] : h < 5 ? [v, 0, c] : [c, 0, v];
        onChange('#' + channels.map(value => Math.round((value + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase());
    };
    return <div className="director-color-wheel" aria-label={tUi('主色色轮')} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e); }} onPointerUp={e => e.currentTarget.releasePointerCapture(e.pointerId)}><i style={{ left: `${50 + Math.sin(hue / 180 * Math.PI) * sat * 50}%`, top: `${50 - Math.cos(hue / 180 * Math.PI) * sat * 50}%`, background: color }} /></div>;
}

function PaletteEditor({ initial, onSave, onCancel, isDark }: { initial?: DirectorPalette; onSave: (palette: DirectorPalette) => void; onCancel: () => void; isDark: boolean }) {
    const [name, setName] = useState(initial?.name || '我的配色');
    const [colors, setColors] = useState(initial?.colors || [...DIRECTOR_PALETTES[0].colors]);
    const [mode, setMode] = useState<PaletteHarmony>('free');
    const valid = name.trim().length > 0 && colors.every(isDirectorHex);
    const setColor = (index: number, color: string) => {
        if (index === 0 && mode !== 'free' && isDirectorHex(color)) setColors(createPaletteHarmony(color, mode));
        else setColors(previous => previous.map((value, i) => i === index ? color : value));
    };
    return <div className="director-palette-editor">
        <div className="director-editor-preview"><ColorWheel color={isDirectorHex(colors[0]) ? colors[0] : '#EEEEEE'} onChange={color => setColor(0, color)} /><Swatches colors={colors.map(c => isDirectorHex(c) ? c : '#EEEEEE')} /><span>{tUi('拖动色轮选取主色')}</span></div>
        <div className="director-editor-fields">
            <label>{tUi('配色名称')}<input autoFocus maxLength={32} value={name} onChange={e => setName(e.target.value)} /></label>
            <label>{tUi('配色方式')}<RoundedSelect isDark={isDark} aria-label={tUi('配色方式')} value={mode} onValueChange={selectedValue => {
                const next = selectedValue as PaletteHarmony; setMode(next);
                if (next !== 'free' && isDirectorHex(colors[0])) setColors(createPaletteHarmony(colors[0], next));
            }}><option value="free">{tUi('自由配色')}</option><option value="analogous">{tUi('相似色')}</option><option value="complementary">{tUi('互补色')}</option><option value="triad">{tUi('三角色')}</option></RoundedSelect></label>
            <div className="director-color-fields">{colors.map((color, i) => <div key={i}>
                <input type="color" aria-label={tUi(`颜色 ${i + 1}`)} value={isDirectorHex(color) ? color : '#EEEEEE'} onChange={e => setColor(i, e.target.value.toUpperCase())} />
                <input aria-label={tUi(`色值 ${i + 1}`)} aria-invalid={!isDirectorHex(color)} maxLength={7} value={color} onChange={e => setColor(i, e.target.value)} />
                <button className="director-icon-button" aria-label={tUi(`删除颜色 ${i + 1}`)} disabled={colors.length <= 2} onClick={() => { setMode('free'); setColors(colors.filter((_, n) => n !== i)); }}><X size={13} /></button>
            </div>)}</div>
            {!valid && <small role="status">{tUi('填写名称和有效的六位十六进制色值')}</small>}
            <button className="director-text-button" disabled={colors.length >= 8} onClick={() => { setMode('free'); setColors([...colors, '#D8C7AF']); }}><Plus size={14} />{tUi('添加颜色')}</button>
            <div className="director-editor-actions"><button className="director-text-button" onClick={onCancel}>{tUi('返回')}</button><button className="director-primary" disabled={!valid} onClick={() => onSave({ id: initial?.id || `custom-${crypto.randomUUID()}`, name: name.trim(), colors: colors.map(c => c.toUpperCase()) })}>{tUi('保存配色')}</button></div>
        </div>
    </div>;
}

function DirectorDialog({ initialPanel, sections, target, camera, look, isDark, onCancel, onConfirm }: {
    initialPanel: Panel; sections: typeof SECTIONS; target: DirectorTarget; camera: CameraDraft; look: DirectorLookConfig; isDark: boolean;
    onCancel: () => void; onConfirm: (camera: CameraDraft, look: DirectorLookConfig) => void;
}) {
    const [panel, setPanel] = useState(initialPanel);
    const [draftCamera, setCamera] = useState<CameraDraft>({ ...camera });
    const [draftLook, setLook] = useState(() => ({ ...look, motionIds: [...look.motionIds], styleId: initialPanel === 'style' ? look.styleId || DIRECTOR_STYLES[0].id : look.styleId }));
    const [editor, setEditor] = useState<DirectorPalette | 'new' | null>(null);
    const dialogRef = useRef<HTMLDivElement>(null);
    const styleRef = useRef<HTMLDivElement>(null);
    const palettes = [...DIRECTOR_PALETTES, ...draftLook.customPalettes];
    const selectedPalette = palettes.find(p => p.id === draftLook.paletteId);
    const styleIndex = Math.max(0, DIRECTOR_STYLES.findIndex(s => s.id === draftLook.styleId));
    const style = DIRECTOR_STYLES[styleIndex];
    const changeStyle = (direction: number) => setLook(previous => {
        const index = Math.max(0, DIRECTOR_STYLES.findIndex(item => item.id === previous.styleId));
        return { ...previous, styleId: DIRECTOR_STYLES[(index + direction + DIRECTOR_STYLES.length) % DIRECTOR_STYLES.length].id };
    });
    // 运镜可多选（与即梦一致，最多 5 个），按点选顺序写入提示词；再点一次取消
    const toggleMotion = (id: string) => setLook(previous => {
        const has = previous.motionIds.includes(id);
        if (!has && previous.motionIds.length >= DIRECTOR_MAX_MOTIONS) return previous;
        return { ...previous, motionIds: has ? previous.motionIds.filter(m => m !== id) : [...previous.motionIds, id] };
    });
    useEffect(() => {
        const element = styleRef.current;
        if (panel !== 'style' || !element) return;
        let accumulated = 0, lastStep = 0, lastEvent = 0;
        const wheel = (event: WheelEvent) => {
            if (event.ctrlKey || !event.deltaY) return;
            event.preventDefault(); event.stopPropagation();
            const now = performance.now();
            if (now - lastStep < 320) return;
            if (now - lastEvent > 160 || Math.sign(accumulated) !== Math.sign(event.deltaY)) accumulated = 0;
            lastEvent = now;
            accumulated += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 300 : 1);
            if (Math.abs(accumulated) < 40) return;
            changeStyle(accumulated > 0 ? 1 : -1); accumulated = 0; lastStep = now;
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, [panel]);
    const dirty = JSON.stringify(draftCamera) !== JSON.stringify(camera) || JSON.stringify(draftLook) !== JSON.stringify(look);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        dialogRef.current?.focus();
        return () => { if (previous?.isConnected) previous.focus(); };
    }, []);
    const sectionOn = (id: Panel) => id === 'camera' ? Object.values(draftCamera).some(Boolean) : id === 'palette' ? !!draftLook.paletteId : id === 'style' ? !!draftLook.styleId : draftLook.motionIds.length > 0;
    const reset = () => {
        if (panel === 'camera') setCamera({ ...EMPTY_CAMERA });
        else if (panel === 'palette') setLook({ ...draftLook, paletteId: null });
        else if (panel === 'style') setLook({ ...draftLook, styleId: null });
        else setLook({ ...draftLook, motionIds: [] });
    };
    const motionFull = draftLook.motionIds.length >= DIRECTOR_MAX_MOTIONS;
    // 当前面板的选择在生成时会原样追加的提示词（和 useGeneration 用的是同一个函数）
    const panelPrompt = panel === 'camera' ? buildDirectorCameraPrompt(draftCamera, target)
        : panel === 'palette' ? buildDirectorLookPrompt({ paletteId: draftLook.paletteId, customPalettes: draftLook.customPalettes }, target)
        : panel === 'style' ? buildDirectorLookPrompt({ styleId: draftLook.styleId }, target)
        : buildDirectorLookPrompt({ motionIds: draftLook.motionIds }, target);
    return createPortal(<div className="director-overlay canvas-fullscreen-tool-modal" data-director-toolbox data-gen-node-portal-dropdown="director" data-keep-params-fold data-scrollable="true" data-theme={isDark ? 'dark' : 'light'}
        onPointerDown={e => { e.stopPropagation(); if (e.target === e.currentTarget) onCancel(); }}
        onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
        <div ref={dialogRef} className="director-dialog" data-panel={panel} role="dialog" aria-modal="true" aria-label={tUi('镜头工坊')} tabIndex={-1} onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); editor ? setEditor(null) : onCancel(); }
            if (e.key !== 'Tab') return;
            const controls = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), input, select, [tabindex="0"]') || [])];
            if (e.shiftKey && (document.activeElement === controls[0] || document.activeElement === dialogRef.current)) { e.preventDefault(); controls.at(-1)?.focus(); }
            else if (!e.shiftKey && document.activeElement === controls.at(-1)) { e.preventDefault(); controls[0]?.focus(); }
        }}>
            <header className="director-header"><nav className="director-tabs" aria-label={tUi('镜头工坊分类')}>{sections.map(({ id, title }) => <button key={id} aria-pressed={panel === id} onClick={() => { setPanel(id); setEditor(null); if (id === 'style' && panel !== 'style' && !draftLook.styleId) setLook({ ...draftLook, styleId: DIRECTOR_STYLES[0].id }); }}>{tUi(title)}{sectionOn(id) && <i />}</button>)}</nav><div className="director-header-actions">{!editor && <button className="director-text-button" onClick={reset}><RotateCcw size={12} />{tUi(panel === 'camera' ? '全部重置' : '恢复自动')}</button>}<button className="director-icon-button" aria-label={tUi('关闭镜头工坊')} onClick={onCancel}><X size={18} /></button></div></header>
            <div className="director-body">
                {panel === 'camera' && <>
                    <figure className="director-camera-preview"><CameraSceneArt config={draftCamera} wide /><figcaption>{tUi('光学效果示意')}</figcaption></figure>
                    <div className="director-camera-grid">{([['相机', 'cameraId'], ['镜头', 'lensId'], ['焦距', 'focalLengthId'], ['光圈', 'apertureId']] as const).map(([title, field]) =>
                        <CameraAxis key={field} isDark={isDark} title={title} field={field} value={draftCamera[field]} onChange={value => setCamera({ ...draftCamera, [field]: value })} />)}</div>
                    <p className="director-hint">{tUi('滚动切换 · 点击分类名称可展开全部选项')}</p>
                </>}
                {panel === 'palette' && (editor ? <PaletteEditor isDark={isDark} initial={editor === 'new' ? undefined : editor} onCancel={() => setEditor(null)} onSave={palette => {
                    const customPalettes = draftLook.customPalettes.some(p => p.id === palette.id) ? draftLook.customPalettes.map(p => p.id === palette.id ? palette : p) : [...draftLook.customPalettes, palette];
                    setLook({ ...draftLook, paletteId: palette.id, customPalettes }); setEditor(null);
                }} /> : <>
                    <div className="director-palette-grid"><button className="director-create-palette" onClick={() => setEditor('new')}><span><Palette size={21} strokeWidth={1.3} /></span><strong>{tUi('创建配色')}</strong></button>{palettes.map(palette => <button key={palette.id} className="director-palette-card" aria-label={tUi(palette.name)} aria-pressed={draftLook.paletteId === palette.id} onClick={() => setLook({ ...draftLook, paletteId: palette.id })}>
                        <span className="director-palette-picture"><PaletteSceneArt colors={palette.colors} /><Swatches colors={palette.colors} /></span><strong>{tUi(palette.name)}</strong>
                    </button>)}</div>
                    {selectedPalette?.id.startsWith('custom-') && <div className="director-custom-actions"><span>{selectedPalette.name}</span><button className="director-text-button" onClick={() => setEditor(selectedPalette)}>{tUi('编辑配色')}</button><button className="director-text-button" onClick={() => setLook({ ...draftLook, paletteId: null, customPalettes: draftLook.customPalettes.filter(p => p.id !== selectedPalette.id) })}>{tUi('删除配色')}</button></div>}
                </>)}
                {panel === 'style' && <div ref={styleRef} className="director-style-picker" onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); changeStyle(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1); } }}>
                    <div className="director-style-stage">{DIRECTOR_STYLES.map((item, index) => {
                        let offset = (index - styleIndex + DIRECTOR_STYLES.length) % DIRECTOR_STYLES.length;
                        if (offset > DIRECTOR_STYLES.length / 2) offset -= DIRECTOR_STYLES.length;
                        // 只渲染当前和左右各两张，其余风格卡不挂 SVG
                        return Math.abs(offset) <= 2 && <button key={item.id} className="director-style-slide" data-offset={offset} tabIndex={Math.abs(offset) <= 1 ? 0 : -1} aria-hidden={Math.abs(offset) > 1} aria-label={tUi(offset === -1 ? '上一风格' : offset === 1 ? '下一风格' : `选择${item.name}`)} aria-pressed={draftLook.styleId === item.id} onClick={() => setLook({ ...draftLook, styleId: item.id })}><StyleSceneArt id={item.id} wide /></button>;
                    })}</div>
                    <strong>{tUi(style.name)}</strong>
                    <div className="director-style-tags">{style.tags.map(tag => <span key={tag}>{tUi(tag)}</span>)}</div>
                    <div className="director-style-pagination" title={tUi('也可上下滚动鼠标滚轮切换')}><button className="director-icon-button" aria-label={tUi('上一种风格')} onClick={() => changeStyle(-1)}><ChevronLeft size={17} /></button>{DIRECTOR_STYLES.map((item, index) => <button key={item.id} className="director-page-dot" aria-label={tUi(item.name)} aria-pressed={draftLook.styleId === item.id} data-current={index === styleIndex} onClick={() => setLook({ ...draftLook, styleId: item.id })}><i /></button>)}<button className="director-icon-button" aria-label={tUi('下一种风格')} onClick={() => changeStyle(1)}><ChevronRight size={17} /></button></div>
                    {!draftLook.styleId && <button className="director-text-button" onClick={() => setLook({ ...draftLook, styleId: style.id })}>{tUi('使用此风格')}</button>}
                </div>}
                {panel === 'motion' && <>
                    <div className="director-motion-grid">{DIRECTOR_MOTIONS.map(motion => {
                        const order = draftLook.motionIds.indexOf(motion.id);
                        return <button key={motion.id} type="button" className="director-motion-card" aria-label={tUi(motion.name)} aria-pressed={order >= 0} aria-disabled={order < 0 && motionFull} onClick={() => toggleMotion(motion.id)}>
                            <span className="director-motion-picture"><MotionArt id={motion.id} />{order >= 0 && <b className="director-motion-order">{order + 1}</b>}</span><strong>{tUi(motion.name)}</strong>
                        </button>;
                    })}</div>
                    <p className="director-hint">{tUi(motionFull ? '最多选择 5 个运镜，再点已选的运镜可取消' : '可多选，最多 5 个，按选择顺序写入提示词，不会改动输入框原文')}</p>
                </>}
            </div>
            <footer className="director-footer">{!editor && <div className={`director-prompt${panelPrompt ? '' : ' is-empty'}`} aria-live="polite" title={panelPrompt}>
                <span>{tUi('生成时追加的提示词')}</span><p>{panelPrompt || tUi('自动：不追加提示词')}</p>
            </div>}<button className="director-text-button" onClick={onCancel}>{tUi('取消')}</button><button className="director-primary" disabled={!dirty || !!editor} onClick={() => onConfirm(draftCamera, draftLook)}>{tUi('确认')}</button></footer>
        </div>
    </div>, document.body);
}

/** 即梦规则：图片生成可用相机/配色/风格，视频生成可用配色/风格/运镜。 */
const sectionsFor = (target: DirectorTarget) => SECTIONS.filter(section => target === 'image' ? section.id !== 'motion' : section.id !== 'camera');

export function DirectorToolbox({ node, isDark, updateNode, onOpenChange }: {
    node: CanvasNode; isDark: boolean; updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void; onOpenChange?: (nodeId: string, open: boolean) => void;
}) {
    useUiLanguage();
    const [open, setOpen] = useState<'menu' | Panel | null>(null);
    const anchor = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const target = directorTargetFor(node.type);
    const sections = sectionsFor(target);
    const look = readDirectorLook(node.settings?.directorLook);
    const camera = readDirectorCamera(node.settings?.cinemaConfig);
    const on = { camera: Object.values(camera).some(Boolean), palette: !!look.paletteId, style: !!look.styleId, motion: look.motionIds.length > 0 };
    const active = sections.some(section => on[section.id]);
    const callback = useRef(onOpenChange); callback.current = onOpenChange;
    useEffect(() => {
        callback.current?.(node.id, !!open);
        return () => callback.current?.(node.id, false);
    }, [open, node.id]);
    useEffect(() => {
        if (open !== 'menu') return;
        menu.current?.querySelector<HTMLButtonElement>('button')?.focus();
        const outside = (e: PointerEvent) => { if (!anchor.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) setOpen(null); };
        document.addEventListener('pointerdown', outside, true);
        return () => document.removeEventListener('pointerdown', outside, true);
    }, [open]);
    const close = () => { setOpen(null); anchor.current?.focus(); };
    const motionNames = look.motionIds.map(id => DIRECTOR_MOTIONS.find(m => m.id === id)?.name).filter(Boolean);
    const summaries = {
        camera: DIRECTOR_CAMERA_OPTIONS.cameraId.find(c => c.id === camera.cameraId)?.name || (on.camera ? '已自定义' : '自动'),
        palette: [...DIRECTOR_PALETTES, ...look.customPalettes].find(p => p.id === look.paletteId)?.name || '自动',
        style: DIRECTOR_STYLES.find(s => s.id === look.styleId)?.name || '自动',
        motion: motionNames.length ? motionNames.join(' → ') : '自动',
    };
    return <>
        <button ref={anchor} type="button" className="node-dropdown-button director-trigger" title={tUi('镜头工坊')} aria-label={tUi('镜头工坊')} aria-expanded={!!open} aria-haspopup="dialog" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setOpen(open ? null : 'menu'); }}><Clapperboard size={16} strokeWidth={1.7} />{active && <i className="director-trigger-active" />}</button>
        <FloatingPortalMenu open={open === 'menu'} anchorRef={anchor} isDark={isDark} placement="auto" align="center" minWidth={238} className="director-menu" dataPortalAttr="data-director-toolbox-menu" unstyled>
            <div ref={menu} data-theme={isDark ? 'dark' : 'light'} data-director-toolbox data-gen-node-portal-dropdown="director" data-keep-params-fold role="menu" aria-label={tUi('镜头工坊')} onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Escape') close();
                if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button') || [])];
                const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                buttons[e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
            }}><span className="director-menu-title">{tUi('镜头工坊')}</span>{sections.map(({ id, title }) => <button key={id} role="menuitem" onClick={() => setOpen(id)}><span><strong>{tUi(title)}</strong><small>{tUi(summaries[id])}</small></span><ChevronRight size={14} /></button>)}</div>
        </FloatingPortalMenu>
        {open && open !== 'menu' && <DirectorDialog key={node.id} initialPanel={open} sections={sections} target={target} camera={camera} look={look} isDark={isDark} onCancel={close} onConfirm={(cinemaConfig, directorLook) => { updateNode(node.id, { settings: { ...node.settings, cinemaConfig, directorLook } }); close(); }} />}
    </>;
}
