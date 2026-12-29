import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { CLAY_TONE_LABELS, CLAY_TONES, clayToneColor, clayToneFromColor, type ClayTone } from '../../director3d/clayTone';
import { POSE_PRESET_LABELS, POSE_PRESETS, poseAdjustForPreset } from '../../director3d/posePresets';
import type { CameraObject, CharacterObject, LightObject, PosePreset, SceneObject, Vec3 } from '../../director3d/types';
import { tUi } from '../../../i18n/uiLanguage';

type Update = (patch: Partial<SceneObject>, transient?: boolean) => void;

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

/** 数值框：输入时只改草稿，回车 / 失焦才提交，Esc 还原。 */
function NumField({ label, value, digits = 2, min, max, onCommit }: { label: string; value: number; digits?: number; min?: number; max?: number; onCommit: (value: number) => void }) {
    const [draft, setDraft] = useState(String(round(value, digits)));
    const [focused, setFocused] = useState(false);
    useEffect(() => { if (!focused) setDraft(String(round(value, digits))); }, [value, digits, focused]);
    const commit = () => {
        const next = Number(draft);
        if (!Number.isFinite(next)) { setDraft(String(round(value, digits))); return; }
        const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next));
        if (Math.abs(clamped - value) > 1e-6) onCommit(clamped);
        setDraft(String(round(clamped, digits)));
    };
    return (
        <label className="previs-num">
            <span>{label}</span>
            <input inputMode="decimal" value={draft} onFocus={e => { setFocused(true); e.currentTarget.select(); }}
                onChange={e => setDraft(e.target.value)}
                onBlur={() => { setFocused(false); commit(); }}
                onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') { setDraft(String(round(value, digits))); e.currentTarget.blur(); }
                }} />
        </label>
    );
}

function VecRow({ label, value, digits, onChange }: { label: string; value: Vec3; digits?: number; onChange: (value: Vec3) => void }) {
    return (
        <div className="previs-prop-group">
            <div className="previs-prop-label">{label}</div>
            <div className="previs-vec">
                {(['x', 'y', 'z'] as const).map((axis, i) => (
                    <NumField key={axis} label={axis} value={value[i] ?? 0} digits={digits}
                        onCommit={next => { const copy = [...value] as Vec3; copy[i] = next; onChange(copy); }} />
                ))}
            </div>
        </div>
    );
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number, transient: boolean) => void }) {
    return (
        <div className="previs-prop-group">
            <div className="previs-prop-label">{label}</div>
            <div className="previs-slider-row">
                <input type="range" min={min} max={max} step={step} value={value}
                    onChange={e => onChange(Number(e.target.value), true)}
                    onPointerUp={e => onChange(Number((e.target as HTMLInputElement).value), false)}
                    onKeyUp={e => onChange(Number((e.target as HTMLInputElement).value), false)} />
                <NumField label="" value={value} digits={step < 1 ? 2 : 0} min={min} max={max} onCommit={next => onChange(next, false)} />
            </div>
        </div>
    );
}

function NameField({ object, onUpdate }: { object: SceneObject; onUpdate: Update }) {
    const [draft, setDraft] = useState(object.name);
    useEffect(() => setDraft(object.name), [object.id, object.name]);
    const commit = () => { const next = draft.trim(); if (next && next !== object.name) onUpdate({ name: next.slice(0, 40) }); else setDraft(object.name); };
    return (
        <input className="previs-prop-name" value={draft} aria-label={tUi('名称')} maxLength={40}
            onChange={e => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(object.name); e.currentTarget.blur(); } }} />
    );
}

function ColorRow({ value, onChange }: { value: string; onChange: (color: string, transient: boolean) => void }) {
    return (
        <div className="previs-prop-group previs-prop-inline">
            <div className="previs-prop-label">{tUi('颜色')}</div>
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#d4d4d4'}
                onInput={e => onChange(e.currentTarget.value, true)} onChange={e => onChange(e.currentTarget.value, false)} />
        </div>
    );
}

/** 白模分档：道具 / 几何体不再选颜色，只选 4 档灰里的一档。 */
function ToneRow({ value, onChange }: { value: ClayTone; onChange: (tone: ClayTone) => void }) {
    return (
        <div className="previs-prop-group">
            <div className="previs-prop-label">{tUi('白模明暗')}</div>
            <div className="previs-tone-row" role="radiogroup" aria-label={tUi('白模明暗')}>
                {CLAY_TONES.map(tone => (
                    <button key={tone} type="button" role="radio" aria-checked={tone === value} className={tone === value ? 'is-active' : ''}
                        title={tUi(CLAY_TONE_LABELS[tone])} onClick={() => onChange(tone)}>
                        <i style={{ background: `#${clayToneColor(tone).getHexString()}` }} />
                        <span>{tUi(CLAY_TONE_LABELS[tone])}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}

const toneOf = (object: SceneObject): ClayTone | null => {
    if (object.kind === 'prop') return object.clayTone ?? 'body';
    if (object.kind === 'geometry') return object.clayTone ?? clayToneFromColor(object.color);
    return null;
};

const scaleOf = (object: SceneObject): Vec3 | null => 'scale' in object && Array.isArray(object.scale) ? object.scale as Vec3 : null;

function CameraFields({ camera, objects, previewRef, aspect, onUpdate }: { camera: CameraObject; objects: SceneObject[]; previewRef: React.RefObject<HTMLCanvasElement | null>; aspect: number; onUpdate: Update }) {
    const targets = objects.filter(o => o.kind === 'character' || o.kind === 'prop' || o.kind === 'geometry');
    const mode = camera.lookAtMode === 'target' && camera.lookAtTargetId ? camera.lookAtTargetId : camera.lookAtMode === 'rotation' ? 'rotation' : 'coordinate';
    return (
        <>
            <VecRow label={tUi('位置')} value={camera.position} onChange={position => onUpdate({ position })} />
            <div className="previs-prop-group">
                <div className="previs-prop-label">{tUi('朝向方式')}</div>
                <select className="previs-prop-select" value={mode} onChange={e => {
                    const next = e.target.value;
                    onUpdate(next === 'coordinate' || next === 'rotation'
                        ? { lookAtMode: next, lookAtTargetId: null } as Partial<SceneObject>
                        : { lookAtMode: 'target', lookAtTargetId: next } as Partial<SceneObject>);
                }}>
                    <option value="coordinate">{tUi('自定义转向')}</option>
                    <option value="rotation">{tUi('手动旋转')}</option>
                    {targets.length ? <optgroup label={tUi('注视对象')}>{targets.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</optgroup> : null}
                </select>
            </div>
            {mode === 'rotation'
                ? <VecRow label={tUi('旋转')} value={camera.rotation} digits={1} onChange={rotation => onUpdate({ rotation })} />
                : mode === 'coordinate' ? <VecRow label={tUi('起始注视点')} value={camera.lookAt} onChange={lookAt => onUpdate({ lookAt } as Partial<SceneObject>)} /> : null}
            <Slider label={tUi('视野角度 (FOV)')} value={camera.fov} min={10} max={120} step={1} onChange={(fov, transient) => onUpdate({ fov } as Partial<SceneObject>, transient)} />
            <div className="previs-prop-preview" style={{ aspectRatio: String(aspect) }}>
                <canvas ref={previewRef as React.RefObject<HTMLCanvasElement>} />
            </div>
        </>
    );
}

function CharacterFields({ character, onUpdate }: { character: CharacterObject; onUpdate: Update }) {
    return (
        <>
            <VecRow label={tUi('位置')} value={character.position} onChange={position => onUpdate({ position })} />
            <Slider label={tUi('朝向')} value={round(character.rotation[1] ?? 0, 0)} min={-180} max={180} step={1}
                onChange={(yaw, transient) => onUpdate({ rotation: [character.rotation[0], yaw, character.rotation[2]] }, transient)} />
            <Slider label={tUi('身高缩放')} value={character.scale[1] ?? 1} min={0.3} max={2} step={0.05}
                onChange={(k, transient) => onUpdate({ scale: [k, k, k] } as Partial<SceneObject>, transient)} />
            <div className="previs-prop-group">
                <div className="previs-prop-label">{tUi('姿势')}</div>
                <div className="previs-pose-grid">
                    {POSE_PRESETS.map((pose: PosePreset) => (
                        <button key={pose} type="button" aria-pressed={character.pose === pose}
                            onClick={() => onUpdate({ pose, poseAdjust: poseAdjustForPreset(pose) } as Partial<SceneObject>)}>{tUi(POSE_PRESET_LABELS[pose])}</button>
                    ))}
                </div>
            </div>
            <ColorRow value={character.color} onChange={(color, transient) => onUpdate({ color }, transient)} />
        </>
    );
}

function LightFields({ light, onUpdate }: { light: LightObject; onUpdate: Update }) {
    return (
        <>
            <VecRow label={tUi('位置')} value={light.position} onChange={position => onUpdate({ position })} />
            <Slider label={tUi('强度')} value={light.intensity} min={0} max={10} step={0.1} onChange={(intensity, transient) => onUpdate({ intensity } as Partial<SceneObject>, transient)} />
            <ColorRow value={light.color} onChange={(color, transient) => onUpdate({ color }, transient)} />
        </>
    );
}

function BodyFields({ object, onUpdate }: { object: SceneObject; onUpdate: Update }) {
    const scale = scaleOf(object);
    const tone = toneOf(object);
    return (
        <>
            <VecRow label={tUi('位置')} value={object.position} onChange={position => onUpdate({ position })} />
            <VecRow label={tUi('旋转')} value={object.rotation} digits={1} onChange={rotation => onUpdate({ rotation })} />
            {scale ? <VecRow label={tUi('缩放')} value={scale} onChange={next => onUpdate({ scale: next } as Partial<SceneObject>)} /> : null}
            {tone ? <ToneRow value={tone} onChange={clayTone => onUpdate({ clayTone } as Partial<SceneObject>)} />
                : <ColorRow value={object.color} onChange={(color, transient) => onUpdate({ color }, transient)} />}
        </>
    );
}

const KIND_LABEL: Record<SceneObject['kind'], string> = { camera: '机位', character: '角色', crowd: '人群', prop: '道具', geometry: '几何体', light: '灯光' };

interface Props {
    object: SceneObject;
    objects: SceneObject[];
    top: number;
    aspect: number;
    previewRef: React.RefObject<HTMLCanvasElement | null>;
    onUpdate: (id: string, patch: Partial<SceneObject>, transient?: boolean) => void;
    onClose: () => void;
}

/** 左侧属性面板：选中物体的名称、变换与专属参数；机位带实时取景预览。 */
export function PrevisPropertyPanel({ object, objects, top, aspect, previewRef, onUpdate, onClose }: Props) {
    const update: Update = (patch, transient) => onUpdate(object.id, patch, transient);
    return (
        <div className="previs-stage-panel previs-prop-panel" style={{ left: 16, top, height: object.kind === 'camera' ? 480 : 400 }}
            role="dialog" aria-label={tUi(KIND_LABEL[object.kind])} onPointerDown={e => e.stopPropagation()}>
            <div className="previs-stage-panel-head">
                <div className="previs-stage-panel-title">{tUi(KIND_LABEL[object.kind])}</div>
                <button type="button" className="previs-icon-btn" onClick={onClose} aria-label={tUi('关闭')}><X size={16} strokeWidth={1.25} /></button>
            </div>
            <div className="previs-prop-body">
                <NameField object={object} onUpdate={update} />
                {object.locked ? <div className="previs-prop-note">{tUi('已锁定，在场景大纲里解锁后才能编辑')}</div> : null}
                <fieldset disabled={object.locked} className="previs-prop-fields">
                    {object.kind === 'camera' ? <CameraFields camera={object} objects={objects} previewRef={previewRef} aspect={aspect} onUpdate={update} />
                        : object.kind === 'character' ? <CharacterFields character={object} onUpdate={update} />
                            : object.kind === 'light' ? <LightFields light={object} onUpdate={update} />
                                : <BodyFields object={object} onUpdate={update} />}
                </fieldset>
            </div>
        </div>
    );
}
