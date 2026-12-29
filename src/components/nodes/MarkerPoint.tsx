import React, { useState, useRef, useEffect } from 'react';
import type { ImageMarker } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface MarkerPointProps {
    marker: ImageMarker;
    index: number;
    isDark: boolean;
    isEditable: boolean;
    isSelected?: boolean;
    imageWidth: number;
    imageHeight: number;
    onMove?: (x: number, y: number) => void;
    onDelete?: () => void;
    onEdit?: () => void;
    onClick?: () => void;
}

export const MarkerPoint: React.FC<MarkerPointProps> = ({
    marker,
    index,
    isDark,
    isEditable,
    isSelected = false,
    imageWidth,
    imageHeight,
    onMove,
    onDelete,
    onEdit,
    onClick,
}) => {
    useUiLanguage();
    const [isDragging, setIsDragging] = useState(false);
    const [showTooltip, setShowTooltip] = useState(false);
    const [hasMoved, setHasMoved] = useState(false); // 跟踪是否发生了拖动
    const markerRef = useRef<HTMLDivElement>(null);
    
    // 计算影响范围的像素半径
    const radiusInPixels = (marker.radius || 0.05) * Math.min(imageWidth, imageHeight);

    // 处理拖动
    const handleMouseDown = (e: React.MouseEvent) => {
        if (!isEditable || !onMove) return;
        
        e.stopPropagation();
        e.preventDefault();
        
        setIsDragging(true);
        setHasMoved(false); // 重置移动标记
        
        const startX = e.clientX;
        const startY = e.clientY;
        const startMarkerX = marker.x;
        const startMarkerY = marker.y;
        
        // 获取父容器（MarkerLayer）的尺寸
        const layerElement = markerRef.current?.parentElement;
        if (!layerElement) return;
        
        const layerRect = layerElement.getBoundingClientRect();

        const handleMouseMove = (moveEvent: MouseEvent) => {
            // 如果移动超过 3px，标记为已移动
            const moved = Math.abs(moveEvent.clientX - startX) > 3 || Math.abs(moveEvent.clientY - startY) > 3;
            if (moved) {
                setHasMoved(true);
            }
            
            // 计算像素偏移量，然后转换为百分比（0-100）
            const deltaX = ((moveEvent.clientX - startX) / layerRect.width) * 100;
            const deltaY = ((moveEvent.clientY - startY) / layerRect.height) * 100;
            
            const newX = Math.max(0, Math.min(100, startMarkerX + deltaX));
            const newY = Math.max(0, Math.min(100, startMarkerY + deltaY));
            
            onMove(newX, newY);
        };

        const handleMouseUp = () => {
            setIsDragging(false);
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    };

    // 处理点击
    const handleClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        
        // 如果刚刚拖动过，不触发点击
        if (hasMoved) {
            setHasMoved(false);
            return;
        }
        
        console.log('[MarkerPoint] Marker clicked:', {
            markerId: marker.id,
            label: marker.label,
            hasOnClick: !!onClick,
            hasOnEdit: !!onEdit
        });
        
        // 先选中
        if (onClick) {
            onClick();
        }
        
        // 然后打开编辑器
        if (onEdit) {
            console.log('[MarkerPoint] Calling onEdit for marker:', marker.id);
            onEdit();
        }
    };

    // 处理右键菜单
    const handleContextMenu = (e: React.MouseEvent) => {
        if (!isEditable || !onDelete) return;
        
        e.preventDefault();
        e.stopPropagation();
        onDelete();
    };

    return (
        <>
            {/* 影响范围显示 - 始终显示，选中时高亮 */}
            <div
                className="absolute marker-range"
                style={{
                    left: `${marker.x}%`,
                    top: `${marker.y}%`,
                    transform: 'translate(-50%, -50%)',
                    width: `${radiusInPixels * 2}px`,
                    height: `${radiusInPixels * 2}px`,
                    borderRadius: '50%',
                    border: isSelected 
                        ? '2px dashed rgba(251, 191, 36, 0.8)' 
                        : '2px dashed rgba(59, 130, 246, 0.6)',
                    background: isSelected 
                        ? 'rgba(251, 191, 36, 0.15)' 
                        : 'rgba(59, 130, 246, 0.08)',
                    pointerEvents: 'none',
                    zIndex: isSelected ? 98 : 97,
                    transition: 'all 0.2s ease',
                }}
            />
            
            <div
                ref={markerRef}
                className={`absolute marker-point ${isDragging ? 'dragging' : ''} ${isSelected ? 'selected' : ''}`}
                style={{
                    left: `${marker.x}%`,
                    top: `${marker.y}%`,
                    transform: 'translate(-50%, -50%)',
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    background: marker.color || 'rgba(59, 130, 246, 0.9)',
                    border: isSelected ? '2px solid #fbbf24' : '1px solid white',
                    boxShadow: isSelected 
                        ? '0 0 0 2px rgba(251, 191, 36, 0.3), 0 2px 8px rgba(0, 0, 0, 0.3)'
                        : '0 2px 8px rgba(0, 0, 0, 0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'white',
                    fontWeight: 600,
                    fontSize: '10px',
                    cursor: isEditable ? (isDragging ? 'move' : 'pointer') : 'default',
                    transition: isDragging ? 'none' : 'transform 0.2s, border 0.2s, box-shadow 0.2s',
                    opacity: isDragging ? 0.6 : 1,
                    zIndex: isDragging ? 1000 : (isSelected ? 101 : 100),
                    userSelect: 'none',
                }}
                onMouseDown={handleMouseDown}
                onClick={handleClick}
                onContextMenu={handleContextMenu}
                onMouseEnter={() => setShowTooltip(true)}
                onMouseLeave={() => setShowTooltip(false)}
            >
                {index + 1}
                
                {/* 脉冲动画 */}
                {!isDragging && (
                    <div
                        style={{
                            position: 'absolute',
                            width: '100%',
                            height: '100%',
                            borderRadius: '50%',
                            border: `1px solid ${marker.color || 'rgba(59, 130, 246, 0.6)'}`,
                            animation: 'marker-pulse 2s infinite',
                            pointerEvents: 'none',
                        }}
                    />
                )}
            </div>

            {/* 悬停提示（仅在分析中或没有标签时显示） */}
            {showTooltip && (marker.isAnalyzing || !marker.label || marker.label === '未分析') && (
                <div
                    className="absolute"
                    style={{
                        left: `${marker.x}%`,
                        top: `calc(${marker.y}% - 50px)`,
                        transform: 'translateX(-50%)',
                        minWidth: '120px',
                        maxWidth: '200px',
                        background: isDark ? 'rgba(30, 30, 30, 0.95)' : 'rgba(255, 255, 255, 0.95)',
                        color: isDark ? '#e5e7eb' : '#1f2937',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
                        zIndex: 1001,
                        pointerEvents: 'none',
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                    }}
                >
                    {marker.isAnalyzing ? tUi("AI 分析中...") : tUi("点击编辑标记")}
                    {/* 小三角 */}
                    <div
                        style={{
                            position: 'absolute',
                            bottom: '-6px',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            width: 0,
                            height: 0,
                            borderLeft: '6px solid transparent',
                            borderRight: '6px solid transparent',
                            borderTop: `6px solid ${isDark ? 'rgba(30, 30, 30, 0.95)' : 'rgba(255, 255, 255, 0.95)'}`,
                        }}
                    />
                </div>
            )}

            {/* 【新增】标签显示 - 白底蓝字，显示当前激活层级的标签 */}
            {marker.label && marker.label !== '未分析' && !marker.isAnalyzing && (
                <div
                    className="absolute marker-label"
                    style={{
                        left: `${marker.x}%`,
                        top: `calc(${marker.y}% + 24px)`,
                        transform: 'translateX(-50%)',
                        minWidth: '80px',
                        maxWidth: '200px',
                        background: 'rgba(255, 255, 255, 0.95)',
                        color: '#2563eb',
                        padding: '4px 10px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 500,
                        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
                        border: '1px solid rgba(37, 99, 235, 0.2)',
                        zIndex: 99,
                        pointerEvents: 'none',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        textAlign: 'center',
                    }}
                >
                    {marker.label}
                </div>
            )}
        </>
    );
};
