import type { Ref, RefObject } from 'react';

/**
 * React 18 的 JSX `ref` 泛型是 `RefObject<T>`（current 不含 null），
 * 而 `useRef<T>(null)` 推断为 `RefObject<T | null>`。
 * 只用于把已有 ref 交给 DOM / 组件，不改变运行时。
 */
export function asElementRef<T>(
    ref: RefObject<T | null> | undefined,
): Ref<T> | undefined {
    return ref as Ref<T> | undefined;
}
