// 火柴人渲染组件
import React from 'react';
import type { StickFigureData } from '../../types';

interface StickFigureRendererProps {
    stickFigure: StickFigureData;
    isSelected: boolean;
    isInSelectedLayer?: boolean; // 【新增】是否属于选中的图层
    onSelect: () => void;
    onDragStart: (e: React.MouseEvent<SVGElement | HTMLElement>) => void;
    onJointDragStart: (e: React.MouseEvent<SVGElement | HTMLElement>, jointName: string) => void;
}

export const StickFigureRenderer: React.FC<StickFigureRendererProps> = ({
    stickFigure,
    isSelected,
    isInSelectedLayer = false, // 【新增】默认值
    onSelect,
    onDragStart,
    onJointDragStart,
}) => {
    const { x, y, scale, color, strokeWidth, opacity, joints } = stickFigure;

    // 绘制线段
    const drawLine = (from: keyof typeof joints, to: keyof typeof joints) => {
        const fromJoint = joints[from];
        const toJoint = joints[to];
        return (
            <line
                key={`${from}-${to}`}
                x1={fromJoint.x * scale}
                y1={fromJoint.y * scale}
                x2={toJoint.x * scale}
                y2={toJoint.y * scale}
                stroke={color}
                strokeWidth={strokeWidth}
                opacity={opacity}
                strokeLinecap="round"
                style={{ cursor: isSelected ? 'move' : 'pointer' }}
                pointerEvents="all"
                onMouseDown={(e) => {
                    e.stopPropagation();
                    if (isSelected) {
                        // 选中状态下，点击线条拖动整个火柴人
                        onDragStart(e);
                    } else {
                        // 未选中状态下，点击线条选中火柴人
                        onSelect();
                    }
                }}
            />
        );
    };

    // 绘制关节点
    const drawJoint = (jointName: keyof typeof joints) => {
        const joint = joints[jointName];
        return (
            <circle
                key={jointName}
                cx={joint.x * scale}
                cy={joint.y * scale}
                r={isSelected ? 5 : 3}
                fill={isSelected ? '#3b82f6' : color}
                stroke="white"
                strokeWidth={1}
                style={{ cursor: isSelected ? 'move' : 'pointer' }}
                pointerEvents="all"
                onMouseDown={(e) => {
                    e.stopPropagation();
                    if (isSelected) {
                        onJointDragStart(e as React.MouseEvent<SVGElement | HTMLElement>, jointName);
                    }
                }}
            />
        );
    };

    return (
        <g
            transform={`translate(${x}, ${y})`}
            style={{ pointerEvents: 'all' }}
        >
            {/* 透明的点击区域（用于整体选中） */}
            <rect
                x={-50 * scale}
                y={-70 * scale}
                width={100 * scale}
                height={140 * scale}
                fill="transparent"
                stroke="none"
                pointerEvents="all"
                onClick={(e) => {
                    e.stopPropagation();
                    onSelect();
                }}
                onMouseDown={(e) => {
                    if (!isSelected) {
                        e.stopPropagation();
                        // 未选中时，点击背景区域只选中，不拖动
                        onSelect();
                    }
                }}
            />
            
            {/* 头部（圆形） */}
            <circle
                cx={joints.head.x * scale}
                cy={joints.head.y * scale}
                r={10 * scale}
                fill="none"
                stroke={color}
                strokeWidth={strokeWidth}
                opacity={opacity}
                style={{ cursor: isSelected ? 'move' : 'pointer' }}
                pointerEvents="all"
                onMouseDown={(e) => {
                    e.stopPropagation();
                    if (isSelected) {
                        // 选中状态下，点击头部圆圈拖动整个火柴人
                        onDragStart(e);
                    } else {
                        // 未选中状态下，点击头部圆圈选中火柴人
                        onSelect();
                    }
                }}
            />
            
            {/* 身体线条 */}
            <g>
                {drawLine('neck', 'waist')}
                
                {/* 左臂 */}
                {drawLine('neck', 'leftShoulder')}
                {drawLine('leftShoulder', 'leftElbow')}
                {drawLine('leftElbow', 'leftHand')}
                
                {/* 右臂 */}
                {drawLine('neck', 'rightShoulder')}
                {drawLine('rightShoulder', 'rightElbow')}
                {drawLine('rightElbow', 'rightHand')}
                
                {/* 左腿 */}
                {drawLine('waist', 'leftHip')}
                {drawLine('leftHip', 'leftKnee')}
                {drawLine('leftKnee', 'leftFoot')}
                
                {/* 右腿 */}
                {drawLine('waist', 'rightHip')}
                {drawLine('rightHip', 'rightKnee')}
                {drawLine('rightKnee', 'rightFoot')}
            </g>
            
            {/* 关节点（仅在选中时显示） */}
            {isSelected && (
                <>
                    {drawJoint('head')}
                    {drawJoint('neck')}
                    {drawJoint('leftShoulder')}
                    {drawJoint('rightShoulder')}
                    {drawJoint('leftElbow')}
                    {drawJoint('rightElbow')}
                    {drawJoint('leftHand')}
                    {drawJoint('rightHand')}
                    {drawJoint('waist')}
                    {drawJoint('leftHip')}
                    {drawJoint('rightHip')}
                    {drawJoint('leftKnee')}
                    {drawJoint('rightKnee')}
                    {drawJoint('leftFoot')}
                    {drawJoint('rightFoot')}
                </>
            )}
            
            {/* 【新增】图层选中时显示半透明边框 */}
            {!isSelected && isInSelectedLayer && (
                <rect
                    x={-50 * scale - 2}
                    y={-70 * scale - 2}
                    width={100 * scale + 4}
                    height={140 * scale + 4}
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

// 创建默认火柴人姿势
export const createDefaultStickFigure = (x: number, y: number): StickFigureData => {
    return {
        id: Date.now().toString(),
        x,
        y,
        scale: 1,
        color: '#000000',
        strokeWidth: 2,
        opacity: 1,
        joints: {
            head: { x: 0, y: -60 },
            neck: { x: 0, y: -40 },
            leftShoulder: { x: -15, y: -35 },
            rightShoulder: { x: 15, y: -35 },
            leftElbow: { x: -25, y: -15 },
            rightElbow: { x: 25, y: -15 },
            leftHand: { x: -30, y: 5 },
            rightHand: { x: 30, y: 5 },
            waist: { x: 0, y: 0 },
            leftHip: { x: -10, y: 5 },
            rightHip: { x: 10, y: 5 },
            leftKnee: { x: -15, y: 30 },
            rightKnee: { x: 15, y: 30 },
            leftFoot: { x: -20, y: 55 },
            rightFoot: { x: 20, y: 55 },
        },
    };
};
