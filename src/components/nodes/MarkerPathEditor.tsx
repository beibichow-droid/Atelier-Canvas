/**
 * 标记路径编辑器
 * 用于绘制自定义路径范围
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { ImageMarker } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface MarkerPathEditorProps {
    marker: ImageMarker;
    imageWidth: number;
    imageHeight: number;
    isDark: boolean;
    onPathChange: (pathPoints: { x: number; y: number }[]) => void;
    onClose: () => void;
}

export const MarkerPathEditor: React.FC<MarkerPathEditorProps> = ({
    marker,
    imageWidth,
    imageHeight,
    isDark,
    onPathChange,
    onClose,
}) => {
    useUiLanguage();
    const [pathPoints, setPathPoints] = useState<{ x: number; y: number }[]>((marker as { pathPoints?: { x: number; y: number }[] }).pathPoints ?? []);
    const [hoveredPointIndex, setHoveredPointIndex] = useState<number | null>(null);
    const layerRef = useRef<HTMLDivElement>(null);

    // 添加路径点
    const handleLayerClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        // 只在直接点击层时添加路径点
        if (e.target !== e.currentTarget) {
            // 检查是否点击在路径点上
            const target = e.target as HTMLElement;
            if (target.classList.contains('path-point')) {
                return; // 点击在路径点上，不添加新点
            }
        }
        
        const rect = e.currentTarget.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const clickY = e.clientY - rect.top;
        
        const x = clickX / rect.width;
        const y = clickY / rect.height;
        
        if (x < 0 || x > 1 || y < 0 || y > 1) return;
        
        setPathPoints(prev => [...prev, { x, y }]);
    }, []);

    // 删除路径点
    const handleDeletePoint = useCallback((index: number) => {
        setPathPoints(prev => prev.filter((_, i) => i !== index));
    }, []);

    // 完成路径绘制
    const handleComplete = useCallback(() => {
        if (pathPoints.length < 3) {
            return;
        }
        onPathChange(pathPoints);
        onClose();
    }, [pathPoints, onPathChange, onClose]);

    // 清空路径
    const handleClear = useCallback(() => {
        setPathPoints([]);
    }, []);
    
    // 【新增】键盘快捷键支持
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Enter' && pathPoints.length >= 3) {
                e.preventDefault();
                handleComplete();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
            } else if (e.key === 'Delete' || e.key === 'Backspace') {
                if (pathPoints.length > 0) {
                    e.preventDefault();
                    handleClear();
                }
            }
        };
        
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [pathPoints.length, handleComplete, handleClear, onClose]);

    return (
        <div
            ref={layerRef}
            className="absolute inset-0 path-editor"
            style={{
                zIndex: 1001,
                pointerEvents: 'auto',
                background: 'rgba(0, 0, 0, 0.5)',
                cursor: 'crosshair',
            }}
            onClick={handleLayerClick}
            onMouseDown={(e) => e.stopPropagation()}
        >
            {/* 简洁的顶部进度提示 */}
            <div
                className="absolute top-4 left-1/2 transform -translate-x-1/2"
                style={{
                    background: 'rgba(147, 51, 234, 0.95)',
                    color: 'white',
                    padding: '8px 20px',
                    borderRadius: '20px',
                    fontSize: '16px',
                    fontWeight: 'bold',
                    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.3)',
                    zIndex: 1003,
                    pointerEvents: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                }}
            >
                <span>{pathPoints.length}/3</span>
                {pathPoints.length >= 3 && <span>✓</span>}
            </div>
            
            {/* 绘制路径 */}
            {pathPoints.length > 0 && (
                <svg
                    className="absolute inset-0"
                    style={{
                        width: '100%',
                        height: '100%',
                        pointerEvents: 'none',
                    }}
                >
                    {/* 绘制路径线条（连接各个点） */}
                    {pathPoints.length > 1 && (
                        <>
                            <polyline
                                points={pathPoints.map(p => `${p.x * 100}%,${p.y * 100}%`).join(' ')}
                                fill="none"
                                stroke="rgba(147, 51, 234, 0.6)"
                                strokeWidth="2"
                                strokeDasharray="5,5"
                            />
                            {/* 连接最后一个点到第一个点的虚线（预览闭合效果） */}
                            {pathPoints.length >= 2 && (
                                <line
                                    x1={`${pathPoints[pathPoints.length - 1].x * 100}%`}
                                    y1={`${pathPoints[pathPoints.length - 1].y * 100}%`}
                                    x2={`${pathPoints[0].x * 100}%`}
                                    y2={`${pathPoints[0].y * 100}%`}
                                    stroke="rgba(147, 51, 234, 0.4)"
                                    strokeWidth="2"
                                    strokeDasharray="10,5"
                                />
                            )}
                        </>
                    )}
                    
                    {/* 如果有3个以上的点，绘制闭合的填充区域 */}
                    {pathPoints.length >= 3 && (
                        <polygon
                            points={pathPoints.map(p => `${p.x * 100}%,${p.y * 100}%`).join(' ')}
                            fill="rgba(147, 51, 234, 0.25)"
                            stroke="rgba(147, 51, 234, 0.9)"
                            strokeWidth="3"
                        />
                    )}
                </svg>
            )}

            {/* 绘制路径点 */}
            {pathPoints.map((point, index) => (
                <div
                    key={index}
                    className="absolute path-point"
                    style={{
                        left: `${point.x * 100}%`,
                        top: `${point.y * 100}%`,
                        transform: 'translate(-50%, -50%)',
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: hoveredPointIndex === index ? '#a855f7' : '#9333ea',
                        border: '3px solid white',
                        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.4)',
                        cursor: 'pointer',
                        zIndex: 1002,
                        pointerEvents: 'auto',
                        transition: 'all 0.2s ease',
                    }}
                    onClick={(e) => {
                        e.stopPropagation();
                    }}
                    onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDeletePoint(index);
                    }}
                    onMouseEnter={() => setHoveredPointIndex(index)}
                    onMouseLeave={() => setHoveredPointIndex(null)}
                >
                    {/* 点序号标签 */}
                    <div
                        style={{
                            position: 'absolute',
                            top: '-28px',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            background: hoveredPointIndex === index ? 'rgba(168, 85, 247, 0.95)' : 'rgba(147, 51, 234, 0.95)',
                            color: 'white',
                            fontSize: '11px',
                            fontWeight: 'bold',
                            padding: '4px 10px',
                            borderRadius: '8px',
                            whiteSpace: 'nowrap',
                            pointerEvents: 'none',
                            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
                            transition: 'all 0.2s ease',
                        }}
                    >
                        {index === 0 ? tUi("起点") : tUi("点 {0}", index + 1)}
                        {hoveredPointIndex === index && tUi(" (右键删除)")}
                    </div>
                    
                    {/* 脉冲动画 */}
                    {hoveredPointIndex !== index && (
                        <div
                            style={{
                                position: 'absolute',
                                width: '100%',
                                height: '100%',
                                borderRadius: '50%',
                                border: '2px solid rgba(147, 51, 234, 0.6)',
                                animation: 'marker-pulse 2s infinite',
                                pointerEvents: 'none',
                            }}
                        />
                    )}
                </div>
            ))}


        </div>
    );
};
