import React, { memo, useRef, useState, useCallback } from 'react';

interface VirtualListProps<T> {
    items: T[];
    itemHeight?: number;
    containerHeight?: number;
    renderItem: (item: T, index: number) => React.ReactNode;
    overscan?: number;
    className?: string;
    getItemKey?: (item: T, index: number) => string | number;
}

/**
 * 虚拟列表组件：只渲染可见项，优化大量数据的渲染性能
 */
function VirtualListInner<T extends { id?: string | number }>({ 
    items, 
    itemHeight = 200, 
    containerHeight = 500,
    renderItem,
    overscan = 2,
    className = '',
    getItemKey
}: VirtualListProps<T>) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(0);
    
    const totalHeight = items.length * itemHeight;
    const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const endIndex = Math.min(items.length - 1, Math.ceil((scrollTop + containerHeight) / itemHeight) + overscan);
    
    const visibleItems: Array<{
        item: T;
        index: number;
        style: React.CSSProperties;
    }> = [];
    
    for (let i = startIndex; i <= endIndex; i++) {
        if (items[i]) {
            visibleItems.push({
                item: items[i],
                index: i,
                style: {
                    position: 'absolute',
                    top: i * itemHeight,
                    left: 0,
                    right: 0,
                    height: itemHeight
                }
            });
        }
    }
    
    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        setScrollTop(e.currentTarget.scrollTop);
    }, []);
    
    return (
        <div 
            ref={containerRef}
            className={className}
            style={{ overflow: 'auto', height: containerHeight }}
            onScroll={handleScroll}
        >
            <div style={{ height: totalHeight, position: 'relative' }}>
                {visibleItems.map(({ item, index, style }) => {
                    const key = getItemKey ? getItemKey(item, index) : (item.id ?? index);
                    return (
                        <div key={key} style={style}>
                            {renderItem(item, index)}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export const VirtualList = memo(VirtualListInner) as typeof VirtualListInner;
