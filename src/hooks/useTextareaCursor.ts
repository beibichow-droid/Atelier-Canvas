import { useRef, useCallback } from 'react';

/**
 * Hook to preserve cursor position in textarea during React re-renders
 * 
 * Usage:
 * const { textareaRef, handleChange } = useTextareaCursor((newValue) => {
 *   // Update your state here
 *   setValue(newValue);
 * });
 * 
 * <textarea ref={textareaRef} value={value} onChange={handleChange} />
 */
export const useTextareaCursor = (
    onChange: (newValue: string) => void
) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const isUpdatingRef = useRef(false);

    const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
        // 防止重复更新
        if (isUpdatingRef.current) return;
        
        isUpdatingRef.current = true;
        const textarea = e.target;
        const cursorPos = textarea.selectionStart;
        const value = textarea.value;
        
        // 更新状态
        onChange(value);
        
        // 在下一帧恢复光标位置
        requestAnimationFrame(() => {
            if (textareaRef.current) {
                textareaRef.current.setSelectionRange(cursorPos, cursorPos);
            }
            isUpdatingRef.current = false;
        });
    }, [onChange]);

    return {
        textareaRef,
        handleChange
    };
};
