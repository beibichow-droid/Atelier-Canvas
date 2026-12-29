import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { ImageMarker } from '../../types';
import { MarkerPoint } from './MarkerPoint';
import { generateId } from '../../utils/helpers';

interface MarkerLayerProps {
    nodeId: string;
    markers: ImageMarker[];
    onMarkersChange: (markers: ImageMarker[]) => void;
    isDark: boolean;
    isMarkerMode: boolean;
    imageWidth: number;
    imageHeight: number;
    imageUrl?: string; // 【新增】图片 URL，用于 AI 分析
    mainLabel?: string; // 【新增】图片整体标签
    onMarkerEdit?: (marker: ImageMarker) => void; // 编辑标记的回调（传完整对象，避免 updateNode 未同步时面板找不到标记）
}

export const MarkerLayer: React.FC<MarkerLayerProps> = ({
    nodeId,
    markers,
    onMarkersChange,
    isDark,
    isMarkerMode,
    imageWidth,
    imageHeight,
    imageUrl,
    mainLabel,
    onMarkerEdit,
}) => {
    const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
    const layerRef = useRef<HTMLDivElement>(null);
    
    // 添加标记点（不自动分析，等待用户手动触发）
    const handleLayerClick = useCallback(async (e: React.MouseEvent<HTMLDivElement>) => {
        if (!isMarkerMode) return;
        
        // 只在直接点击层时添加标记，不在点击标记点时添加
        if (e.target !== e.currentTarget) return;
        
        // 获取图片容器的实际位置和尺寸
        const rect = e.currentTarget.getBoundingClientRect();
        
        // 计算相对于图片容器的点击位置
        const clickX = e.clientX - rect.left;
        const clickY = e.clientY - rect.top;
        
        // 转换为相对坐标 (0-100，百分比)
        const x = (clickX / rect.width) * 100;
        const y = (clickY / rect.height) * 100;
        
        // 边界检查
        if (x < 0 || x > 100 || y < 0 || y > 100) return;
        
        // 创建新标记点（不自动分析）
        const newId = generateId();
        const newMarker: ImageMarker = {
            id: newId,
            x,
            y,
            label: '未分析',
            color: '#3b82f6',
            createdAt: Date.now(),
            radius: 0.05, // 默认影响半径 5%
            activeLevel: 'detail', // 默认显示细节层级
            mainLabel: mainLabel || '图片',
            partLabel: '部件',
            detailLabel: '未分析',
            isAnalyzing: false,
        };
        
        setSelectedMarkerId(newId);

        // 先打开编辑面板（父组件用 marker 快照渲染），再写入 node.markers
        if (onMarkerEdit) {
            onMarkerEdit(newMarker);
        }
        onMarkersChange([...markers, newMarker]);
    }, [isMarkerMode, markers, onMarkersChange, mainLabel, onMarkerEdit]);

    // 更新标记点位置
    const handleMarkerMove = useCallback((markerId: string, x: number, y: number) => {
        const updatedMarkers = markers.map(m =>
            m.id === markerId ? { ...m, x, y } : m
        );
        onMarkersChange(updatedMarkers);
    }, [markers, onMarkersChange]);

    // 删除标记点
    const handleMarkerDelete = useCallback((markerId: string) => {
        const updatedMarkers = markers.filter(m => m.id !== markerId);
        // 重新编号
        const renumberedMarkers = updatedMarkers.map((m, index) => ({
            ...m,
            label: String(index + 1),
        }));
        onMarkersChange(renumberedMarkers);
    }, [markers, onMarkersChange]);

    // 编辑标记点
    const handleMarkerEdit = useCallback((marker: ImageMarker) => {
        setSelectedMarkerId(marker.id);
        if (onMarkerEdit) {
            onMarkerEdit(marker);
        }
    }, [onMarkerEdit]);
    
    // 选中标记点
    const handleMarkerSelect = useCallback((markerId: string) => {
        setSelectedMarkerId(markerId);
    }, []);
    
    // 监听键盘事件 - Del 键删除选中的标记点
    useEffect(() => {
        if (!isMarkerMode || !selectedMarkerId) return;
        
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                handleMarkerDelete(selectedMarkerId);
                setSelectedMarkerId(null);
            }
        };
        
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isMarkerMode, selectedMarkerId]);

    if (!imageWidth || !imageHeight) return null;

    const stopMarkerPointerBubble = useCallback((e: React.SyntheticEvent) => {
        if (!isMarkerMode) return;
        e.stopPropagation();
    }, [isMarkerMode]);

    return (
        <div
            ref={layerRef}
            data-marker-layer
            className="absolute inset-0 marker-layer"
            style={{
                pointerEvents: isMarkerMode ? 'auto' : 'none',
                cursor: isMarkerMode ? 'crosshair' : 'default',
                zIndex: 50,
            }}
            onClick={handleLayerClick}
            onPointerDown={stopMarkerPointerBubble}
            onMouseDown={stopMarkerPointerBubble}
        >
            {/* 渲染所有标记点 */}
            {markers.map((marker, index) => (
                <MarkerPoint
                    key={marker.id}
                    marker={marker}
                    index={index}
                    isDark={isDark}
                    isEditable={isMarkerMode}
                    isSelected={selectedMarkerId === marker.id}
                    imageWidth={imageWidth}
                    imageHeight={imageHeight}
                    onMove={(x, y) => handleMarkerMove(marker.id, x, y)}
                    onDelete={() => handleMarkerDelete(marker.id)}
                    onEdit={() => handleMarkerEdit(marker)}
                    onClick={() => handleMarkerSelect(marker.id)}
                />
            ))}
        </div>
    );
};
