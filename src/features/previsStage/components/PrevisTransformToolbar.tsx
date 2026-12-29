import React from 'react';
import { Check, Maximize2, Move3d, Rotate3d, Route, Share2, X } from 'lucide-react';
import type { DirectorTool, TransformSpace } from '../../director3d/types';
import { tUi } from '../../../i18n/uiLanguage';

interface Props {
    tool: DirectorTool;
    space: TransformSpace;
    canScale: boolean;
    /** 机位编辑运镜路径，其他物体编辑移动路径 */
    pathLabel: string;
    pathEditing: boolean;
    pathHint?: string;
    canConfirmPath?: boolean;
    canAdvancePath?: boolean;
    bottom: number;
    onTool: (tool: DirectorTool) => void;
    onToggleSpace: () => void;
    onStartPath: () => void;
    onAdvancePath?: () => void;
    onConfirmPath: () => void;
    onCancelPath: () => void;
}

/** 选中物体时视口底部的变换条：移动 / 旋转 / 缩放 / 坐标系 / 编辑路径。 */
export function PrevisTransformToolbar({ tool, space, canScale, pathLabel, pathEditing, pathHint, canConfirmPath, canAdvancePath, bottom,
    onTool, onToggleSpace, onStartPath, onAdvancePath, onConfirmPath, onCancelPath }: Props) {
    if (pathEditing) {
        return (
            <div className="previs-transform-bar" style={{ bottom }} onPointerDown={e => e.stopPropagation()}>
                <span className="previs-transform-hint">{pathHint}</span>
                {onAdvancePath ? (
                    <button type="button" className="previs-transform-text" disabled={!canAdvancePath} onClick={onAdvancePath}>{tUi('下一步')}</button>
                ) : null}
                <button type="button" className="previs-transform-text is-primary" disabled={!canConfirmPath} onClick={onConfirmPath}><Check size={14} strokeWidth={1.5} />{tUi('确认写入')}</button>
                <button type="button" className="previs-icon-btn is-sm" onClick={onCancelPath} title={tUi('取消 (Esc)')} aria-label={tUi('取消')}><X size={14} strokeWidth={1.25} /></button>
            </div>
        );
    }
    const item = (value: DirectorTool, label: string, icon: React.ReactNode, disabled = false) => (
        <button type="button" className="previs-icon-btn" aria-pressed={tool === value} disabled={disabled}
            onClick={() => onTool(tool === value ? 'select' : value)} title={tUi(label)} aria-label={tUi(label)}>{icon}</button>
    );
    return (
        <div className="previs-transform-bar" style={{ bottom }} role="toolbar" aria-label={tUi('变换工具')} onPointerDown={e => e.stopPropagation()}>
            {item('move', '移动 (M)', <Move3d size={16} strokeWidth={1.25} />)}
            {item('rotate', '旋转 (R)', <Rotate3d size={16} strokeWidth={1.25} />)}
            {item('scale', '缩放', <Maximize2 size={15} strokeWidth={1.25} />, !canScale)}
            <span className="previs-stage-header-divider" aria-hidden />
            <button type="button" className="previs-icon-btn" aria-pressed={space === 'local'} onClick={onToggleSpace}
                title={space === 'local' ? tUi('局部坐标（点击切换为世界坐标）') : tUi('世界坐标（点击切换为局部坐标）')} aria-label={tUi('切换坐标系')}>
                <Share2 size={15} strokeWidth={1.25} />
            </button>
            <span className="previs-stage-header-divider" aria-hidden />
            <button type="button" className="previs-transform-text" onClick={onStartPath}><Route size={15} strokeWidth={1.25} />{tUi(pathLabel)}</button>
        </div>
    );
}
