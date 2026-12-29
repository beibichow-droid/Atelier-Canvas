// localStorage Hook
// 提供响应式的本地存储管理

import { useState, useEffect, useCallback } from 'react';

/**
 * 使用 localStorage 的 Hook
 */
export function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T | ((prev: T) => T)) => void] {
    // 初始化状态
    const [storedValue, setStoredValue] = useState<T>(() => {
        try {
            const item = localStorage.getItem(key);
            return item ? JSON.parse(item) : initialValue;
        } catch (error) {
            console.error(`Error reading localStorage key "${key}":`, error);
            return initialValue;
        }
    });

    // 更新值
    const setValue = useCallback((value: T | ((prev: T) => T)) => {
        try {
            setStoredValue(prev => {
                const valueToStore = value instanceof Function ? value(prev) : value;
                localStorage.setItem(key, JSON.stringify(valueToStore));
                return valueToStore;
            });
        } catch (error) {
            console.error(`Error setting localStorage key "${key}":`, error);
        }
    }, [key]);

    // 监听其他标签页的变化
    useEffect(() => {
        const handleStorageChange = (e: StorageEvent) => {
            if (e.key === key && e.newValue) {
                try {
                    setStoredValue(JSON.parse(e.newValue));
                } catch (error) {
                    console.error(`Error parsing localStorage change for key "${key}":`, error);
                }
            }
        };

        window.addEventListener('storage', handleStorageChange);
        return () => window.removeEventListener('storage', handleStorageChange);
    }, [key]);

    return [storedValue, setValue];
}

/**
 * 使用 localStorage 存储字符串的 Hook
 */
export function useLocalStorageString(key: string, initialValue: string = ''): [string, (value: string) => void] {
    const [storedValue, setStoredValue] = useState<string>(() => {
        try {
            return localStorage.getItem(key) || initialValue;
        } catch (error) {
            console.error(`Error reading localStorage key "${key}":`, error);
            return initialValue;
        }
    });

    const setValue = useCallback((value: string) => {
        try {
            setStoredValue(value);
            localStorage.setItem(key, value);
        } catch (error) {
            console.error(`Error setting localStorage key "${key}":`, error);
        }
    }, [key]);

    return [storedValue, setValue];
}

/**
 * 使用 localStorage 存储布尔值的 Hook
 */
export function useLocalStorageBoolean(key: string, initialValue: boolean = false): [boolean, (value: boolean) => void] {
    const [storedValue, setStoredValue] = useState<boolean>(() => {
        try {
            const item = localStorage.getItem(key);
            return item !== null ? item === 'true' : initialValue;
        } catch (error) {
            console.error(`Error reading localStorage key "${key}":`, error);
            return initialValue;
        }
    });

    const setValue = useCallback((value: boolean) => {
        try {
            setStoredValue(value);
            localStorage.setItem(key, String(value));
        } catch (error) {
            console.error(`Error setting localStorage key "${key}":`, error);
        }
    }, [key]);

    return [storedValue, setValue];
}
