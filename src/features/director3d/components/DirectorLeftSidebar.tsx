import React, { memo, useRef, useState } from 'react';
import {
    Aperture,
    AppWindow,
    Armchair,
    Box,
    Building2,
    Camera,
    CarFront,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    DoorOpen,
    Flower2,
    Image,
    Images,
    Landmark,
    Layers3,
    Lightbulb,
    Route,
    Sofa,
    Spline,
    Table2,
    TreePine,
    Upload,
    UserRoundPlus,
} from 'lucide-react';
import { ASPECT_PRESETS, CAMERA_PRESETS, CHARACTER_PRESETS, PROP_PRESETS } from '../director3dPresets';
import { CAMERA_MOVE_PRESETS } from '../cameraMovePresets';
import { getPropModelsByKind } from '../propCatalog';
import type { AspectRatio, CameraMoveDirection, CameraMoveKind, CameraObject, CameraPathMode, CharacterObject, GeometryKind, LightKind, PropKind, SceneObject } from '../types';
import { SceneTree } from './SceneTree';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type PanelId = 'scene' | 'character' | 'camera' | 'move' | 'panorama' | 'aspect' | 'prop' | 'light';

interface DirectorLeftSidebarProps {
    objects: SceneObject[];
    selectedId: string | null;
    aspectRatio: AspectRatio;
    panoramaImageUrl?: string;
    onSelect: (id: string | null) => void;
    onRename: (id: string, name: string) => void;
    onToggleVisible: (id: string) => void;
    onToggleLocked: (id: string) => void;
    onDuplicate: (id: string) => void;
    onDelete: (id: string) => void;
    onIsolate?: (id: string) => void;
    onAddCharacter: (patch?: Partial<CharacterObject>) => void;
    onAddCrowd: (rows?: number, columns?: number, spacing?: number) => void;
    onAddGeometry: (kind: GeometryKind) => void;
    onAddProp: (kind: PropKind, modelId?: string) => void;
    onAddLight: (kind: LightKind) => void;
    onImportCharacterFbx: (file: File) => void;
    onAddCamera: (patch?: Partial<CameraObject>) => void;
    onAspectRatioChange: (ratio: AspectRatio) => void;
    onPanoramaChange: (imageUrl?: string) => void;
    onApplyCameraMove?: (kind: CameraMoveKind, direction?: CameraMoveDirection) => void;
    onStartCustomPath?: (mode: CameraPathMode) => void;
}

const panelNames: Record<PanelId, string> = {
    scene: '场景',
    character: '添加角色',
    camera: '添加机位',
    move: '运镜',
    panorama: '全景图',
    aspect: '选择画幅比例',
    prop: '场景道具',
    light: '灯光',
};

const PROP_ICONS = {
    chair: Armchair,
    table: Table2,
    sofa: Sofa,
    arch: Landmark,
    stairs: Layers3,
    door: DoorOpen,
    window: AppWindow,
    tree: TreePine,
    car: CarFront,
    plant: Flower2,
    building: Building2,
    road: Route,
} as const;

const toolClass = (active: boolean) => `director-rail-button${active ? ' is-active' : ''}`;

export const DirectorLeftSidebar = memo<DirectorLeftSidebarProps>((props) => {
    useUiLanguage();
    const [panel, setPanel] = useState<PanelId>('scene');
    const [collapsed, setCollapsed] = useState(true);
    const panoramaInputRef = useRef<HTMLInputElement>(null);
    const fbxInputRef = useRef<HTMLInputElement>(null);
    const [geometryOpen, setGeometryOpen] = useState(false);
    const [crowdOpen, setCrowdOpen] = useState(false);
    const [crowdRows, setCrowdRows] = useState(3);
    const [crowdColumns, setCrowdColumns] = useState(3);
    const [crowdSpacing, setCrowdSpacing] = useState(1.2);
    const [propCategory, setPropCategory] = useState<PropKind | null>(null);
    const [moveDirection, setMoveDirection] = useState<CameraMoveDirection>('clockwise');

    const selectPanel = (next: PanelId) => {
        setPanel(next);
        setCollapsed(false);
        if (next !== 'prop') setPropCategory(null);
    };

    const readPanorama = (file?: File) => {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => props.onPanoramaChange(typeof reader.result === 'string' ? reader.result : undefined);
        reader.readAsDataURL(file);
    };

    const panelContent = () => {
        if (panel === 'scene') {
            return (
                <SceneTree
                    objects={props.objects}
                    selectedId={props.selectedId}
                    onSelect={props.onSelect}
                    onRename={props.onRename}
                    onToggleVisible={props.onToggleVisible}
                    onToggleLocked={props.onToggleLocked}
                    onDuplicate={props.onDuplicate}
                    onDelete={props.onDelete}
                    onIsolate={props.onIsolate}
                />
            );
        }
        if (panel === 'character') {
            const characterRows = CHARACTER_PRESETS.filter((preset) => preset.kind !== 'geometry');
            const geometries: Array<{ kind: GeometryKind; label: string }> = [
                { kind: 'box', label: '立方体' }, { kind: 'sphere', label: '球体' }, { kind: 'cylinder', label: '圆柱体' },
                { kind: 'ring', label: '环状体' }, { kind: 'cone', label: '圆锥' }, { kind: 'prism', label: '棱锥' },
            ];
            return (
                <div className="min-h-0 flex-1 overflow-y-auto py-3 [scrollbar-width:thin]">
                    <div className="px-4 pb-2 text-[12px] font-semibold text-zinc-100">{tUi("添加角色")}</div>
                    <div className="space-y-0.5 px-2">
                        {characterRows.map((preset) => (
                            <button key={preset.id} onClick={() => {
                                if (preset.kind === 'upload') { fbxInputRef.current?.click(); return; }
                                if (preset.kind === 'crowd') setCrowdOpen(true);
                                else props.onAddCharacter(preset.patch);
                            }} className="flex h-8 w-full items-center gap-2 rounded-md px-3 text-left text-[11px] text-zinc-200 hover:bg-white/[0.055]">
                                {preset.kind === 'upload' ? <Upload size={13} /> : preset.kind === 'crowd' ? <Layers3 size={13} /> : <UserRoundPlus size={13} />}
                                <span className="flex-1">{tUi(preset.label)}</span>{preset.kind === 'crowd' && <ChevronRight size={12} className="text-zinc-600" />}
                            </button>
                        ))}
                        <div className="my-1 h-px bg-white/[0.05]" />
                        <button onClick={() => setGeometryOpen((value) => !value)} className="flex h-8 w-full items-center gap-2 rounded-md bg-white/[0.055] px-3 text-left text-[11px] font-medium text-zinc-100 hover:bg-white/[0.08]"><Box size={13} />{tUi("几何模型")}{geometryOpen ? <ChevronDown size={12} className="ml-auto text-zinc-400" /> : <ChevronRight size={12} className="ml-auto text-zinc-500" />}</button>
                        {geometryOpen && <div className="ml-3 border-l border-white/[0.06] pl-1">{geometries.map((item) => <button key={item.kind} onClick={() => props.onAddGeometry(item.kind)} className="flex h-8 w-full items-center gap-2 rounded-md px-3 text-left text-[11px] text-zinc-200 hover:bg-white/[0.055]"><Layers3 size={13} />{tUi(item.label)}</button>)}</div>}
                    </div>
                </div>
            );
        }
        if (panel === 'camera') {
            return (
                <div className="min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-width:thin]">
                    <div className="mb-3 text-[12px] font-semibold text-zinc-100">{tUi("添加机位")}</div>
                    <div className="grid grid-cols-2 gap-2">
                        {CAMERA_PRESETS.map((preset) => (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => props.onAddCamera({ name: `机位 ${props.objects.filter((item) => item.kind === 'camera').length + 1}`, ...preset.patch })}
                                className="group flex h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.09] bg-[#1c1c1c] text-center transition hover:border-cyan-400/40 hover:bg-[#252525]"
                            >
                                <Camera size={19} className="text-zinc-200 transition group-hover:text-cyan-300" strokeWidth={1.7} />
                                <span className="block truncate px-2 text-[10px] font-medium text-zinc-100">{tUi(preset.label)}</span>
                            </button>
                        ))}
                    </div>
                </div>
            );
        }
        if (panel === 'move') {
            const directions: Array<{ id: CameraMoveDirection; label: string }> = [
                { id: 'clockwise', label: '顺时针' },
                { id: 'counterclockwise', label: '逆时针' },
                { id: 'left', label: '向左' },
                { id: 'right', label: '向右' },
            ];
            const customs: Array<{ id: CameraPathMode; label: string; hint: string }> = [
                { id: 'free', label: '自由运镜', hint: '先画注视点，再画机位' },
                { id: 'fixed_camera', label: '固定机位', hint: '机位不动，注视点沿路径' },
                { id: 'fixed_target', label: '固定注视点', hint: '注视点不动，机位沿路径' },
            ];
            return (
                <div className="min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-width:thin]">
                    <div className="mb-3 text-[12px] font-semibold text-zinc-100">{tUi("运镜预设")}</div>
                    <div className="mb-3 flex flex-wrap gap-1">
                        {directions.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setMoveDirection(item.id)}
                                className={`h-6 rounded-md px-2 text-[10px] ${moveDirection === item.id ? 'bg-cyan-400/15 text-cyan-200' : 'bg-white/[0.05] text-zinc-400 hover:text-zinc-100'}`}
                            >
                                {tUi(item.label)}
                            </button>
                        ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        {CAMERA_MOVE_PRESETS.map((preset) => (
                            <button
                                key={preset.kind}
                                type="button"
                                onClick={() => props.onApplyCameraMove?.(preset.kind, moveDirection)}
                                className="flex h-[72px] flex-col items-center justify-center gap-1 rounded-xl border border-white/[0.09] bg-[#1c1c1c] text-center transition hover:border-cyan-400/40 hover:bg-[#252525]"
                            >
                                <Spline size={17} className="text-zinc-300" />
                                <span className="text-[10px] font-medium text-zinc-100">{tUi(preset.label)}</span>
                                <span className="px-2 text-[9px] text-zinc-500">{preset.hint}</span>
                            </button>
                        ))}
                    </div>
                    <div className="mt-4 mb-2 text-[12px] font-semibold text-zinc-100">{tUi("自定义运镜")}</div>
                    <div className="space-y-1.5">
                        {customs.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => props.onStartCustomPath?.(item.id)}
                                className="flex w-full flex-col items-start rounded-lg border border-white/[0.07] bg-[#1c1c1c] px-3 py-2 text-left hover:border-cyan-400/35"
                            >
                                <span className="text-[11px] text-zinc-100">{tUi(item.label)}</span>
                                <span className="text-[9px] text-zinc-500">{item.hint}</span>
                            </button>
                        ))}
                    </div>
                </div>
            );
        }
        if (panel === 'panorama') {
            return (
                <div className="p-3">
                    <div className="mb-3 text-[12px] font-semibold text-zinc-100">{tUi("全景图")}</div>
                    <div className="mb-3 grid grid-cols-2 gap-1.5">
                        {[
                            ['本地上传', Upload],
                            ['历史记录', Images],
                        ].map(([label, Icon]) => (
                            <button
                                key={String(label)}
                                onClick={() => label === '本地上传' ? panoramaInputRef.current?.click() : undefined}
                                className="flex h-16 flex-col items-center justify-center gap-1.5 rounded-md border border-white/[0.055] bg-[#242424] text-[9px] text-zinc-400 transition hover:border-cyan-400/30 hover:text-zinc-100"
                            >
                                <Icon size={17} />{String(label)}
                            </button>
                        ))}
                    </div>
                    <button
                        onClick={() => panoramaInputRef.current?.click()}
                        className="grid h-28 w-full place-items-center overflow-hidden rounded-lg border border-dashed border-white/10 bg-[#181818] text-[10px] text-zinc-500 hover:border-cyan-400/30"
                        style={props.panoramaImageUrl ? { backgroundImage: `url(${props.panoramaImageUrl})`, backgroundPosition: 'center', backgroundSize: 'cover' } : undefined}
                    >
                        {props.panoramaImageUrl ? <span className="rounded bg-black/65 px-2 py-1 text-zinc-200">{tUi("更换全景图")}</span> : tUi("点击上传 2:1 全景图")}
                    </button>
                    {props.panoramaImageUrl && <button onClick={() => props.onPanoramaChange(undefined)} className="mt-2 w-full rounded-md bg-white/[0.055] py-1.5 text-[10px] text-zinc-400 hover:text-zinc-100">{tUi("移除全景图")}</button>}
                </div>
            );
        }
        if (panel === 'light') {
            const lights: Array<{ kind: LightKind; label: string; hint: string }> = [
                { kind: 'directional', label: '方向光', hint: '平行主光' },
                { kind: 'point', label: '点光', hint: '向四周照射' },
                { kind: 'spot', label: '聚光灯', hint: '锥形照射' },
            ];
            return (
                <div className="min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-width:thin]">
                    <div className="mb-3 text-[12px] font-semibold text-zinc-100">{tUi("添加灯光")}</div>
                    <div className="grid grid-cols-1 gap-2">
                        {lights.map((item) => (
                            <button
                                key={item.kind}
                                type="button"
                                onClick={() => props.onAddLight(item.kind)}
                                className="flex h-16 flex-col items-start justify-center gap-0.5 rounded-xl border border-white/[0.09] bg-[#1c1c1c] px-3 text-left transition hover:border-cyan-400/40 hover:bg-[#252525]"
                            >
                                <span className="flex items-center gap-2 text-[11px] font-medium text-zinc-100"><Lightbulb size={15} className="text-[#ffd27f]" />{tUi(item.label)}</span>
                                <span className="text-[9px] text-zinc-500">{item.hint}</span>
                            </button>
                        ))}
                    </div>
                </div>
            );
        }
        if (panel === 'prop') {
            const category = propCategory ? PROP_PRESETS.find((item) => item.kind === propCategory) : null;
            const models = propCategory ? getPropModelsByKind(propCategory) : [];
            const CategoryIcon = category ? PROP_ICONS[category.kind] : Armchair;
            return (
                <div className="min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.18)_transparent] [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/20 hover:[&::-webkit-scrollbar-thumb]:bg-white/35">
                    {category ? (
                        <>
                            <button
                                type="button"
                                onClick={() => setPropCategory(null)}
                                className="mb-3 flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100"
                            >
                                <ChevronLeft size={14} />
                                {tUi("返回分类")}</button>
                            <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-zinc-100">
                                <CategoryIcon size={14} className="text-zinc-400" />
                                {tUi(category.label)}
                                <span className="font-normal text-zinc-500">{models.length}{tUi(" 个白模")}</span>
                            </div>
                            <div className="space-y-0.5">
                                <button
                                    type="button"
                                    onClick={() => props.onAddProp(category.kind)}
                                    className="flex h-8 w-full items-center gap-2 rounded-md px-3 text-left text-[11px] text-zinc-300 hover:bg-white/[0.055] hover:text-zinc-100"
                                >
                                    <Box size={13} className="text-zinc-500" />
                                    {tUi("简易")}{tUi(category.label)}
                                </button>
                                {models.map((model) => (
                                    <button
                                        key={model.id}
                                        type="button"
                                        onClick={() => props.onAddProp(category.kind, model.id)}
                                        className="flex h-8 w-full items-center gap-2 rounded-md px-3 text-left text-[11px] text-zinc-200 hover:bg-white/[0.055]"
                                    >
                                        <CategoryIcon size={13} className="text-zinc-500" />
                                        <span className="flex-1 truncate">{model.label}</span>
                                    </button>
                                ))}
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="mb-3 text-[12px] font-semibold text-zinc-100">{tUi("场景道具")}</div>
                            <div className="grid grid-cols-2 gap-2">
                                {PROP_PRESETS.map((preset) => {
                                    const Icon = PROP_ICONS[preset.kind];
                                    const count = getPropModelsByKind(preset.kind).length;
                                    return (
                                        <button
                                            key={preset.kind}
                                            type="button"
                                            onClick={() => setPropCategory(preset.kind)}
                                            className="flex h-16 flex-col items-center justify-center gap-1.5 rounded-md border border-white/[0.055] bg-[#242424] text-[10px] text-zinc-300 transition hover:border-cyan-400/30 hover:text-zinc-100"
                                        >
                                            <Icon size={18} className="text-zinc-400" />
                                            {tUi(preset.label)}
                                            <span className="text-[9px] text-zinc-500">{count}{tUi(" 个白模")}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </div>
            );
        }
        return (
            <div className="p-3">
                <div className="mb-3 text-[12px] font-semibold text-zinc-100">{tUi("选择画幅比例")}</div>
                <div className="grid grid-cols-2 gap-2">
                    {ASPECT_PRESETS.map((preset) => {
                        const active = props.aspectRatio === preset.value;
                        return (
                            <button
                                key={preset.value}
                                onClick={() => props.onAspectRatioChange(preset.value)}
                                className={`flex h-16 flex-col items-center justify-center gap-1.5 rounded-md border text-[10px] transition ${active ? 'border-cyan-400/50 bg-cyan-400/10 text-cyan-200' : 'border-white/[0.055] bg-[#242424] text-zinc-400 hover:border-white/15 hover:text-zinc-100'}`}
                            >
                                <span className="grid h-7 w-11 place-items-center"><span className="block border border-current" style={{ aspectRatio: preset.value === 'auto' ? '16 / 10' : preset.value.replace(':', ' / '), width: preset.value === '9:16' ? 16 : preset.value === '3:4' ? 22 : 38, maxHeight: 26 }} /></span>
                                {tUi(preset.label)}
                            </button>
                        );
                    })}
                </div>
            </div>
        );
    };

    return (
        <aside data-director-sidebar="left" data-collapsed={collapsed} className={`director-sidebar relative z-30 flex h-full shrink-0 border-r border-white/[0.055] bg-[#191919] text-zinc-300 ${collapsed ? 'w-11' : 'w-[264px]'}`}>
            <input ref={panoramaInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => { readPanorama(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            <input ref={fbxInputRef} type="file" accept=".fbx,model/fbx" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) props.onImportCharacterFbx(file); event.currentTarget.value = ''; }} />
            <div className={`director-rail ${collapsed ? '' : 'border-r border-white/[0.05]'}`}>
                <div className="director-rail-header">
                    <button type="button" className="director-rail-button" onClick={() => setCollapsed((value) => !value)} aria-expanded={!collapsed} title={collapsed ? tUi("展开") : tUi("收起")}>
                        {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
                    </button>
                </div>
                <nav className="director-rail-nav">
                    <button className={toolClass(panel === 'scene')} onClick={() => selectPanel('scene')} title={tUi("场景")}><Layers3 size={17} /></button>
                    <button className={toolClass(panel === 'character')} onClick={() => selectPanel('character')} title={tUi("添加角色")}><UserRoundPlus size={17} /></button>
                    <button className={toolClass(panel === 'camera')} onClick={() => selectPanel('camera')} title={tUi("添加机位")}><Camera size={17} /></button>
                    <button className={toolClass(panel === 'move')} onClick={() => selectPanel('move')} title={tUi("运镜")}><Spline size={17} /></button>
                    <button className={toolClass(panel === 'panorama')} onClick={() => selectPanel('panorama')} title={tUi("全景图")}><Image size={17} /></button>
                    <button className={toolClass(panel === 'aspect')} onClick={() => selectPanel('aspect')} title={tUi("选择画幅比例")}><Aperture size={17} /></button>
                    <button className={toolClass(panel === 'prop')} onClick={() => selectPanel('prop')} title={tUi("场景道具")}><Armchair size={17} /></button>
                    <button className={toolClass(panel === 'light')} onClick={() => selectPanel('light')} title={tUi("灯光")}><Lightbulb size={17} /></button>
                </nav>
            </div>
            {!collapsed && (
                <div className="flex min-w-0 flex-1 flex-col">
                    <div className="director-panel-header">
                        <span>{tUi("3D导演台")}</span>
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col" aria-label={tUi(panelNames[panel])}>{panelContent()}</div>
                </div>
            )}
            {crowdOpen && <div className="fixed inset-0 z-[10050] bg-black/20" onPointerDown={() => setCrowdOpen(false)}>
                <div className="absolute left-[248px] top-[52%] w-[220px] -translate-y-1/2 rounded-xl border border-white/10 bg-[#242424] p-3 shadow-2xl" onPointerDown={(event) => event.stopPropagation()}>
                    <div className="mb-3 flex items-center justify-between text-[12px] font-semibold text-zinc-100"><span>{tUi("添加群众阵列")}</span><span className="font-normal text-zinc-500">{tUi("共")}{crowdRows * crowdColumns}{tUi("人")}</span></div>
                    <div className="grid grid-cols-2 gap-2">
                        <label className="text-[10px] text-zinc-500">{tUi("行数")}<input type="number" min={1} max={10} value={crowdRows} onChange={(event) => setCrowdRows(Math.max(1, Math.min(10, Number(event.target.value) || 1)))} className="mt-1 h-8 w-full rounded-md border border-white/[0.08] bg-[#363636] px-2 text-[11px] text-zinc-100 outline-none" /></label>
                        <label className="text-[10px] text-zinc-500">{tUi("列数")}<input type="number" min={1} max={10} value={crowdColumns} onChange={(event) => setCrowdColumns(Math.max(1, Math.min(10, Number(event.target.value) || 1)))} className="mt-1 h-8 w-full rounded-md border border-white/[0.08] bg-[#363636] px-2 text-[11px] text-zinc-100 outline-none" /></label>
                    </div>
                    <label className="mt-2 block text-[10px] text-zinc-500">{tUi("间距")}<input type="number" min={0.4} max={5} step={0.1} value={crowdSpacing} onChange={(event) => setCrowdSpacing(Math.max(0.4, Math.min(5, Number(event.target.value) || 1.2)))} className="mt-1 h-8 w-full rounded-md border border-white/[0.08] bg-[#363636] px-2 text-[11px] text-zinc-100 outline-none" /></label>
                    <div className="mt-3 flex justify-end gap-2"><button onClick={() => setCrowdOpen(false)} className="h-8 rounded-md px-3 text-[10px] text-zinc-400 hover:bg-white/[0.05]">{tUi("取消")}</button><button onClick={() => { props.onAddCrowd(crowdRows, crowdColumns, crowdSpacing); setCrowdOpen(false); }} className="flex h-8 items-center gap-1 rounded-md bg-zinc-100 px-3 text-[10px] font-medium text-zinc-900"><Check size={12} />{tUi("添加")}</button></div>
                </div>
            </div>}
        </aside>
    );
});

DirectorLeftSidebar.displayName = 'DirectorLeftSidebar';
