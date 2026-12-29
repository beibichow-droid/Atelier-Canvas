// 几何图形渲染组件
import React from 'react';
import type { ShapeData } from '../../types';

interface ShapeRendererProps {
    shape: ShapeData;
    isSelected: boolean;
    isInSelectedLayer?: boolean; // 【新增】是否属于选中的图层
    onSelect: () => void;
    onDragStart: (e: React.MouseEvent<SVGElement | HTMLElement>) => void;
    onResizeStart: (e: React.MouseEvent<SVGElement | HTMLElement>, handle: string) => void;
}

export const ShapeRenderer: React.FC<ShapeRendererProps> = ({
    shape,
    isSelected,
    isInSelectedLayer = false, // 【新增】默认值
    onSelect,
    onDragStart,
    onResizeStart,
}) => {
    const { type, x, y, width, height, color, fillMode, strokeWidth, opacity, rotation } = shape;

    // 渲染不同类型的几何图形
    const renderShape = () => {
        const commonProps = {
            fill: fillMode === 'fill' ? color : 'none',
            stroke: fillMode === 'stroke' ? color : 'none',
            strokeWidth: fillMode === 'stroke' ? strokeWidth : 0,
            opacity,
        };

        switch (type) {
            case 'rectangle':
                return (
                    <rect
                        x={0}
                        y={0}
                        width={width}
                        height={height}
                        {...commonProps}
                    />
                );
            case 'circle':
                return (
                    <ellipse
                        cx={width / 2}
                        cy={height / 2}
                        rx={width / 2}
                        ry={height / 2}
                        {...commonProps}
                    />
                );
            case 'triangle':
                const points = `${width / 2},0 ${width},${height} 0,${height}`;
                return (
                    <polygon
                        points={points}
                        {...commonProps}
                    />
                );
            case 'line':
                return (
                    <line
                        x1={0}
                        y1={0}
                        x2={width}
                        y2={height}
                        stroke={color}
                        strokeWidth={strokeWidth}
                        opacity={opacity}
                    />
                );
            default:
                return null;
        }
    };

    return (
        <g
            transform={`translate(${x}, ${y}) rotate(${rotation}, ${width / 2}, ${height / 2})`}
            style={{ cursor: 'move', pointerEvents: 'all' }}
        >
            {/* 透明的点击区域（用于捕获所有点击） */}
            <rect
                x={0}
                y={0}
                width={width}
                height={height}
                fill="transparent"
                stroke="none"
                pointerEvents="all"
                onClick={(e) => {
                    e.stopPropagation();
                    onSelect();
                }}
                onMouseDown={(e) => {
                    e.stopPropagation();
                    onDragStart(e as unknown as React.MouseEvent<SVGElement | HTMLElement>);
                }}
            />
            
            {/* 实际的图形 */}
            <g pointerEvents="none">
                {renderShape()}
            </g>
            
            {/* 选中时显示边框和控制点 */}
            {isSelected && (
                <>
                    <rect
                        x={-2}
                        y={-2}
                        width={width + 4}
                        height={height + 4}
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth={1}
                        strokeDasharray="4 2"
                        pointerEvents="none"
                    />
                    {/* 调整大小的控制点 */}
                    {['nw', 'ne', 'sw', 'se'].map((handle) => {
                        const handleX = handle.includes('e') ? width : 0;
                        const handleY = handle.includes('s') ? height : 0;
                        return (
                            <circle
                                key={handle}
                                cx={handleX}
                                cy={handleY}
                                r={4}
                                fill="#3b82f6"
                                stroke="white"
                                strokeWidth={1}
                                style={{ cursor: `${handle}-resize` }}
                                pointerEvents="all"
                                onMouseDown={(e) => {
                                    e.stopPropagation();
                                    onResizeStart(e as React.MouseEvent<SVGElement | HTMLElement>, handle);
                                }}
                            />
                        );
                    })}
                </>
            )}
            
            {/* 【新增】图层选中时显示半透明边框 */}
            {!isSelected && isInSelectedLayer && (
                <rect
                    x={-2}
                    y={-2}
                    width={width + 4}
                    height={height + 4}
                    fill="none"
                    stroke="#60a5fa"
                    strokeWidth={1}
                    strokeDasharray="4 2"
                    opacity={0.5}
                    pointerEvents="none"
                />
            )}
        </g>
    );
};
