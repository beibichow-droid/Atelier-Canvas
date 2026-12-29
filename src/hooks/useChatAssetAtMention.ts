import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type CompositionEvent,
    type KeyboardEvent,
    type RefObject,
} from 'react';
import type { AtMentionImageAssetItem } from '../components/nodes/genImageVideo/types/genImageVideoNodeTypes';
import type { MaterialLibraryFolder } from '../config/materialLibrary';
import {
    getMaterialLibraryRootPath,
    loadMaterialLibraryTree,
    readMaterialAssetAsBlobUrl,
} from '../config/materialLibrary';
import {
    collectMaterialAtMentionEntries,
    getMaterialAtMentionCategoryNames,
} from '../utils/materialAtMention';
import {
    buildAtMentionNavItems,
    type AtMentionNavItem,
} from '../utils/atMentionDropdownNav';
import {
    computeAtMentionDropdownPosition,
    getTextareaCaretClientRect,
} from '../utils/atMentionDropdownPosition';
import { getAtMentionAnchorClientRect, getCursorOffsetInGenPromptEditable, setCursorToOffsetInEditable } from '../utils/promptEditableCursor';
import { extractGenNodePromptFromContentEditable } from '../utils/genNodePromptContentEditable';
import { isBareAtMentionTrigger, removeActiveAtMentionFromText } from '../utils/atMentionText';
import { isAssetAtMentionFloatingTarget } from '../components/UI/PromptTextareaWithAssetAtMention';

export type ChatAssetAtMentionSelectHandler = (item: AtMentionImageAssetItem) => void | Promise<void>;

export function useChatAssetAtMention(options: {
    chatInput: string;
    onSetChatInput: (value: string) => void;
    textareaRef: RefObject<HTMLTextAreaElement | null>;
    editorRef?: RefObject<HTMLDivElement | null>;
    getCanvasAtMentionItems?: () => AtMentionImageAssetItem[];
    onSelectAsset: ChatAssetAtMentionSelectHandler;
}) {
    const { chatInput, onSetChatInput, textareaRef, editorRef, getCanvasAtMentionItems, onSelectAsset } = options;

    const [showAssetAtDropdown, setShowAssetAtDropdown] = useState(false);
    const [assetDropdownPos, setAssetDropdownPos] = useState({ left: 24, top: 120 });
    const [assetCategoryView, setAssetCategoryView] = useState<string | null>(null);
    const [atMentionSearchQuery, setAtMentionSearchQuery] = useState('');
    const [assetAtActiveIndex, setAssetAtActiveIndex] = useState(0);
    const [materialTree, setMaterialTree] = useState<MaterialLibraryFolder | null>(null);
    const [canvasItems, setCanvasItems] = useState<AtMentionImageAssetItem[]>([]);
    const [thumbByPath, setThumbByPath] = useState<Record<string, string>>({});

    const showRef = useRef(false);
    const atCursorRef = useRef(0);
    const composingRef = useRef(false);
    const createdThumbUrlsRef = useRef<string[]>([]);
    const loadedThumbIdsRef = useRef(new Set<string>());
    const dropdownRef = useRef<HTMLDivElement>(null);
    const onSelectAssetRef = useRef(onSelectAsset);
    onSelectAssetRef.current = onSelectAsset;
    const getCanvasItemsRef = useRef(getCanvasAtMentionItems);
    getCanvasItemsRef.current = getCanvasAtMentionItems;

    showRef.current = showAssetAtDropdown;

    const closeAssetAtDropdown = useCallback(() => {
        showRef.current = false;
        setShowAssetAtDropdown(false);
        setAssetCategoryView(null);
        setAtMentionSearchQuery('');
        setAssetAtActiveIndex(0);
    }, []);

    const measurePosition = useCallback((dropdownHeight?: number) => {
        const ta = editorRef?.current || textareaRef.current;
        if (!ta) return { left: 24, top: 120 };
        return computeAtMentionDropdownPosition(
            ta instanceof HTMLTextAreaElement ? getTextareaCaretClientRect(ta) : (getAtMentionAnchorClientRect(ta) || ta.getBoundingClientRect()),
            ta.getBoundingClientRect(),
            undefined,
            undefined,
            dropdownHeight ?? dropdownRef.current?.offsetHeight,
        );
    }, [textareaRef, editorRef]);

    const ensureMaterialTree = useCallback(async () => {
        if (materialTree) return materialTree;
        const root = getMaterialLibraryRootPath();
        if (!root) return null;
        try {
            const tree = await loadMaterialLibraryTree(root);
            setMaterialTree(tree);
            return tree;
        } catch {
            return null;
        }
    }, [materialTree]);

    const openAssetAtDropdownNearCaret = useCallback(() => {
        const ta = editorRef?.current || textareaRef.current;
        atCursorRef.current = (ta instanceof HTMLTextAreaElement ? ta.selectionStart : ta ? getCursorOffsetInGenPromptEditable(ta) : chatInput.length);
        setCanvasItems(getCanvasItemsRef.current?.() ?? []);
        showRef.current = true;
        setAssetCategoryView(null);
        setAtMentionSearchQuery('');
        setAssetAtActiveIndex(0);
        setShowAssetAtDropdown(true);
        // 等 @ 写入 textarea 后再量光标，避免弹层落到输入框上方空白处
        requestAnimationFrame(() => {
            setAssetDropdownPos(measurePosition());
        });
        void ensureMaterialTree();
    }, [chatInput.length, ensureMaterialTree, measurePosition, textareaRef, editorRef]);

    const materialBase = useMemo(
        () => collectMaterialAtMentionEntries(materialTree, { kinds: ['image', 'video'] }),
        [materialTree],
    );

    const libraryItems = useMemo<AtMentionImageAssetItem[]>(
        () =>
            materialBase.map((entry) => ({
                id: entry.id,
                name: entry.name,
                category: entry.category,
                thumbnailUrl: thumbByPath[entry.id] || '',
                materialAsset: entry.materialAsset,
                canvasMediaKind: entry.canvasMediaKind,
            })),
        [materialBase, thumbByPath],
    );

    const assetAtMentionItems = useMemo(
        () => [...canvasItems, ...libraryItems],
        [canvasItems, libraryItems],
    );

    const atMentionFolderCategories = useMemo(() => {
        const folders: Array<{ id: string; label: string; count: number }> = [];
        const canvasCount = canvasItems.length;
        if (canvasCount > 0) {
            folders.push({ id: 'from-canvas', label: '从画布上选择', count: canvasCount });
        }
        for (const cat of getMaterialAtMentionCategoryNames(materialTree)) {
            folders.push({
                id: cat,
                label: cat,
                count: libraryItems.filter((i) => i.category === cat).length,
            });
        }
        return folders;
    }, [canvasItems.length, libraryItems, materialTree]);

    const atMentionNavItems = useMemo(
        () =>
            buildAtMentionNavItems({
                categoryView: assetCategoryView,
                connectedNodes: [],
                folderCategories: atMentionFolderCategories,
                assetItems: assetAtMentionItems,
                searchQuery: atMentionSearchQuery,
            }),
        [assetCategoryView, atMentionFolderCategories, assetAtMentionItems, atMentionSearchQuery],
    );

    useEffect(() => {
        setAssetAtActiveIndex(0);
    }, [atMentionSearchQuery, assetCategoryView]);

    useEffect(() => {
        if (assetAtActiveIndex < atMentionNavItems.length) return;
        setAssetAtActiveIndex(atMentionNavItems.length > 0 ? atMentionNavItems.length - 1 : 0);
    }, [assetAtActiveIndex, atMentionNavItems.length]);

    useEffect(() => {
        if (!showAssetAtDropdown || materialBase.length === 0) return;
        const missing = materialBase
            .filter((entry) => !loadedThumbIdsRef.current.has(entry.id))
            .slice(0, 160);
        if (missing.length === 0) return;
        let cancelled = false;
        const created: string[] = [];
        void (async () => {
            const next: Record<string, string> = {};
            await Promise.all(
                missing.map(async (entry) => {
                    try {
                        const url = await readMaterialAssetAsBlobUrl(entry.materialAsset);
                        if (url) {
                            created.push(url);
                            next[entry.id] = url;
                            loadedThumbIdsRef.current.add(entry.id);
                        }
                    } catch {
                        /* ignore */
                    }
                }),
            );
            if (cancelled) {
                created.forEach((url) => {
                    try {
                        URL.revokeObjectURL(url);
                    } catch {
                        /* ignore */
                    }
                });
                missing.forEach((entry) => loadedThumbIdsRef.current.delete(entry.id));
                return;
            }
            createdThumbUrlsRef.current.push(...created);
            setThumbByPath((prev) => ({ ...prev, ...next }));
        })();
        return () => {
            cancelled = true;
        };
    }, [showAssetAtDropdown, materialBase]);

    useEffect(() => {
        return () => {
            createdThumbUrlsRef.current.forEach((url) => {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    /* ignore */
                }
            });
            createdThumbUrlsRef.current = [];
        };
    }, []);

    const restoreTextareaCaret = useCallback(
        (cursor: number) => {
            requestAnimationFrame(() => {
                const ta = editorRef?.current || textareaRef.current;
                if (!ta) return;
                ta.focus({ preventScroll: true });
                if (ta instanceof HTMLTextAreaElement) ta.setSelectionRange(cursor, cursor);
                else setCursorToOffsetInEditable(ta, cursor);
            });
        },
        [textareaRef, editorRef],
    );

    const stripActiveAtMention = useCallback(() => {
        const ta = editorRef?.current || textareaRef.current;
        const cursor = (ta instanceof HTMLTextAreaElement ? ta.selectionStart : ta ? getCursorOffsetInGenPromptEditable(ta) : atCursorRef.current);
        const { text, cursor: nextCursor } = removeActiveAtMentionFromText(chatInput, cursor);
        if (text !== chatInput) onSetChatInput(text);
        return nextCursor;
    }, [chatInput, onSetChatInput, textareaRef, editorRef]);

    const handleSelectAssetFromDropdown = useCallback(
        (item: AtMentionImageAssetItem) => {
            const nextCursor = stripActiveAtMention();
            void Promise.resolve(onSelectAssetRef.current(item));
            closeAssetAtDropdown();
            restoreTextareaCaret(nextCursor);
        },
        [closeAssetAtDropdown, restoreTextareaCaret, stripActiveAtMention],
    );

    const activateAtMentionNavItem = useCallback(
        (item: AtMentionNavItem) => {
            if (item.kind === 'folder') {
                setAssetCategoryView(item.categoryId);
                setAssetAtActiveIndex(0);
                return;
            }
            if (item.kind === 'asset') {
                handleSelectAssetFromDropdown(item.item);
                return;
            }
            if (item.kind === 'back') {
                setAssetCategoryView(null);
                setAssetAtActiveIndex(0);
            }
        },
        [handleSelectAssetFromDropdown],
    );

    const handleChatInputChange = useCallback(
        (next: string, cursorPos: number) => {
            onSetChatInput(next);
            if (composingRef.current) return;
            if (isBareAtMentionTrigger(next, cursorPos)) {
                if (!showRef.current) openAssetAtDropdownNearCaret();
                return;
            }
            if (showRef.current) closeAssetAtDropdown();
        },
        [closeAssetAtDropdown, onSetChatInput, openAssetAtDropdownNearCaret],
    );

    const handleChatInputKeyDown = useCallback(
        (e: KeyboardEvent<HTMLElement>) => {
            if (!showRef.current) return false;
            if (e.key === 'Escape') {
                e.preventDefault();
                closeAssetAtDropdown();
                return true;
            }
            if (atMentionNavItems.length === 0) return false;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setAssetAtActiveIndex((prev) => (prev + 1) % atMentionNavItems.length);
                return true;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setAssetAtActiveIndex(
                    (prev) => (prev - 1 + atMentionNavItems.length) % atMentionNavItems.length,
                );
                return true;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                const item = atMentionNavItems[assetAtActiveIndex];
                if (item) activateAtMentionNavItem(item);
                return true;
            }
            return false;
        },
        [activateAtMentionNavItem, assetAtActiveIndex, atMentionNavItems, closeAssetAtDropdown],
    );

    useEffect(() => {
        if (!showAssetAtDropdown) return;
        const onKeyDown = (e: globalThis.KeyboardEvent) => {
            const target = e.target;
            const inDropdown =
                target instanceof Element && !!target.closest('[data-asset-at-mention-dropdown]');
            if (!inDropdown) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                closeAssetAtDropdown();
                restoreTextareaCaret(atCursorRef.current);
                return;
            }
            if (atMentionNavItems.length === 0) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setAssetAtActiveIndex((prev) => (prev + 1) % atMentionNavItems.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setAssetAtActiveIndex(
                    (prev) => (prev - 1 + atMentionNavItems.length) % atMentionNavItems.length,
                );
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                const item = atMentionNavItems[assetAtActiveIndex];
                if (item) activateAtMentionNavItem(item);
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [
        activateAtMentionNavItem,
        assetAtActiveIndex,
        atMentionNavItems,
        closeAssetAtDropdown,
        restoreTextareaCaret,
        showAssetAtDropdown,
    ]);

    useEffect(() => {
        if (!showAssetAtDropdown) return;
        const handlePointerDownOutside = (ev: PointerEvent) => {
            const target = ev.target;
            if (!target || !(target instanceof Element)) return;
            if (isAssetAtMentionFloatingTarget(target)) return;
            if (textareaRef.current?.contains(target) || editorRef?.current?.contains(target)) return;
            closeAssetAtDropdown();
        };
        window.addEventListener('pointerdown', handlePointerDownOutside, true);
        return () => window.removeEventListener('pointerdown', handlePointerDownOutside, true);
    }, [closeAssetAtDropdown, showAssetAtDropdown, textareaRef, editorRef]);

    useLayoutEffect(() => {
        if (!showAssetAtDropdown) return;
        const height = dropdownRef.current?.offsetHeight;
        const pos = measurePosition(height);
        setAssetDropdownPos((prev) => {
            if (Math.abs(prev.left - pos.left) < 0.5 && Math.abs(prev.top - pos.top) < 0.5) return prev;
            return pos;
        });
    }, [showAssetAtDropdown, atMentionFolderCategories, assetCategoryView, atMentionSearchQuery, measurePosition]);

    useEffect(() => {
        if (!showAssetAtDropdown) return;
        const ta = editorRef?.current || textareaRef.current;
        const onScrollOrResize = () => {
            setAssetDropdownPos(measurePosition(dropdownRef.current?.offsetHeight));
        };
        window.addEventListener('resize', onScrollOrResize);
        ta?.addEventListener('scroll', onScrollOrResize, { passive: true });
        return () => {
            window.removeEventListener('resize', onScrollOrResize);
            ta?.removeEventListener('scroll', onScrollOrResize);
        };
    }, [measurePosition, showAssetAtDropdown, textareaRef, editorRef]);

    const handleCompositionStart = useCallback(() => {
        composingRef.current = true;
    }, []);

    const handleCompositionEnd = useCallback(
        (e: CompositionEvent<HTMLElement>, inspect = true) => {
            composingRef.current = false;
            if (!inspect) return;
            const ta = e.currentTarget;
            const text = extractGenNodePromptFromContentEditable(ta);
            handleChatInputChange(text, ta instanceof HTMLTextAreaElement ? ta.selectionStart : getCursorOffsetInGenPromptEditable(ta));
        },
        [handleChatInputChange],
    );

    return {
        showAssetAtDropdown,
        assetDropdownPos,
        atMentionSearchQuery,
        setAtMentionSearchQuery,
        atMentionFolderCategories,
        assetAtMentionItems,
        assetCategoryView,
        setAssetCategoryView,
        assetAtActiveIndex,
        dropdownRef,
        handleChatInputChange,
        handleChatInputKeyDown,
        handleCompositionStart,
        handleCompositionEnd,
        handleSelectAssetFromDropdown,
        closeAssetAtDropdown,
    };
}
