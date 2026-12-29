import React, { useState } from 'react';
import { Box, Crosshair, Eye, EyeOff, Lightbulb, Lock, LockOpen, Plus, Trash2, User, Video, X } from 'lucide-react';
import type { CameraObject, SceneObject } from '../../director3d/types';
import { tUi } from '../../../i18n/uiLanguage';

type Tab = 'scene' | 'character' | 'camera';
const TABS: { id: Tab; label: string }[] = [{ id: 'scene', label: '场景物体' }, { id: 'character', label: '角色' }, { id: 'camera', label: '相机' }];

const tabOf = (object: SceneObject): Tab | null => {
    if (object.kind === 'camera') return 'camera';
    if (object.kind === 'character') return object.parentCrowdId ? null : 'character';
    if (object.kind === 'crowd') return 'character';
    return 'scene';
};

const iconOf = (object: SceneObject) => {
    if (object.kind === 'camera') return <Video size={14} strokeWidth={1} />;
    if (object.kind === 'character' || object.kind === 'crowd') return <User size={14} strokeWidth={1} />;
    if (object.kind === 'light') return <Lightbulb size={14} strokeWidth={1} />;
    return <Box size={14} strokeWidth={1} />;
};

interface Props {
    title: string;
    objects: SceneObject[];
    selectedId: string | null;
    fps: number;
    top: number;
    onSelect: (id: string) => void;
    onToggleVisible: (id: string) => void;
    onToggleLocked: (id: string) => void;
    onDelete: (id: string) => void;
    onFocus: (id: string) => void;
    onAdd: (tab: Tab) => void;
    onClose: () => void;
}

/** 场景大纲：挂在工具条下方的浮层，三个分段 Tab，行内 hover 出现锁 / 眼 / 删除 / 定位。 */
export function PrevisOutlinerPanel({ title, objects, selectedId, fps, top, onSelect, onToggleVisible, onToggleLocked, onDelete, onFocus, onAdd, onClose }: Props) {
    const [tab, setTab] = useState<Tab>('scene');
    const rows = objects.filter(o => tabOf(o) === tab);
    const addLabel = tab === 'camera' ? '添加机位' : tab === 'character' ? '添加角色' : '添加立方体';
    return (
        <div className="previs-stage-panel" style={{ left: 16, top, height: 'min(560px, calc(100% - ' + (top + 24) + 'px))' }}
            role="dialog" aria-label={tUi('场景大纲')} onPointerDown={e => e.stopPropagation()}>
            <div className="previs-stage-panel-head">
                <div className="previs-stage-panel-title">{title}</div>
                <button type="button" className="previs-icon-btn" onClick={() => onAdd(tab)} title={tUi(addLabel)} aria-label={tUi(addLabel)}><Plus size={16} strokeWidth={1.25} /></button>
                <button type="button" className="previs-icon-btn" onClick={onClose} aria-label={tUi('关闭片场面板')}><X size={16} strokeWidth={1.25} /></button>
            </div>
            <div className="previs-stage-panel-section">
                <div className="previs-tabs" role="tablist">
                    {TABS.map(item => (
                        <button key={item.id} type="button" role="tab" className="previs-tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>
                            {tUi(item.label)}
                        </button>
                    ))}
                </div>
            </div>
            <div className="previs-tree" role="tree" aria-label={tUi(TABS.find(t => t.id === tab)!.label)}>
                {rows.length === 0 ? <div className="previs-empty">{tUi('还没有内容，可以在右侧对话里描述想要的场景')}</div> : rows.map(object => {
                    const selected = object.id === selectedId;
                    const span = object.kind === 'camera' && typeof (object as CameraObject).outFrame === 'number'
                        ? `${((object.inFrame ?? 0) / fps).toFixed(1)}–${((object.outFrame as number) / fps).toFixed(1)}s` : '';
                    return (
                        <div key={object.id} role="treeitem" aria-selected={selected} tabIndex={0} className="previs-row" data-hidden={object.visible === false}
                            onClick={() => onSelect(object.id)} onDoubleClick={() => onFocus(object.id)}
                            onKeyDown={e => { if (e.key === 'Enter') onSelect(object.id); }}>
                            {object.kind === 'character' ? <i className="previs-row-swatch" style={{ background: object.color }} /> : iconOf(object)}
                            <span className="previs-row-label">{object.name}</span>
                            {span ? <span className="previs-row-meta">{span}</span> : null}
                            <span className="previs-row-actions" data-pinned={object.locked || object.visible === false}>
                                <button type="button" className="previs-icon-btn is-sm" onClick={e => { e.stopPropagation(); onToggleLocked(object.id); }} aria-label={tUi(object.locked ? '解锁' : '锁定')}>
                                    {object.locked ? <Lock size={12} strokeWidth={1} /> : <LockOpen size={12} strokeWidth={1} />}
                                </button>
                                <button type="button" className="previs-icon-btn is-sm" onClick={e => { e.stopPropagation(); onToggleVisible(object.id); }} aria-label={tUi(object.visible === false ? '显示' : '隐藏')}>
                                    {object.visible === false ? <EyeOff size={12} strokeWidth={1} /> : <Eye size={12} strokeWidth={1} />}
                                </button>
                                <button type="button" className="previs-icon-btn is-sm" data-danger onClick={e => { e.stopPropagation(); onDelete(object.id); }} aria-label={tUi('删除')}>
                                    <Trash2 size={12} strokeWidth={1} />
                                </button>
                                <button type="button" className="previs-icon-btn is-sm" onClick={e => { e.stopPropagation(); onFocus(object.id); }} aria-label={tUi('定位')}>
                                    <Crosshair size={12} strokeWidth={1} />
                                </button>
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
