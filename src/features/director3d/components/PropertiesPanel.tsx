import React, { memo, useEffect, useRef, useState } from 'react';
import { Box, Camera, ChevronDown, ChevronLeft, ChevronRight, CircleOff, Crosshair, Flame, Focus, ImagePlus, Lightbulb, Link2, RotateCcw, SlidersHorizontal, UserRound } from 'lucide-react';
import { POSE_PRESET_LABELS, POSE_PRESETS, poseAdjustForPreset } from '../posePresets';
import type { CameraObject, CharacterObject, CharacterPoseAdjust, DirectorSceneSettings, DirectorShot, GeometryObject, LightKind, LightObject, PosePreset, SceneObject, Vec3 } from '../types';
import { ScreenshotHistorySection } from './ScreenshotHistorySection';
import { ScrubNumber } from './ScrubNumber';
import { GenNodePortalDropdownMenu } from '../../../components/UI/GenNodePortalDropdownMenu';
import { DROPDOWN_OPTION_KEY_ATTR, DROPDOWN_OPTION_SELECTED_ATTR } from '../../../utils/dropdownScrollToSelected';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface PropertiesPanelProps {
    selectedObject: SceneObject | null;
    objects: SceneObject[];
    settings: DirectorSceneSettings;
    aspectRatio: string;
    onSelectObject: (id: string) => void;
    onUpdateObject: (id: string, patch: Partial<SceneObject>, transient?: boolean) => void;
    onUpdateSettings: (patch: Partial<DirectorSceneSettings>) => void;
    onDeleteScreenshot: (cameraId: string, screenshotId: string) => void;
    onClearScreenshots: (cameraId: string) => void;
    onCaptureScreenshot: () => void;
    cameraPreviewCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
    onSendScreenshotToCanvas?: (dataUrl: string, cameraName: string) => void | Promise<void>;
    shots: DirectorShot[];
    activeShotId: string | null;
    activeShot: DirectorShot | null;
    onUpdateShotReference: (id: string, patch: Partial<DirectorShot>) => void;
    onAddShot: () => void;
    onDuplicateShot: (id: string) => void;
    onRenameShot: (id: string, name: string) => void;
    onDeleteShot: (id: string) => void;
    onSelectShot: (id: string) => void;
    onFocusObject: (id: string) => void;
    onAlignCameraToSelected: () => void;
    onStartObjectPath?: (id: string) => void;
}

const inputClass = 'h-7 min-w-0 rounded-md border border-white/[0.055] bg-white/[0.04] px-2 text-[10px] tabular-nums text-zinc-200 outline-none transition focus:border-cyan-400/35';
const isHexColor = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);

const ColorField = ({
    value,
    onLive,
    onCommit,
}: {
    value: string;
    onLive: (color: string) => void;
    onCommit: (color: string) => void;
}) => {
    useUiLanguage();
    const [text, setText] = useState(value);
    const rafRef = useRef(0);
    const pendingRef = useRef<string | null>(null);
    useEffect(() => setText(value), [value]);
    const flushLive = (hex: string) => {
        pendingRef.current = hex;
        if (rafRef.current) return;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = 0;
            const next = pendingRef.current;
            if (next) onLive(next);
        });
    };
    useEffect(() => () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
    }, []);
    return (
        <label className="block">
            <span className="mb-1.5 block text-[10px] text-zinc-500">{tUi("颜色")}</span>
            <span className="flex gap-2">
                <input
                    type="color"
                    value={isHexColor(value) ? value : '#f7f7f7'}
                    onInput={(event) => flushLive(event.currentTarget.value)}
                    onChange={(event) => onCommit(event.currentTarget.value)}
                    className="h-7 w-8 cursor-pointer bg-transparent"
                />
                <input
                    value={text}
                    onChange={(event) => {
                        const next = event.target.value;
                        setText(next);
                        if (isHexColor(next)) flushLive(next);
                    }}
                    onBlur={() => {
                        if (isHexColor(text)) onCommit(text);
                        else setText(value);
                    }}
                    className={`${inputClass} flex-1`}
                />
            </span>
        </label>
    );
};
type DirectorDropdownOption = { value: string; label: string; icon: React.ReactNode };

const targetIcon = (kind: SceneObject['kind']) => {
    if (kind === 'character') return <UserRound size={13} className="shrink-0" aria-hidden />;
    if (kind === 'camera') return <Camera size={13} className="shrink-0" aria-hidden />;
    if (kind === 'light') return <Lightbulb size={13} className="shrink-0" aria-hidden />;
    return <Box size={13} className="shrink-0" aria-hidden />;
};

/** 与画布模型列表同款：圆角深色菜单 + 图标行 + 圆角悬停高亮 */
const DirectorDropdown = ({
    label,
    title,
    value,
    options,
    onChange,
}: {
    label: string;
    title?: string;
    value: string;
    options: DirectorDropdownOption[];
    onChange: (value: string) => void;
}) => {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const selected = options.find((item) => item.value === value) ?? options[0];

    useEffect(() => setOpen(false), [value]);
    useEffect(() => {
        if (!open) return;
        const onDoc = (event: MouseEvent) => {
            const target = event.target as HTMLElement | null;
            if (rootRef.current?.contains(target)) return;
            if (target?.closest('[data-gen-node-portal-dropdown="true"]')) return;
            setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        window.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDoc);
            window.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return (
        <div className="block" ref={rootRef}>
            <span className="mb-1.5 block text-[10px] text-zinc-500" title={title}>{label}</span>
            <button
                ref={buttonRef}
                type="button"
                title={title}
                onClick={() => setOpen((current) => !current)}
                className={`${inputClass} flex w-full items-center gap-1.5 text-left`}
            >
                {selected?.icon}
                <span className="min-w-0 flex-1 truncate">{selected?.label ?? ''}</span>
                <ChevronDown size={11} className={`shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            <GenNodePortalDropdownMenu
                open={open}
                anchorRef={buttonRef}
                isDark
                minWidth={192}
                maxHeight={280}
                placement="auto"
                scrollToSelectedKey={value}
            >
                {options.map((option) => {
                    const active = option.value === value;
                    return (
                        <button
                            key={option.value}
                            type="button"
                            {...(active ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                            {...{ [DROPDOWN_OPTION_KEY_ATTR]: option.value }}
                            onClick={() => {
                                onChange(option.value);
                                setOpen(false);
                            }}
                            className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-left text-xs font-medium transition-colors hover:bg-zinc-800 text-zinc-300 ${active ? 'bg-zinc-800' : ''}`}
                        >
                            {option.icon}
                            <span className="min-w-0 truncate">{tUi(option.label)}</span>
                        </button>
                    );
                })}
            </GenNodePortalDropdownMenu>
        </div>
    );
};

const Section = ({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) => {
    useUiLanguage();
    const [open, setOpen] = useState(defaultOpen);
    return <section className="border-b border-white/[0.055]"><button className="flex h-9 w-full items-center justify-between px-3 text-left text-[11px] font-medium text-zinc-300" onClick={() => setOpen((value) => !value)}>{title}{open ? <ChevronDown size={13} className="text-zinc-600" /> : <ChevronRight size={13} className="text-zinc-600" />}</button>{open && <div className="space-y-3 px-3 pb-3">{children}</div>}</section>;
};

const Vec3Editor = ({ label, value, onChange, step = 0.1 }: { label: string; value: Vec3; onChange: (value: Vec3, transient?: boolean) => void; step?: number }) => { useUiLanguage(); return ((
    <div>
        <div className="mb-1.5 text-[10px] text-zinc-500">{label}</div>
        <div className="grid grid-cols-3 gap-1.5">
            {(['X', 'Y', 'Z'] as const).map((axis, index) => (
                <label key={axis} className="flex items-center rounded-md bg-white/[0.04] px-1.5 ring-1 ring-inset ring-white/[0.055] focus-within:ring-cyan-400/30">
                    <span className="mr-1 text-[9px] text-zinc-500">{axis}</span>
                    <ScrubNumber
                        value={Number.isFinite(value[index]) ? value[index] : 0}
                        step={step}
                        digits={step >= 1 ? 1 : 2}
                        className="min-w-0 flex-1 text-zinc-200"
                        onLive={(n) => { const next = [...value] as Vec3; next[index] = n; onChange(next, true); }}
                        onCommit={(n) => { const next = [...value] as Vec3; next[index] = n; onChange(next, false); }}
                    />
                </label>
            ))}
        </div>
    </div>
)); };

/** 缩放编辑器：可切换等比（XYZ 联动） */
const ScaleEditor = ({
    value,
    uniform = true,
    step = 0.05,
    onChange,
    onUniformChange,
}: {
    value: Vec3;
    uniform?: boolean;
    step?: number;
    onChange: (value: Vec3) => void;
    onUniformChange: (uniform: boolean) => void;
}) => {
    useUiLanguage();
    const setAxis = (index: number, n: number, commit: boolean) => {
        if (uniform) {
            onChange([n, n, n]);
            return;
        }
        const next = [...value] as Vec3;
        next[index] = n;
        onChange(next);
    };
    return (
        <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[10px] text-zinc-500">{tUi("缩放")}</span>
                <button
                    type="button"
                    title={uniform ? tUi("等比缩放（开）") : tUi("等比缩放（关）")}
                    onClick={() => {
                        const next = !uniform;
                        onUniformChange(next);
                        if (next) {
                            const avg = Number((((value[0] + value[1] + value[2]) / 3) || 1).toFixed(2));
                            onChange([avg, avg, avg]);
                        }
                    }}
                    className={`flex h-5 items-center gap-1 rounded px-1.5 text-[9px] transition ${uniform ? 'bg-cyan-400/15 text-cyan-200' : 'bg-white/[0.04] text-zinc-500 hover:text-zinc-300'}`}
                >
                    <Link2 size={11} className={uniform ? '' : 'opacity-50'} />
                    {tUi("等比")}</button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
                {(['X', 'Y', 'Z'] as const).map((axis, index) => (
                    <label key={axis} className="flex items-center rounded-md bg-[#383838] px-1.5 ring-1 ring-inset ring-white/[0.035] focus-within:ring-cyan-400/30">
                        <span className="mr-1 text-[9px] text-zinc-500">{axis}</span>
                        <ScrubNumber
                            value={Number.isFinite(value[index]) ? value[index] : 0}
                            step={step}
                            digits={2}
                            className="min-w-0 flex-1 text-zinc-200"
                            onLive={(n) => setAxis(index, n, false)}
                            onCommit={(n) => setAxis(index, n, true)}
                        />
                    </label>
                ))}
            </div>
        </div>
    );
};

const RangeControl = ({ label, value, min, max, step, display, onChange, onLive }: { label: string; value: number; min: number; max: number; step: number; display?: string; onChange: (value: number) => void; onLive?: (value: number) => void }) => { useUiLanguage(); return ((
    <label className="block">
        <span className="mb-1.5 block text-[10px] text-zinc-500">{label}</span>
        <span className="grid grid-cols-[1fr_58px] items-center gap-2">
            <input
                type="range"
                value={value}
                min={min}
                max={max}
                step={step}
                onInput={(event) => (onLive ?? onChange)(Number(event.currentTarget.value))}
                onPointerUp={(event) => onChange(Number((event.currentTarget as HTMLInputElement).value))}
                className="h-1 w-full accent-cyan-400"
            />
            <span className="grid h-7 place-items-center rounded-md bg-[#383838] text-[10px] tabular-nums text-zinc-200">{display ?? value}</span>
        </span>
    </label>
)); };

const ToggleRow = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) => { useUiLanguage(); return (<button className="flex h-10 w-full items-center justify-between overflow-hidden text-[11px] font-medium text-zinc-200" onClick={() => onChange(!checked)}>{label}<span className={`flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors ${checked ? 'justify-end bg-zinc-100' : 'justify-start bg-zinc-600'}`}><span className={`block h-3 w-3 shrink-0 rounded-full ${checked ? 'bg-[#282828]' : 'bg-zinc-400'}`} /></span></button>); };

const FOCAL_LENGTHS = [18, 24, 35, 50, 85, 120];
const focalToFov = (mm: number) => Math.round(2 * Math.atan(36 / (2 * mm)) * (180 / Math.PI) * 10) / 10;

interface CustomPose { id: string; name: string; pose: PosePreset; poseAdjust: CharacterPoseAdjust; }
const CUSTOM_POSE_KEY = 'director3d-custom-poses';
const loadCustomPoses = (): CustomPose[] => { try { const raw = localStorage.getItem(CUSTOM_POSE_KEY); const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v : []; } catch { return []; } };
const saveCustomPoses = (poses: CustomPose[]) => { try { localStorage.setItem(CUSTOM_POSE_KEY, JSON.stringify(poses)); } catch { /* noop */ } };
const customPoseId = () => `cp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const ShotsSection = ({ shots, activeShotId, objects, onAdd, onDuplicate, onRename, onDelete, onSelect, onFocus }: { shots: DirectorShot[]; activeShotId: string | null; objects: SceneObject[]; onAdd: () => void; onDuplicate: (id: string) => void; onRename: (id: string, name: string) => void; onDelete: (id: string) => void; onSelect: (id: string) => void; onFocus: (id: string) => void; }) => { useUiLanguage(); return ((
    <div className="space-y-2">
        <button onClick={onAdd} className="flex h-8 w-full items-center justify-center gap-1 rounded-md bg-zinc-100 text-[10px] font-medium text-zinc-900">{tUi("＋ 新建机位")}</button>
        {shots.map((shot) => {
            const active = shot.id === activeShotId;
            const cameraName = objects.find((o) => o.id === shot.cameraId)?.name ?? shot.name;
            return (
                <div key={shot.id} className={`rounded-md border p-2 ${active ? 'border-cyan-400/40 bg-cyan-400/[0.06]' : 'border-white/[0.06] bg-[#2a2a2a]'}`}>
                    <div className="flex items-center gap-1.5">
                        {active && <span className="shrink-0 rounded bg-cyan-300 px-1 py-0.5 text-[7px] font-bold text-black">ACTIVE</span>}
                        <input value={cameraName} onChange={(e) => onRename(shot.id, e.target.value)} className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-100 outline-none" />
                        <button onClick={() => onDuplicate(shot.id)} className="shrink-0 text-[9px] text-zinc-500 hover:text-zinc-100" title={tUi("复制机位")}>⧉</button>
                        {shots.length > 1 && <button onClick={() => onDelete(shot.id)} className="shrink-0 text-[9px] text-zinc-500 hover:text-red-300" title={tUi("删除机位")}>✕</button>}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                        <button onClick={() => onSelect(shot.id)} disabled={active} className="flex h-6 flex-1 items-center justify-center rounded bg-white/[0.06] text-[9px] text-zinc-300 disabled:opacity-0">{tUi("切换")}</button>
                        <button onClick={() => onFocus(shot.cameraId)} className="flex h-6 flex-1 items-center justify-center rounded bg-white/[0.06] text-[9px] text-zinc-400 hover:text-zinc-100">{tUi("聚焦")}</button>
                    </div>
                </div>
            );
        })}
    </div>
)); };

const CustomPoseLibrary = ({ pose, poseAdjust, onApply }: { pose: PosePreset; poseAdjust: CharacterPoseAdjust; onApply: (pose: PosePreset, adjust: CharacterPoseAdjust) => void }) => {
    useUiLanguage();
    const [poses, setPoses] = useState<CustomPose[]>(loadCustomPoses);
    const [name, setName] = useState('');
    const save = () => {
        const next: CustomPose[] = [{ id: customPoseId(), name: name.trim() || `姿势${poses.length + 1}`, pose, poseAdjust: JSON.parse(JSON.stringify(poseAdjust)) } as CustomPose, ...poses].slice(0, 30);
        saveCustomPoses(next);
        setPoses(next);
        setName('');
    };
    const apply = (p: CustomPose) => onApply(p.pose, p.poseAdjust);
    const del = (id: string) => { const next = poses.filter((p) => p.id !== id); saveCustomPoses(next); setPoses(next); };
    return (
        <div className="space-y-2">
            <div className="flex gap-1.5">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder={tUi("姿势名称")} className="h-7 min-w-0 flex-1 rounded-md border border-white/[0.06] bg-[#383838] px-2 text-[10px] text-zinc-200 outline-none focus:border-cyan-400/35" />
                <button onClick={save} className="flex h-7 shrink-0 items-center gap-1 rounded-md bg-zinc-100 px-2 text-[10px] font-medium text-zinc-900" title={tUi("保存当前姿势")}><Flame size={11} />{tUi("保存")}</button>
            </div>
            {poses.length === 0 ? <div className="rounded-md border border-dashed border-white/[0.07] bg-white/[0.02] px-3 py-2 text-[9px] text-zinc-600">{tUi("暂无自定义姿势")}</div> : poses.map((p) => (
                <div key={p.id} className="flex items-center gap-1.5 rounded-md border border-white/[0.06] bg-[#2a2a2a] px-2 py-1.5">
                    <button onClick={() => apply(p)} className="min-w-0 flex-1 truncate text-left text-[10px] text-zinc-200 hover:text-cyan-300">{p.name}</button>
                    <button onClick={() => del(p.id)} className="shrink-0 text-[9px] text-zinc-500 hover:text-red-300" title={tUi("删除")}>✕</button>
                </div>
            ))}
        </div>
    );
};

const ObjectCommon = ({ object, onUpdate, onStartObjectPath }: { object: SceneObject; onUpdate: (patch: Partial<SceneObject>, transient?: boolean) => void; onStartObjectPath?: (id: string) => void }) => { useUiLanguage(); return ((
    <>
        <label className="block"><span className="mb-1.5 block text-[10px] text-zinc-500">{tUi("名称")}</span><input value={object.name} onChange={(event) => onUpdate({ name: event.target.value })} className={`${inputClass} w-full`} /></label>
        <Vec3Editor label={tUi("位置")} value={object.position} onChange={(position, transient) => onUpdate({ position }, transient)} />
        <Vec3Editor label={tUi("旋转")} value={object.rotation} step={1} onChange={(rotation, transient) => onUpdate({ rotation }, transient)} />
        {onStartObjectPath && object.kind !== 'camera' && object.kind !== 'crowd' && (
            <button type="button" onClick={() => onStartObjectPath(object.id)} className="h-7 w-full rounded-md bg-white/[0.06] text-[10px] text-zinc-300 hover:bg-white/[0.1] hover:text-zinc-100">{tUi("绘制移动路径")}</button>
        )}
    </>
)); };

const TabBar = ({ tabs, active, onChange }: { tabs: Array<{ id: string; label: string; badge?: string }>; active: string; onChange: (id: string) => void }) => { useUiLanguage(); return (<div className="flex h-10 items-center gap-1 border-b border-white/[0.06] px-3">{tabs.map((tab) => <button key={tab.id} onClick={() => onChange(tab.id)} className={`relative rounded-md px-3 py-1.5 text-[11px] ${active === tab.id ? 'bg-white/[0.07] font-medium text-white' : 'text-zinc-500 hover:text-zinc-200'}`}>{tUi(tab.label)}{tab.badge && <span className="absolute -right-2 -top-2 rounded bg-cyan-300 px-1 text-[7px] font-bold text-black">{tab.badge}</span>}</button>)}</div>); };

const CameraPanel = ({ camera, objects, aspectRatio, activeTab, onTab, onUpdate, onSelectObject, onCapture, cameraPreviewCanvasRef, onDeleteScreenshot, onClearScreenshots, onSendScreenshotToCanvas, onFocusObject, onAlignCameraToSelected }: { camera: CameraObject; objects: SceneObject[]; aspectRatio: string; activeTab: string; onTab: (id: string) => void; onUpdate: (patch: Partial<SceneObject>, transient?: boolean) => void; onSelectObject: (id: string) => void; onCapture: () => void; cameraPreviewCanvasRef?: React.RefObject<HTMLCanvasElement | null>; onDeleteScreenshot: PropertiesPanelProps['onDeleteScreenshot']; onClearScreenshots: PropertiesPanelProps['onClearScreenshots']; onSendScreenshotToCanvas?: PropertiesPanelProps['onSendScreenshotToCanvas']; onFocusObject: (id: string) => void; onAlignCameraToSelected: () => void; }) => {
    useUiLanguage();
    const cameras = objects.filter((item): item is CameraObject => item.kind === 'camera');
    const targets = objects.filter((item) => item.kind === 'character' || item.kind === 'geometry');
    const lookValue = camera.lookAtMode === 'target' ? camera.lookAtTargetId ?? '' : camera.lookAtMode ?? 'coordinate';
    return (
        <>
            <TabBar active={activeTab} onChange={onTab} tabs={[{ id: 'property', label: '属性' }, { id: 'shot', label: '截图' }]} />
            {activeTab === 'property' && (
                <div className="space-y-4 p-4">
                    <div className="relative aspect-video overflow-hidden rounded-xl border border-white/[0.08] bg-[linear-gradient(#050509_52%,#11151d_52%)]">
                        <canvas ref={cameraPreviewCanvasRef as React.Ref<HTMLCanvasElement>} className="h-full w-full object-cover" />
                        <span className="absolute left-3 top-3 rounded bg-black/55 px-1.5 py-1 text-[11px] font-semibold text-zinc-200">FOV {camera.fov}°</span>
                        <button onClick={onCapture} className="absolute bottom-2 right-2 rounded-lg bg-black/65 px-2 py-1 text-[9px] text-zinc-100 ring-1 ring-white/10">{tUi("拍摄")}</button>
                    </div>
                    <div className="space-y-2">
                        <div className="text-[10px] text-zinc-500">{tUi("常用焦距")}</div>
                        <div className="grid grid-cols-6 gap-1.5">{FOCAL_LENGTHS.map((mm) => <button key={mm} onClick={() => onUpdate({ fov: focalToFov(mm) })} className={`h-7 rounded-md text-[9px] ${Math.abs(camera.fov - focalToFov(mm)) < 0.5 ? 'bg-cyan-300 text-black' : 'bg-[#393939] text-zinc-200 hover:bg-[#464646]'}`}>{mm}mm</button>)}</div>
                        <div className="flex gap-1.5">
                            <button onClick={() => onFocusObject(camera.id)} className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-white/[0.06] text-[10px] text-zinc-300 hover:text-zinc-100"><Focus size={11} />{tUi("聚焦")}</button>
                            <button onClick={onAlignCameraToSelected} className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-white/[0.06] text-[10px] text-zinc-300 hover:text-zinc-100"><ImagePlus size={11} />{tUi("对准")}</button>
                        </div>
                    </div>
                    <ObjectCommon object={camera} onUpdate={onUpdate} />
                    <DirectorDropdown
                        label={tUi("切换机位")}
                        value={camera.id}
                        options={cameras.map((item) => ({ value: item.id, label: item.name, icon: targetIcon('camera') }))}
                        onChange={onSelectObject}
                    />
                    <DirectorDropdown
                        label={tUi("跟随目标")}
                        title={tUi("播放时相机相对该对象保持构图，环绕运镜会跟着角色走")}
                        value={camera.followTargetId ?? ''}
                        options={[
                            { value: '', label: '不跟随', icon: <CircleOff size={13} className="shrink-0" aria-hidden /> },
                            ...targets.map((item) => ({ value: item.id, label: item.name, icon: targetIcon(item.kind) })),
                        ]}
                        onChange={(next) => onUpdate({ followTargetId: next || null } as Partial<SceneObject>)}
                    />
                    <DirectorDropdown
                        label={tUi("注视目标")}
                        title={tUi("注视点跟随目标，保留当前构图高度（脚/脸）")}
                        value={lookValue}
                        options={[
                            { value: 'coordinate', label: '手动坐标', icon: <Crosshair size={13} className="shrink-0" aria-hidden /> },
                            { value: 'rotation', label: '手动旋转', icon: <RotateCcw size={13} className="shrink-0" aria-hidden /> },
                            ...targets.map((item) => ({ value: item.id, label: item.name, icon: targetIcon(item.kind) })),
                        ]}
                        onChange={(next) => {
                            onUpdate(
                                next === 'coordinate' || next === 'rotation'
                                    ? { lookAtMode: next, lookAtTargetId: null } as Partial<SceneObject>
                                    : { lookAtMode: 'target', lookAtTargetId: next } as Partial<SceneObject>,
                            );
                        }}
                    />
                    <Vec3Editor label={tUi("注视坐标")} value={camera.lookAt} onChange={(lookAt, transient) => onUpdate({ lookAt } as Partial<SceneObject>, transient)} />
                    <RangeControl label={tUi("视野角度 (FOV)")} value={camera.fov} min={10} max={120} step={1} display={camera.fov.toFixed(1)} onLive={(fov) => onUpdate({ fov } as Partial<SceneObject>, true)} onChange={(fov) => onUpdate({ fov } as Partial<SceneObject>, false)} />
                    <div className="text-[10px] text-zinc-600">{tUi("当前画幅 ")}{aspectRatio}</div>
                </div>
            )}
            {activeTab === 'shot' && (
                <div className="space-y-3 p-4">
                    <div className="flex justify-end">
                        <button disabled={!camera.screenshots.length} onClick={() => onClearScreenshots(camera.id)} className="text-[10px] text-zinc-500 hover:text-red-300 disabled:opacity-30">{tUi("全部清空")}</button>
                    </div>
                    <ScreenshotHistorySection camera={camera} onDelete={onDeleteScreenshot} onSendToCanvas={onSendScreenshotToCanvas} />
                </div>
            )}
        </>
    );
};

const PoseAxis = ({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) => { useUiLanguage(); return (<RangeControl label={label} value={value} min={-180} max={180} step={1} onChange={onChange} />); };
const PoseGroup = ({ title, value, labels, onChange }: { title: string; value: Vec3; labels: [string, string, string]; onChange: (value: Vec3) => void }) => { useUiLanguage(); return (<div className="space-y-2"><div className="pt-1 text-[10px] font-semibold text-zinc-400">{title}</div>{labels.map((label, index) => <PoseAxis key={label} label={label} value={value[index]} onChange={(number) => { const next = [...value] as Vec3; next[index] = number; onChange(next); }} />)}</div>); };

const CharacterPanel = ({ character, activeTab, onTab, onUpdate, settings, onUpdateSettings, onStartObjectPath }: { character: CharacterObject; activeTab: string; onTab: (id: string) => void; onUpdate: (patch: Partial<SceneObject>, transient?: boolean) => void; settings: DirectorSceneSettings; onUpdateSettings: (patch: Partial<DirectorSceneSettings>) => void; onStartObjectPath?: (id: string) => void; }) => {
    useUiLanguage();
    const adjust = character.poseAdjust ?? poseAdjustForPreset('stand');
    const setPart = (part: keyof CharacterPoseAdjust, value: Vec3) => onUpdate({ poseAdjust: { ...adjust, [part]: value } } as Partial<SceneObject>);
    return <><TabBar active={activeTab} onChange={onTab} tabs={[{ id: 'property', label: '属性' }, { id: 'pose', label: '姿势' }]} />
        {activeTab === 'property' && <div className="space-y-4 p-4"><ObjectCommon object={character} onUpdate={onUpdate} onStartObjectPath={onStartObjectPath} /><ScaleEditor value={character.scale} uniform={character.uniformScale !== false} step={0.05} onChange={(scale) => onUpdate({ scale } as Partial<SceneObject>)} onUniformChange={(uniformScale) => onUpdate({ uniformScale } as Partial<SceneObject>)} /><ColorField value={character.color} onLive={(color) => onUpdate({ color }, true)} onCommit={(color) => onUpdate({ color }, false)} />{character.fbxUrl && <button type="button" onClick={() => onUpdate({ fbxUrl: undefined } as Partial<SceneObject>)} className="h-7 w-full rounded-md bg-white/[0.06] text-[10px] text-zinc-400 hover:text-red-300">{tUi("移除导入的 FBX")}</button>}</div>}
        {activeTab === 'pose' && <div className="space-y-4 p-4"><div><div className="mb-2 text-[10px] text-zinc-500">{tUi("姿势预设")}</div><div className="grid grid-cols-4 gap-1.5">{POSE_PRESETS.map((pose) => <button key={pose} onClick={() => onUpdate({ pose, poseAdjust: poseAdjustForPreset(pose) } as Partial<SceneObject>)} className={`h-7 rounded-md text-[9px] ${character.pose === pose ? 'bg-cyan-300 text-black' : 'bg-[#393939] text-zinc-200 hover:bg-[#464646]'}`}>{tUi(POSE_PRESET_LABELS[pose])}</button>)}</div></div><button onClick={() => onUpdate({ pose: 'stand', poseAdjust: poseAdjustForPreset('stand'), bonePoses: undefined, poseRevision: (character.poseRevision ?? 0) + 1 } as Partial<SceneObject>)} className="mt-1 flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-white/[0.06] text-[10px] text-zinc-300 hover:bg-white/[0.09] hover:text-zinc-100"><RotateCcw size={12} />{tUi("恢复默认动作")}</button><div className="h-px bg-white/[0.06]" /><div className="text-[11px] font-semibold text-zinc-200">{tUi("姿势调节")}</div><PoseGroup title={tUi("身体")} value={adjust.body} labels={['前倾', '转身', '侧倾']} onChange={(v) => setPart('body', v)} /><PoseGroup title={tUi("躯干")} value={adjust.torso ?? [0, 0, 0]} labels={['前倾', '扭转', '侧倾']} onChange={(v) => setPart('torso', v)} /><PoseGroup title={tUi("头部")} value={adjust.head} labels={['点头', '转头', '歪头']} onChange={(v) => setPart('head', v)} /><PoseGroup title={tUi("手臂—肩 左")} value={adjust.leftArm} labels={['前举', '外展', '扭转']} onChange={(v) => setPart('leftArm', v)} /><PoseGroup title={tUi("手臂—肩 右")} value={adjust.rightArm} labels={['前举', '外展', '扭转']} onChange={(v) => setPart('rightArm', v)} /><PoseGroup title={tUi("肘部 左")} value={adjust.leftForearm} labels={['弯曲', '外翻', '扭转']} onChange={(v) => setPart('leftForearm', v)} /><PoseGroup title={tUi("肘部 右")} value={adjust.rightForearm} labels={['弯曲', '外翻', '扭转']} onChange={(v) => setPart('rightForearm', v)} /><PoseGroup title={tUi("腿部—髋 左")} value={adjust.leftLeg} labels={['前抬', '外展', '扭转']} onChange={(v) => setPart('leftLeg', v)} /><PoseGroup title={tUi("腿部—髋 右")} value={adjust.rightLeg} labels={['前抬', '外展', '扭转']} onChange={(v) => setPart('rightLeg', v)} /><PoseGroup title={tUi("膝部 左")} value={adjust.leftShin} labels={['弯曲', '外翻', '扭转']} onChange={(v) => setPart('leftShin', v)} /><PoseGroup title={tUi("膝部 右")} value={adjust.rightShin} labels={['弯曲', '外翻', '扭转']} onChange={(v) => setPart('rightShin', v)} /><ToggleRow label={tUi("脚底锁定 (IK)")} checked={settings.footLock ?? false} onChange={(footLock) => onUpdateSettings({ footLock })} /><ToggleRow label={tUi("网格")} checked={settings.showGrid !== false} onChange={(showGrid) => onUpdateSettings({ showGrid })} /><div className="h-px bg-white/[0.06]" /><div className="text-[11px] font-semibold text-zinc-200">{tUi("自定义姿势")}</div><CustomPoseLibrary pose={character.pose} poseAdjust={character.poseAdjust ?? poseAdjustForPreset('stand')} onApply={(pose, poseAdjust) => onUpdate({ pose, poseAdjust } as Partial<SceneObject>)} /></div>}
    </>;
};

const LightPanel = ({ light, onUpdate, onStartObjectPath }: { light: LightObject; onUpdate: (patch: Partial<SceneObject>, transient?: boolean) => void; onStartObjectPath?: (id: string) => void }) => {
    useUiLanguage();
    const kinds: Array<{ id: LightKind; label: string }> = [
        { id: 'directional', label: '方向光' },
        { id: 'point', label: '点光' },
        { id: 'spot', label: '聚光灯' },
    ];
    return (
        <Section title={tUi("灯光")}>
            <ObjectCommon object={light} onUpdate={onUpdate} onStartObjectPath={onStartObjectPath} />
            <div className="flex gap-1">
                {kinds.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdate({ light: item.id } as Partial<SceneObject>)}
                        className={`h-7 flex-1 rounded-md text-[9px] ${light.light === item.id ? 'bg-cyan-300 text-black' : 'bg-[#393939] text-zinc-200 hover:bg-[#464646]'}`}
                    >
                        {tUi(item.label)}
                    </button>
                ))}
            </div>
            <RangeControl label={tUi("强度")} value={light.intensity} min={0} max={8} step={0.05} display={light.intensity.toFixed(2)} onChange={(intensity) => onUpdate({ intensity } as Partial<SceneObject>)} />
            <ColorField value={light.color} onLive={(color) => onUpdate({ color }, true)} onCommit={(color) => onUpdate({ color }, false)} />
            {light.light !== 'directional' && (
                <RangeControl label={tUi("距离")} value={light.distance ?? 14} min={1} max={40} step={0.5} display={(light.distance ?? 14).toFixed(1)} onChange={(distance) => onUpdate({ distance } as Partial<SceneObject>)} />
            )}
            {light.light === 'spot' && (
                <>
                    <RangeControl label={tUi("锥角")} value={light.angle ?? 35} min={5} max={80} step={1} display={`${Math.round(light.angle ?? 35)}°`} onChange={(angle) => onUpdate({ angle } as Partial<SceneObject>)} />
                    <RangeControl label={tUi("边缘柔和")} value={light.penumbra ?? 0.25} min={0} max={1} step={0.05} display={(light.penumbra ?? 0.25).toFixed(2)} onChange={(penumbra) => onUpdate({ penumbra } as Partial<SceneObject>)} />
                </>
            )}
        </Section>
    );
};

export const PropertiesPanel = memo<PropertiesPanelProps>(({ selectedObject, objects, settings, aspectRatio, shots, activeShotId, onSelectObject, onUpdateObject, onUpdateSettings, onAddShot, onDuplicateShot, onRenameShot, onDeleteShot, onSelectShot, activeShot, onUpdateShotReference, onDeleteScreenshot, onClearScreenshots, onCaptureScreenshot, cameraPreviewCanvasRef, onFocusObject, onAlignCameraToSelected, onSendScreenshotToCanvas, onStartObjectPath }) => {
    useUiLanguage();
    const [activeTab, setActiveTab] = useState('property');
    const [collapsed, setCollapsed] = useState(true);
    useEffect(() => setActiveTab('property'), [selectedObject?.id]);
    const updateObject = (patch: Partial<SceneObject>, transient = false) => selectedObject && onUpdateObject(selectedObject.id, patch, transient);
    const sceneScalePercent = Math.round(settings.scale * 100);
    const referenceInputRef = useRef<HTMLInputElement>(null);
    const readReference = (file?: File) => {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => setReference({ referenceImageUrl: typeof reader.result === 'string' ? reader.result : undefined });
        reader.readAsDataURL(file);
    };
    const shotRefUrl = activeShot?.referenceImageUrl ?? settings.referenceImageUrl;
    const setReference = (patch: Partial<DirectorShot>) => {
        if (activeShot) onUpdateShotReference(activeShot.id, patch);
        else onUpdateSettings(patch as unknown as Partial<DirectorSceneSettings>);
    };
    return <aside data-director-sidebar="right" data-collapsed={collapsed} className={`director-sidebar relative z-30 flex h-full shrink-0 flex-col overflow-hidden border-l border-white/[0.055] bg-[#191919] text-zinc-300 ${collapsed ? 'w-11' : 'w-[288px]'}`}>
        {collapsed && <div className="director-rail">
            <div className="director-rail-header">
                <button type="button" title={tUi("展开属性栏")} aria-expanded={false} onClick={() => setCollapsed(false)} className="director-rail-button"><ChevronLeft size={14} /></button>
            </div>
            <nav className="director-rail-nav">
                <button type="button" title={selectedObject?.kind === 'camera' ? tUi("摄像机") : selectedObject ? selectedObject.name : tUi("3D场景")} onClick={() => setCollapsed(false)} className="director-rail-button is-active">{selectedObject?.kind === 'camera' ? <Camera size={17} /> : selectedObject ? <UserRound size={17} /> : <SlidersHorizontal size={17} />}</button>
                {selectedObject?.kind === 'camera' && <button type="button" title={tUi("截图")} onClick={() => { setActiveTab('shot'); setCollapsed(false); }} className="director-rail-button"><ImagePlus size={17} /></button>}
            </nav>
        </div>}
        {!collapsed && <><div className="director-panel-header"><span className="flex min-w-0 items-center gap-2 truncate">{selectedObject?.kind === 'camera' ? <Camera size={14} /> : selectedObject ? <UserRound size={14} /> : <SlidersHorizontal size={14} />}{selectedObject ? (selectedObject.kind === 'camera' ? tUi("摄像机") : selectedObject.name) : tUi("3D场景")}</span><button type="button" title={tUi("收起")} aria-expanded={true} onClick={() => setCollapsed(true)} className="director-rail-button"><ChevronRight size={14} /></button></div><div className="min-h-0 flex-1 overflow-y-auto [scrollbar-color:#464646_transparent] [scrollbar-width:thin]">
        {selectedObject?.kind === 'camera' ? <CameraPanel camera={selectedObject} objects={objects} aspectRatio={aspectRatio} activeTab={activeTab} onTab={setActiveTab} onUpdate={updateObject} onSelectObject={onSelectObject} onCapture={onCaptureScreenshot} cameraPreviewCanvasRef={cameraPreviewCanvasRef} onDeleteScreenshot={onDeleteScreenshot} onClearScreenshots={onClearScreenshots} onSendScreenshotToCanvas={onSendScreenshotToCanvas} onFocusObject={onFocusObject} onAlignCameraToSelected={onAlignCameraToSelected} /> : selectedObject?.kind === 'character' ? <CharacterPanel character={selectedObject} activeTab={activeTab} onTab={setActiveTab} onUpdate={updateObject} settings={settings} onUpdateSettings={onUpdateSettings} onStartObjectPath={onStartObjectPath} /> : selectedObject?.kind === 'light' ? <LightPanel light={selectedObject} onUpdate={updateObject} onStartObjectPath={onStartObjectPath} /> : selectedObject ? <><Section title={selectedObject.kind === 'geometry' ? tUi("几何模型") : selectedObject.kind === 'prop' ? tUi("场景道具") : tUi("群众属性")}><ObjectCommon object={selectedObject} onUpdate={updateObject} onStartObjectPath={onStartObjectPath} />{(selectedObject.kind === 'geometry' || selectedObject.kind === 'prop') && <ScaleEditor value={(selectedObject as { scale: Vec3 }).scale} uniform={selectedObject.uniformScale !== false} onChange={(scale) => updateObject({ scale } as Partial<SceneObject>)} onUniformChange={(uniformScale) => updateObject({ uniformScale } as Partial<SceneObject>)} />}<ColorField value={selectedObject.color} onLive={(color) => updateObject({ color }, true)} onCommit={(color) => updateObject({ color }, false)} /></Section></> : <><Section title={tUi("3D场景")}><RangeControl label={tUi("场景缩放")} value={sceneScalePercent} min={25} max={400} step={5} display={`${sceneScalePercent}%`} onChange={(value) => onUpdateSettings({ scale: value / 100 })} /><Vec3Editor label={tUi("场景平移")} value={settings.position} onChange={(position) => onUpdateSettings({ position })} /><Vec3Editor label={tUi("场景旋转")} value={settings.rotation} step={1} onChange={(rotation) => onUpdateSettings({ rotation })} /></Section><Section title={tUi("机位列表")}><ShotsSection shots={shots} activeShotId={activeShotId} objects={objects} onAdd={onAddShot} onDuplicate={onDuplicateShot} onRename={onRenameShot} onDelete={onDeleteShot} onSelect={onSelectShot} onFocus={(id) => onFocusObject(id)} /></Section><Section title={tUi("灯光 / 曝光")}><RangeControl label={tUi("环境光强度")} value={settings.ambientIntensity ?? 0.58} min={0} max={3} step={0.05} display={(settings.ambientIntensity ?? 0.58).toFixed(2)} onChange={(ambientIntensity) => onUpdateSettings({ ambientIntensity })} /><RangeControl label={tUi("主光强度")} value={settings.keyIntensity ?? 1.4} min={0} max={4} step={0.05} display={(settings.keyIntensity ?? 1.4).toFixed(2)} onChange={(keyIntensity) => onUpdateSettings({ keyIntensity })} /><RangeControl label={tUi("补光强度")} value={settings.fillIntensity ?? 0.5} min={0} max={3} step={0.05} display={(settings.fillIntensity ?? 0.5).toFixed(2)} onChange={(fillIntensity) => onUpdateSettings({ fillIntensity })} /><RangeControl label={tUi("曝光")} value={settings.exposure ?? 1} min={0.2} max={3} step={0.05} display={(settings.exposure ?? 1).toFixed(2)} onChange={(exposure) => onUpdateSettings({ exposure })} /><label className="block"><span className="mb-1.5 block text-[10px] text-zinc-500">{tUi("主光颜色")}</span><input type="color" value={settings.keyColor ?? '#ffffff'} onChange={(e) => onUpdateSettings({ keyColor: e.target.value })} /></label></Section><Section title={tUi("参考图叠层")}><div className="flex gap-2"><button onClick={() => referenceInputRef.current?.click()} className="flex h-8 flex-1 items-center justify-center gap-1 rounded-md bg-white/[0.06] text-[10px] text-zinc-300 hover:text-zinc-100">{tUi("上传 / 更换")}</button>{shotRefUrl && <button onClick={() => setReference({ referenceImageUrl: undefined })} className="h-8 rounded-md bg-white/[0.06] px-2 text-[10px] text-zinc-400 hover:text-red-300">{tUi("移除")}</button>}</div>{shotRefUrl && <div className="h-24 rounded-md border border-white/[0.07] bg-[#111] bg-cover bg-center" style={{ backgroundImage: `url()` }} />}<RangeControl label={tUi("透明度")} value={(activeShot?.referenceOpacity ?? settings.referenceOpacity ?? 0.5) ?? 0.5} min={0} max={1} step={0.05} display={((activeShot?.referenceOpacity ?? settings.referenceOpacity ?? 0.5) ?? 0.5).toFixed(2)} onChange={(referenceOpacity) => setReference({ referenceOpacity })} /><RangeControl label={tUi("大小")} value={(activeShot?.referenceScale ?? settings.referenceScale ?? 3) ?? 3} min={1} max={10} step={0.1} display={((activeShot?.referenceScale ?? settings.referenceScale ?? 3) ?? 3).toFixed(1)} onChange={(referenceScale) => setReference({ referenceScale })} /><RangeControl label={tUi("旋转")} value={(activeShot?.referenceRotation ?? settings.referenceRotation ?? 0) ?? 0} min={-90} max={90} step={1} onChange={(referenceRotation) => setReference({ referenceRotation })} /><ToggleRow label={tUi("进入导出")} checked={(activeShot?.referenceInExport ?? settings.referenceInExport ?? false) ?? false} onChange={(referenceInExport) => setReference({ referenceInExport })} /></Section><Section title={tUi("全景背景")}><div className="rounded-md border border-dashed border-white/[0.08] bg-white/[0.025] px-3 py-2 text-[9px] text-zinc-600">{tUi("请从左侧全景图入口连接图源")}</div><label className="block"><span className="mb-1.5 block text-[10px] text-zinc-500">{tUi("天空颜色")}</span><input type="color" value={settings.skyColor} onChange={(e) => onUpdateSettings({ skyColor: e.target.value })} /></label></Section><Section title={tUi("全景球")}><RangeControl label={tUi("水平旋转")} value={settings.panoramaRotation} min={-180} max={180} step={1} onChange={(panoramaRotation) => onUpdateSettings({ panoramaRotation })} /><RangeControl label={tUi("球形半径")} value={settings.panoramaRadius} min={10} max={100} step={1} onChange={(panoramaRadius) => onUpdateSettings({ panoramaRadius })} /></Section><div className="divide-y divide-white/[0.055] border-b border-white/[0.055] px-4"><ToggleRow label={tUi("角色标签")} checked={settings.showLabels} onChange={(showLabels) => onUpdateSettings({ showLabels })} /><ToggleRow label={tUi("构图辅助线")} checked={(settings.compositionGuides ?? 'off') !== 'off'} onChange={(on) => onUpdateSettings({ compositionGuides: on ? 'thirds' : 'off' })} /><ToggleRow label={tUi("机位锁定编辑")} checked={settings.lockCameraToView ?? false} onChange={(lockCameraToView) => onUpdateSettings({ lockCameraToView })} /><ToggleRow label={tUi("网格吸附")} checked={settings.gridSnap} onChange={(gridSnap) => onUpdateSettings({ gridSnap })} /><ToggleRow label={tUi("网格")} checked={settings.showGrid !== false} onChange={(showGrid) => onUpdateSettings({ showGrid })} /><ToggleRow label={tUi("高斯地面吸附")} checked={settings.gaussianGroundSnap} onChange={(gaussianGroundSnap) => onUpdateSettings({ gaussianGroundSnap })} /><ToggleRow label={tUi("地面")} checked={settings.showGround} onChange={(showGround) => onUpdateSettings({ showGround })} /><ToggleRow label={tUi("精简人体")} checked={settings.exportAbstractCharacters === true} onChange={(exportAbstractCharacters) => onUpdateSettings({ exportAbstractCharacters })} /></div><Section title={tUi("地面")}><RangeControl label={tUi("透明度")} value={settings.opacity} min={0} max={1} step={0.05} display={settings.opacity.toFixed(2)} onChange={(opacity) => onUpdateSettings({ opacity })} /><RangeControl label={tUi("高度")} value={settings.groundHeight} min={-5} max={5} step={0.1} display={settings.groundHeight.toFixed(1)} onChange={(groundHeight) => onUpdateSettings({ groundHeight })} /></Section></>}
    </div>{selectedObject && <button onClick={() => onUpdateObject(selectedObject.id, { rotation: [0, 0, 0] })} className="m-3 flex h-8 items-center justify-center gap-1.5 rounded-md border border-white/[0.07] bg-white/[0.035] text-[10px] text-zinc-500 hover:text-zinc-200"><RotateCcw size={12} />{tUi(" 重置对象旋转")}</button>}<input ref={referenceInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => { readReference(event.target.files?.[0]); event.currentTarget.value = ''; }} /></>}</aside>;
});

PropertiesPanel.displayName = 'PropertiesPanel';
