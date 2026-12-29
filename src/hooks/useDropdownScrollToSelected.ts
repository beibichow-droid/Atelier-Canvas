import { useLayoutEffect, useRef } from 'react';
import {
    scrollDropdownMenuToSelected,
} from '../utils/dropdownScrollToSelected';

/** 下拉打开时将当前选中项滚动至可视区域（仅在打开瞬间滚一次，避免滑动时被拽回） */
export function useDropdownScrollToSelected(
    isOpen: boolean,
    selectedKey?: string | number | boolean,
    familyIds?: readonly string[],
    orderedOptionKeys?: readonly string[],
) {
    const menuRef = useRef<HTMLDivElement>(null);
    const wasOpenRef = useRef(false);
    useLayoutEffect(() => {
        const justOpened = isOpen && !wasOpenRef.current;
        wasOpenRef.current = isOpen;
        if (!justOpened) return;
        scrollDropdownMenuToSelected(menuRef.current, {
            familyIds,
            orderedOptionKeys,
            selectedKey: selectedKey != null ? String(selectedKey) : undefined,
        });
    }, [isOpen, selectedKey, familyIds, orderedOptionKeys]);
    return menuRef;
}
