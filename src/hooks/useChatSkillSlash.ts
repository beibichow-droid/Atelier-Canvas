import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent,
    type RefObject,
} from 'react';
import {
    getSavedSkills,
    SAVED_SKILLS_CHANGED_EVENT,
} from '../config/savedSkills';
import {
    LOCAL_FILE_SKILLS_CHANGED_EVENT,
    LOCAL_FILE_SKILL_SLASH_LIMIT,
    ensureLocalFileSkillIndex,
    filterBrowsableSkills,
    getLocalFileSkillIndex,
    toBrowsableCachedSkill,
    toBrowsableLocalFileSkill,
    type BrowsableSkillItem,
} from '../config/localFileSkills';
import {
    computeAtMentionDropdownPosition,
    getTextareaCaretClientRect,
} from '../utils/atMentionDropdownPosition';
import { getSlashSkillQuery, removeActiveSlashSkillFromText } from '../utils/skillSlashTrigger';

export function useChatSkillSlash(options: {
    enabled: boolean;
    chatInput: string;
    onSetChatInput: (value: string) => void;
    textareaRef: RefObject<HTMLTextAreaElement | null>;
    onSelectSkill: (skill: BrowsableSkillItem) => void;
}) {
    const { enabled, chatInput, onSetChatInput, textareaRef, onSelectSkill } = options;
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const [position, setPosition] = useState({ left: 24, top: 120 });
    const [revision, setRevision] = useState(0);
    const menuRef = useRef<HTMLDivElement>(null);
    const openRef = useRef(false);
    openRef.current = open;

    useEffect(() => {
        const refresh = () => setRevision((n) => n + 1);
        window.addEventListener(SAVED_SKILLS_CHANGED_EVENT, refresh);
        window.addEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, refresh);
        return () => {
            window.removeEventListener(SAVED_SKILLS_CHANGED_EVENT, refresh);
            window.removeEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, refresh);
        };
    }, []);

    useEffect(() => {
        if (!open || !query.trim()) return;
        void ensureLocalFileSkillIndex()
            .then(() => setRevision((n) => n + 1))
            .catch(() => undefined);
    }, [open, query]);

    const matched = useMemo(() => {
        void revision;
        const cached = filterBrowsableSkills(getSavedSkills().map(toBrowsableCachedSkill), query);
        const local = filterBrowsableSkills(getLocalFileSkillIndex(), query).map(toBrowsableLocalFileSkill);
        return [...cached, ...local].slice(0, LOCAL_FILE_SKILL_SLASH_LIMIT);
    }, [query, revision]);

    const measurePosition = useCallback(() => {
        const ta = textareaRef.current;
        if (!ta) return { left: 24, top: 120 };
        return computeAtMentionDropdownPosition(
            getTextareaCaretClientRect(ta),
            ta.getBoundingClientRect(),
            undefined,
            undefined,
            menuRef.current?.offsetHeight,
        );
    }, [textareaRef]);

    const close = useCallback(() => {
        openRef.current = false;
        setOpen(false);
        setQuery('');
        setActiveIndex(0);
    }, []);

    const syncFromInput = useCallback(
        (text: string, cursorPos: number) => {
            if (!enabled) {
                close();
                return false;
            }
            const nextQuery = getSlashSkillQuery(text, cursorPos);
            if (nextQuery === null) {
                if (openRef.current) close();
                return false;
            }
            setQuery(nextQuery);
            setActiveIndex(0);
            if (!openRef.current) {
                openRef.current = true;
                setOpen(true);
            }
            requestAnimationFrame(() => setPosition(measurePosition()));
            return true;
        },
        [close, enabled, measurePosition],
    );

    const selectSkill = useCallback(
        (skill: BrowsableSkillItem) => {
            const ta = textareaRef.current;
            const cursor = ta?.selectionStart ?? chatInput.length;
            const stripped = removeActiveSlashSkillFromText(chatInput, cursor);
            if (stripped.text !== chatInput) onSetChatInput(stripped.text);
            onSelectSkill(skill);
            close();
            requestAnimationFrame(() => {
                const next = textareaRef.current;
                if (!next) return;
                next.focus({ preventScroll: true });
                next.setSelectionRange(stripped.cursor, stripped.cursor);
            });
        },
        [chatInput, close, onSelectSkill, onSetChatInput, textareaRef],
    );

    const handleKeyDown = useCallback(
        (event: KeyboardEvent<HTMLTextAreaElement>) => {
            if (!openRef.current) return false;
            if (event.nativeEvent.isComposing || event.keyCode === 229) return false;
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return true;
            }
            if (matched.length === 0) return false;
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((prev) => (prev + 1) % matched.length);
                return true;
            }
            if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((prev) => (prev - 1 + matched.length) % matched.length);
                return true;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                const skill = matched[activeIndex];
                if (skill) selectSkill(skill);
                return true;
            }
            return false;
        },
        [activeIndex, close, matched, selectSkill],
    );

    useEffect(() => {
        if (!open) return;
        const handlePointerDownOutside = (event: PointerEvent) => {
            const target = event.target;
            if (!target || !(target instanceof Element)) return;
            if (target.closest('[data-chat-skill-slash-menu]')) return;
            if (textareaRef.current?.contains(target)) return;
            close();
        };
        window.addEventListener('pointerdown', handlePointerDownOutside, true);
        return () => window.removeEventListener('pointerdown', handlePointerDownOutside, true);
    }, [close, open, textareaRef]);

    useEffect(() => {
        if (activeIndex < matched.length) return;
        setActiveIndex(matched.length > 0 ? matched.length - 1 : 0);
    }, [activeIndex, matched.length]);

    return {
        open,
        query,
        matched,
        activeIndex,
        position,
        menuRef,
        setActiveIndex,
        syncFromInput,
        handleKeyDown,
        selectSkill,
        close,
    };
}
