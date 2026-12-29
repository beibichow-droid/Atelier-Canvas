import { Check, ChevronRight, Moon, Palette, Search, Sparkles, Sun, X } from 'lucide-react';
import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type PointerEvent,
    type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { CanvasBackgroundColorPicker } from '../../components/UI/CanvasBackgroundColorPicker';
import {
    resolveStudioSidebarSurface,
    setStudioSidebarCustomColor,
    setStudioSidebarThemeMode,
    studioSidebarTone,
    useStudioSidebarTheme,
    type StudioSidebarThemeMode,
} from './studioSidebarTheme';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { STUDIO_DESIGN_THEMES, studioDesignTheme, type StudioDesignThemeId } from './studioDesignThemes';
import './studioThemePicker.css';
import { StudioThemeMotif } from './StudioThemeMotif';


const SIDEBAR_COLOR_PRESETS = ['#191919', '#ffffff', '#111113', '#f4f4f5', '#1e293b', '#dbeafe'] as const;

type ThemeCategoryId = 'all' | 'featured' | 'dark' | 'light' | 'paper' | 'digital' | 'art';
type StageSurfaceMode = 'canvas' | 'home';

const FEATURED_IDS: readonly StudioDesignThemeId[] = [
    'original', 'paper', 'ink', 'risograph', 'blueprint', 'art-deco',
    'minimal', 'glass-product', 'dark-keynote', 'music', 'watercolor', 'hd-2d',
];

const PAPER_IDS = new Set<StudioDesignThemeId>([
    'paper', 'ink', 'risograph', 'ukiyoe', 'papercut-red', 'paper-lantern',
    'silkscreen-poster', 'engraving', 'woodcut', 'halftone-dossier', 'paper-popup',
    'shadow-puppet', 'one-line', 'crayon-book',
]);

const DIGITAL_IDS = new Set<StudioDesignThemeId>([
    'cyber', 'ascii-crt', 'pixel-rpg', 'dark-keynote', 'living-screencast',
    'hologram-hud', 'glass-product', 'swiss-motion', 'dataviz', 'iso-infographic', 'blueprint',
]);

const CATEGORIES: readonly { id: ThemeCategoryId; label: string }[] = [
    { id: 'all', label: '全部' },
    { id: 'featured', label: '精选' },
    { id: 'dark', label: '深色' },
    { id: 'light', label: '浅色' },
    { id: 'paper', label: '纸感版画' },
    { id: 'digital', label: '数字科技' },
    { id: 'art', label: '艺术影视' },
];

type ThemeEntry = [StudioDesignThemeId, typeof STUDIO_DESIGN_THEMES[StudioDesignThemeId]];

type PreviewSpec = {
    id: StudioDesignThemeId | null;
    name: string;
    description: string;
    tone: 'dark' | 'light';
    heading: string;
    shell: string;
    background: string;
    surface: string;
    raised: string;
    ink: string;
    secondary: string;
    muted: string;
    border: string;
    accent: string;
    onAccent: string;
    decoration: string;
    frame: string;
    radius: number;
};

function matchesCategory(id: StudioDesignThemeId, category: ThemeCategoryId): boolean {
    const preset = STUDIO_DESIGN_THEMES[id];
    if (category === 'all') return true;
    if (category === 'featured') return FEATURED_IDS.includes(id);
    if (category === 'dark') return preset.tone === 'dark';
    if (category === 'light') return preset.tone === 'light';
    if (category === 'paper') return PAPER_IDS.has(id);
    if (category === 'digital') return DIGITAL_IDS.has(id);
    return !PAPER_IDS.has(id) && !DIGITAL_IDS.has(id);
}

function resolveShowcaseSpec(targetId: StudioDesignThemeId | null, mode: StudioSidebarThemeMode, customColor: string): PreviewSpec {
    const activePreset = targetId ? STUDIO_DESIGN_THEMES[targetId] : studioDesignTheme(mode);
    if (activePreset) {
        const id = (targetId ?? mode) as StudioDesignThemeId;
        return {
            id,
            name: activePreset.name,
            description: activePreset.description,
            tone: activePreset.tone,
            heading: activePreset.heading,
            shell: activePreset.shell,
            background: activePreset.background,
            surface: activePreset.surface,
            raised: activePreset.raised,
            ink: activePreset.ink,
            secondary: activePreset.secondary,
            muted: activePreset.muted,
            border: activePreset.border,
            accent: activePreset.accent,
            onAccent: activePreset.onAccent,
            decoration: activePreset.decoration,
            frame: activePreset.frame,
            radius: activePreset.radius,
        };
    }
    const surface = resolveStudioSidebarSurface({ mode, customColor });
    const isDark = studioSidebarTone(surface) === 'dark';
    return {
        id: null,
        name: mode === 'light' ? '浅色' : mode === 'custom' ? '自定义' : '深色',
        description: mode === 'custom'
            ? `统一纯色外观（${customColor.toUpperCase()}）`
            : mode === 'light'
                ? '纯净明亮的统一工作台底色'
                : '克制沉稳的统一深色工作台底色',
        tone: isDark ? 'dark' : 'light',
        heading: '"Microsoft YaHei", system-ui, sans-serif',
        shell: surface,
        background: isDark ? '#0b0b0d' : '#f4f4f5',
        surface: isDark ? '#18181b' : '#ffffff',
        raised: isDark ? '#242429' : '#ededf0',
        ink: isDark ? '#fafafa' : '#18181b',
        secondary: isDark ? '#d4d4d8' : '#3f3f46',
        muted: isDark ? '#8b8b93' : '#71717a',
        border: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(24,24,27,0.1)',
        accent: isDark ? '#fafafa' : '#18181b',
        onAccent: isDark ? '#111113' : '#fafafa',
        decoration: isDark ? '#a1a1aa' : '#52525b',
        frame: 'soft',
        radius: 12,
    };
}

function ThemeIconButton({
    mode,
    active,
    label,
    onSelect,
    children,
}: {
    mode: Exclude<StudioSidebarThemeMode, 'custom'>;
    active: boolean;
    label: string;
    onSelect: () => void;
    children: ReactNode;
}) {
    useUiLanguage();
    return (
        <button
            type="button"
            aria-pressed={active}
            aria-label={label}
            title={label}
            data-mode={mode}
            className={`studio-sidebar-theme-btn${active ? ' is-active' : ''}`}
            onClick={onSelect}
        >
            {children}
            <span>{label}</span>
        </button>
    );
}

export function StudioSidebarThemeBar({
    isDarkChrome,
    showLabel = true,
    popupAlign = 'right',
}: {
    isDarkChrome: boolean;
    showLabel?: boolean;
    popupAlign?: 'left' | 'right';
}) {
    useUiLanguage();
    const theme = useStudioSidebarTheme();
    const surface = resolveStudioSidebarSurface(theme);

    return (
        <div
            className={`studio-sidebar-theme-bar${showLabel ? ' is-row' : ' is-compact'}${theme.mode === 'custom' ? ' is-custom' : ''}`}
            data-tone={studioSidebarTone(surface)}
        >
            {showLabel ? (
                <>
                    <span className="studio-nav-ic" aria-hidden>
                        <Palette size={18} strokeWidth={1.75} />
                    </span>
                    <span className="studio-nav-label">{tUi("主题")}</span>
                </>
            ) : null}
            <div className="studio-sidebar-theme-toggles" role="group" aria-label={tUi("纯色外观")}>
                <ThemeIconButton
                    mode="dark"
                    active={theme.mode === 'dark'}
                    label={tUi("深色")}
                    onSelect={() => setStudioSidebarThemeMode('dark')}
                >
                    <Moon size={13.5} strokeWidth={1.75} />
                </ThemeIconButton>
                <ThemeIconButton
                    mode="light"
                    active={theme.mode === 'light'}
                    label={tUi("浅色")}
                    onSelect={() => setStudioSidebarThemeMode('light')}
                >
                    <Sun size={13.5} strokeWidth={1.75} />
                </ThemeIconButton>
                <div
                    className={`studio-sidebar-theme-custom${theme.mode === 'custom' ? ' is-active' : ''}`}
                    onClickCapture={() => {
                        if (theme.mode !== 'custom') setStudioSidebarThemeMode('custom');
                    }}
                >
                    <CanvasBackgroundColorPicker
                        isDark={isDarkChrome}
                        title={tUi("自定义颜色")}
                        triggerLabel={tUi("自定义")}
                        pressed={theme.mode === 'custom'}
                        size="sm"
                        placement="above"
                        popupAlign={popupAlign}
                        portal={false}
                        canvasBackgroundColor={theme.customColor}
                        canvasBackgroundDefaultHex={theme.customColor}
                        onCanvasBackgroundColorChange={setStudioSidebarCustomColor}
                        presets={SIDEBAR_COLOR_PRESETS}
                        recentStorageKey="qiaodoumayi_studio_sidebar_recent_colors"
                        dataTip="自定义颜色"
                    />
                </div>
            </div>
        </div>
    );
}

export function StudioSidebarThemeControl({ onOpen, variant = 'row' }: { onOpen: () => void; variant?: 'row' | 'tile' }) {
    useUiLanguage();
    const theme = useStudioSidebarTheme();
    const preset = studioDesignTheme(theme.mode);
    const label = tUi(preset?.name ?? (theme.mode === 'dark' ? '暗色' : theme.mode === 'light' ? '亮色' : '自定义颜色'));
    if (variant === 'tile') {
        return <button type="button" className="studio-profile-tile studio-theme-entry" onClick={onOpen} aria-haspopup="dialog">
            <span className="studio-profile-icon-well" aria-hidden>
                <svg className="profile-icon-palette" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
                    <circle className="profile-palette-dot is-d1" cx="6.5" cy="12.5" r=".55" fill="currentColor" />
                    <circle className="profile-palette-dot is-d2" cx="8.5" cy="7.5" r=".55" fill="currentColor" />
                    <circle className="profile-palette-dot is-d3" cx="13.5" cy="6.5" r=".55" fill="currentColor" />
                    <circle className="profile-palette-dot is-d4" cx="17.5" cy="10.5" r=".55" fill="currentColor" />
                </svg>
            </span>
            <span className="studio-profile-tile-text">
                <strong>{tUi('主题')}</strong>
                <small>{label}</small>
            </span>
        </button>;
    }
    return <button type="button" className="creator-menu-row studio-theme-entry" onClick={onOpen} aria-haspopup="dialog">
        <Palette size={14} strokeWidth={1.5} /><span>{tUi('主题')}</span><small>{label}</small><ChevronRight size={12} strokeWidth={1.6} />
    </button>;
}

/** 轻量 memo 卡片缩略图：避免悬停切换时重复渲染全部 50 张卡片 */
const ThemeCardArt = memo(function ThemeCardArt({ id }: { id: StudioDesignThemeId }) {
    const preset = STUDIO_DESIGN_THEMES[id];
    const radius = Math.min(Math.max(preset.radius * 0.65, 2), 9);
    return (
        <span className="studio-theme-preview" aria-hidden="true">
            <span className="studio-theme-preview-glow" />
            <svg viewBox="0 0 240 150" fill="none">
                <rect x="0" y="0" width="32" height="150" fill="var(--preview-shell)" />
                <path d="M32 0v150" stroke="var(--preview-line)" strokeOpacity=".7" />
                <circle cx="16" cy="20" r="5" fill="var(--preview-accent)" fillOpacity=".92" />
                <rect x="11" y="42" width="10" height="10" rx="3" fill="var(--preview-ink)" fillOpacity=".82" />
                <rect x="12" y="62" width="8" height="8" rx="2.5" fill="var(--preview-ink)" fillOpacity=".22" />
                <rect x="12" y="79" width="8" height="8" rx="2.5" fill="var(--preview-ink)" fillOpacity=".22" />
                <rect x="12" y="96" width="8" height="8" rx="2.5" fill="var(--preview-ink)" fillOpacity=".15" />

                <g transform="translate(132 0) scale(.68)" color="var(--preview-accent)" opacity=".34" style={{ '--studio-motif-decoration': 'var(--preview-decoration)' } as CSSProperties}>
                    <StudioThemeMotif theme={id} />
                </g>

                {preset.frame === 'offset' && (
                    <path d="M53 103h73V45m18 79h80V66" stroke="var(--preview-decoration)" strokeWidth="2.4" strokeOpacity=".6" />
                )}
                <rect x="49" y="41" width="73" height="58" rx={radius} fill="var(--preview-surface)" stroke="var(--preview-line)" />
                <rect x="140" y="62" width="80" height="60" rx={radius} fill="var(--preview-surface)" stroke="var(--preview-line)" />
                {preset.frame === 'double' && (
                    <g stroke="var(--preview-line)" strokeOpacity=".8">
                        <rect x="52.5" y="44.5" width="66" height="51" rx={Math.max(1, radius - 2)} />
                        <rect x="143.5" y="65.5" width="73" height="53" rx={Math.max(1, radius - 2)} />
                    </g>
                )}
                {preset.frame === 'ruled' && (
                    <path d="M55 42h61M146 63h68" stroke="var(--preview-decoration)" strokeWidth="2" strokeLinecap="round" />
                )}
                <path d="M122 70c10 0 8 22 18 22" stroke="var(--preview-accent)" strokeWidth="1.4" strokeOpacity=".85" />

                <rect x="60" y="54" width="34" height="4" rx="2" fill="var(--preview-ink)" fillOpacity=".68" />
                <rect x="60" y="65" width="50" height="2.6" rx="1.3" fill="var(--preview-ink)" fillOpacity=".24" />
                <rect x="60" y="72" width="42" height="2.6" rx="1.3" fill="var(--preview-ink)" fillOpacity=".18" />
                <rect x="60" y="83" width="18" height="6" rx="3" fill="var(--preview-decoration)" fillOpacity=".78" />

                <rect x="151" y="75" width="48" height="4" rx="2" fill="var(--preview-ink)" fillOpacity=".62" />
                <rect x="151" y="86" width="56" height="2.6" rx="1.3" fill="var(--preview-ink)" fillOpacity=".22" />
                <rect x="172" y="102" width="37" height="9" rx="4.5" fill="var(--preview-accent)" />
            </svg>
        </span>
    );
});

const ThemeChoiceCard = memo(function ThemeChoiceCard({
    id,
    name,
    description,
    shell,
    background,
    surface,
    border,
    ink,
    accent,
    onAccent,
    decoration,
    selected,
    onHover,
    onSelect,
}: {
    id: StudioDesignThemeId;
    name: string;
    description: string;
    shell: string;
    background: string;
    surface: string;
    border: string;
    ink: string;
    accent: string;
    onAccent: string;
    decoration: string;
    selected: boolean;
    onHover: (id: StudioDesignThemeId) => void;
    onSelect: (id: StudioDesignThemeId) => void;
}) {
    const style = useMemo(() => ({
        '--preview-shell': shell,
        '--preview-bg': background,
        '--preview-surface': surface,
        '--preview-line': border,
        '--preview-ink': ink,
        '--preview-accent': accent,
        '--preview-on-accent': onAccent,
        '--preview-decoration': decoration,
    }) as CSSProperties, [shell, background, surface, border, ink, accent, onAccent, decoration]);

    return (
        <button
            type="button"
            className="studio-theme-choice"
            data-preset={id}
            title={description}
            aria-pressed={selected}
            onPointerEnter={() => onHover(id)}
            onFocus={() => onHover(id)}
            onClick={() => onSelect(id)}
            style={style}
        >
            <ThemeCardArt id={id} />
            {selected && (
                <span className="studio-theme-check" aria-hidden="true">
                    <Check strokeWidth={3} />
                </span>
            )}
            <span className="studio-theme-choice-meta">
                <span className="studio-theme-choice-title">{name}</span>
                <span className="studio-theme-choice-dots" aria-hidden="true">
                    <i style={{ background }} />
                    <i style={{ background: accent }} />
                    <i style={{ background: decoration }} />
                </span>
            </span>
        </button>
    );
});

const ThemeGalleryGrid = memo(function ThemeGalleryGrid({
    choices,
    activeMode,
    onHover,
    onHoverLeave,
    onSelect,
}: {
    choices: ThemeEntry[];
    activeMode: StudioSidebarThemeMode;
    onHover: (id: StudioDesignThemeId) => void;
    onHoverLeave: () => void;
    onSelect: (id: StudioDesignThemeId) => void;
}) {
    useUiLanguage();
    return (
        <div
            className="studio-theme-choices"
            role="group"
            aria-label={tUi('全局主题')}
            onPointerLeave={onHoverLeave}
        >
            {choices.map(([id, preset]) => (
                <ThemeChoiceCard
                    key={id}
                    id={id}
                    name={tUi(preset.name)}
                    description={tUi(preset.description)}
                    shell={preset.shell}
                    background={preset.background}
                    surface={preset.surface}
                    border={preset.border}
                    ink={preset.ink}
                    accent={preset.accent}
                    onAccent={preset.onAccent}
                    decoration={preset.decoration}
                    selected={activeMode === id}
                    onHover={onHover}
                    onSelect={onSelect}
                />
            ))}
            {!choices.length && (
                <p className="studio-theme-empty">{tUi('没有找到匹配的主题')}</p>
            )}
        </div>
    );
});

/** 左侧真实感微缩工作台预览：支持切换「画布」与「主页」两种实景氛围 */
const ThemeShowcaseStage = memo(function ThemeShowcaseStage({
    spec,
    surfaceMode,
}: {
    spec: PreviewSpec;
    surfaceMode: StageSurfaceMode;
}) {
    useUiLanguage();
    const radius = Math.min(Math.max(spec.radius * 0.55, 2), 9);
    const frameRadius = Math.min(Math.max(spec.radius * 0.5, 4), 10);

    return (
        <div
            className={`studio-theme-stage is-${surfaceMode}`}
            data-tone={spec.tone}
            data-preset={spec.id ?? undefined}
            style={{
                '--stage-shell': spec.shell,
                '--stage-bg': spec.background,
                '--stage-surface': spec.surface,
                '--stage-raised': spec.raised,
                '--stage-ink': spec.ink,
                '--stage-secondary': spec.secondary,
                '--stage-muted': spec.muted,
                '--stage-line': spec.border,
                '--stage-accent': spec.accent,
                '--stage-on-accent': spec.onAccent,
                '--stage-decoration': spec.decoration,
                '--stage-heading': spec.heading,
            } as CSSProperties}
            aria-hidden="true"
        >
            {/* 顶部微缩窗口栏 */}
            <div className="st-mini-titlebar">
                <span className="st-mini-fold" />
                <span className="st-mini-win-title">Atelier 1.4</span>
                <span className="st-mini-win-dots"><i /><i /><i /></span>
            </div>

            <div className="st-mini-body">
                {/* 左侧微缩侧栏 */}
                <aside className="st-mini-sidebar">
                    <div className="st-mini-brand">
                        <span className="st-mini-logo" />
                        <i />
                    </div>
                    <div className="st-mini-nav">
                        <span className={surfaceMode === 'home' ? 'is-on' : ''}><b /><i /></span>
                        <span><b /><i /></span>
                        <span className={surfaceMode === 'canvas' ? 'is-on' : ''}><b /><i /></span>
                    </div>
                    <div className="st-mini-tree">
                        <em />
                        <span><i /></span>
                        <span><i className="is-short" /></span>
                        <span><i /></span>
                    </div>
                    <div className="st-mini-avatar" />
                </aside>

                {/* 主工作区 */}
                <div className="st-mini-main" style={{ borderTopLeftRadius: frameRadius }}>
                    {spec.id && (
                        <svg className="st-mini-motif" viewBox="0 0 150 110" fill="none">
                            <g color="var(--stage-accent)" style={{ '--studio-motif-decoration': 'var(--stage-decoration)' } as CSSProperties}>
                                <StudioThemeMotif theme={spec.id} />
                            </g>
                        </svg>
                    )}

                    {surfaceMode === 'canvas' ? (
                        <div className="st-mini-canvas">
                            {/* 顶部浏览器胶囊 */}
                            <div className="st-mini-browser-pill">
                                <span />
                                <i />
                            </div>

                            {/* 节点连线 */}
                            <svg className="st-mini-wires" viewBox="0 0 222 169" fill="none" preserveAspectRatio="none">
                                <path d="M78 54 C98 54, 98 76, 118 76" stroke="var(--stage-accent)" strokeWidth="1.3" strokeOpacity="0.72" />
                                <path d="M78 108 C98 108, 98 88, 118 88" stroke="var(--stage-decoration)" strokeWidth="1.2" strokeOpacity="0.65" />
                            </svg>

                            {/* 参考图节点 */}
                            <div className="st-mini-node is-image" style={{ borderRadius: radius }}>
                                <div className="st-mini-node-art">
                                    <span className="st-mini-art-sun" />
                                    <span className="st-mini-art-hill" />
                                </div>
                                <div className="st-mini-node-foot"><i /></div>
                            </div>

                            {/* 提示词节点 */}
                            <div className="st-mini-node is-prompt" style={{ borderRadius: radius }}>
                                <span className="st-mini-node-cap"><b />{tUi('提示词')}</span>
                                <i className="is-w85" />
                                <i className="is-w60" />
                            </div>

                            {/* 生成结果节点 */}
                            <div className="st-mini-node is-output" style={{ borderRadius: radius }}>
                                <div className="st-mini-output-head">
                                    <strong style={{ fontFamily: spec.heading }}>{tUi('画面')}</strong>
                                    <span className="st-mini-badge">4K</span>
                                </div>
                                <div className="st-mini-output-img" />
                                <div className="st-mini-output-bar">
                                    <i />
                                    <span className="st-mini-cta">{tUi('生成')}</span>
                                </div>
                            </div>

                            {/* 左下浮动工具条 */}
                            <div className="st-mini-dock">
                                <span className="is-plus">+</span>
                                <span />
                                <span />
                            </div>

                            {/* 右下悬浮球 */}
                            <span className="st-mini-orb" />
                        </div>
                    ) : (
                        <div className="st-mini-home">
                            <span className="st-mini-home-kicker">ATELIER STUDIO</span>
                            <strong className="st-mini-home-title" style={{ fontFamily: spec.heading }}>
                                {tUi('今天想创作什么？')}
                            </strong>
                            <div className="st-mini-composer" style={{ borderRadius: Math.max(6, radius + 2) }}>
                                <span className="st-mini-composer-ph">{tUi('描述画面、故事或灵感…')}</span>
                                <div className="st-mini-composer-foot">
                                    <span className="st-mini-composer-tools"><i /><i /><i /></span>
                                    <span className="st-mini-composer-send" />
                                </div>
                            </div>
                            <div className="st-mini-recents">
                                {[0, 1, 2].map((idx) => (
                                    <span key={idx} className="st-mini-recent" style={{ borderRadius: Math.max(4, radius - 1) }}>
                                        <b className={`is-art-${idx}`} />
                                        <i />
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
});

export function StudioThemeDialog({ onClose }: { onClose: () => void }) {
    useUiLanguage();
    const theme = useStudioSidebarTheme();
    const dialog = useRef<HTMLDialogElement>(null);
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState<ThemeCategoryId>('all');
    const [stageMode, setStageMode] = useState<StageSurfaceMode>('canvas');
    const [hoveredId, setHoveredId] = useState<StudioDesignThemeId | null>(null);
    const hoverFrame = useRef<number>(0);
    const pendingHover = useRef<StudioDesignThemeId | null>(null);

    const allEntries = useMemo(
        () => Object.entries(STUDIO_DESIGN_THEMES) as ThemeEntry[],
        [],
    );

    const categoryCounts = useMemo(() => {
        const counts = {} as Record<ThemeCategoryId, number>;
        for (const cat of CATEGORIES) {
            counts[cat.id] = allEntries.filter(([id]) => matchesCategory(id, cat.id)).length;
        }
        return counts;
    }, [allEntries]);

    const normalizedQuery = query.trim().toLowerCase();
    const choices = useMemo(() => {
        return allEntries.filter(([id, preset]) => {
            if (!normalizedQuery && !matchesCategory(id, category)) return false;
            if (!normalizedQuery) return true;
            return `${id} ${preset.sourceStyle} ${preset.name} ${tUi(preset.name)} ${preset.description}`
                .toLowerCase()
                .includes(normalizedQuery);
        });
    }, [allEntries, category, normalizedQuery]);

    const activePresetId = studioDesignTheme(theme.mode) ? (theme.mode as StudioDesignThemeId) : null;
    const showcase = useMemo(
        () => resolveShowcaseSpec(hoveredId ?? activePresetId, theme.mode, theme.customColor),
        [hoveredId, activePresetId, theme.mode, theme.customColor],
    );
    const isShowcaseApplied = showcase.id !== null ? theme.mode === showcase.id : true;

    const handleHover = useCallback((id: StudioDesignThemeId) => {
        pendingHover.current = id;
        if (hoverFrame.current) return;
        hoverFrame.current = requestAnimationFrame(() => {
            hoverFrame.current = 0;
            const next = pendingHover.current;
            setHoveredId(prev => (prev === next ? prev : next));
        });
    }, []);

    const handleHoverLeave = useCallback(() => {
        if (hoverFrame.current) {
            cancelAnimationFrame(hoverFrame.current);
            hoverFrame.current = 0;
        }
        pendingHover.current = null;
        setHoveredId(null);
    }, []);

    const handleSelect = useCallback((id: StudioDesignThemeId) => {
        setStudioSidebarThemeMode(id);
    }, []);

    const backdropDown = useRef(false);
    const isBackdrop = (event: PointerEvent<HTMLDialogElement>) => event.target === event.currentTarget;

    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        const element = dialog.current!;
        const root = document.documentElement;
        root.dataset.studioThemeDialogOpen = 'true';
        element.showModal();
        return () => {
            if (hoverFrame.current) cancelAnimationFrame(hoverFrame.current);
            delete root.dataset.studioThemeDialogOpen;
            element.close();
            previous?.focus({ preventScroll: true });
        };
    }, []);

    const swatches = [
        { label: '壳体', color: showcase.shell },
        { label: '画布', color: showcase.background },
        { label: '卡片', color: showcase.surface },
        { label: '强调', color: showcase.accent },
        { label: '点缀', color: showcase.decoration },
    ];

    return createPortal(
        <dialog
            ref={dialog}
            className="studio-theme-dialog"
            data-mode={theme.mode}
            aria-label={tUi('选择全局主题')}
            onCancel={event => { event.preventDefault(); onClose(); }}
            onWheel={event => { event.stopPropagation(); }}
            onPointerMove={event => { event.stopPropagation(); }}
            onContextMenu={event => {
                if (isBackdrop(event as unknown as PointerEvent<HTMLDialogElement>)) event.preventDefault();
                event.stopPropagation();
            }}
            onKeyDown={event => {
                event.stopPropagation();
                if (event.key !== 'Tab') return;
                const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]')).filter(el => el.getClientRects().length);
                const edge = event.shiftKey ? items[0] : items[items.length - 1];
                if (document.activeElement === edge) { event.preventDefault(); items[event.shiftKey ? items.length - 1 : 0]?.focus(); }
            }}
            onPointerDown={event => {
                event.stopPropagation();
                backdropDown.current = isBackdrop(event);
            }}
            onPointerUp={event => {
                event.stopPropagation();
                if (backdropDown.current && isBackdrop(event)) onClose();
                backdropDown.current = false;
            }}
        >
            <section className="studio-theme-sheet">
                <header className="studio-theme-header">
                    <div className="studio-theme-title-block">
                        <span className="studio-theme-eyebrow">ATELIER</span>
                        <h2>{tUi('全局主题')}</h2>
                    </div>
                    <label className="studio-theme-search">
                        <Search size={14} strokeWidth={1.75} />
                        <input
                            aria-label={tUi('搜索主题')}
                            placeholder={tUi('搜索风格，如：水墨、玻璃、蓝图…')}
                            value={query}
                            onChange={event => setQuery(event.target.value)}
                        />
                        {query && (
                            <button
                                type="button"
                                className="studio-theme-search-clear"
                                aria-label={tUi('清空搜索')}
                                onClick={() => setQuery('')}
                            >
                                <X size={12} strokeWidth={2} />
                            </button>
                        )}
                    </label>
                    <button type="button" className="studio-theme-close" aria-label={tUi('关闭')} onClick={onClose}>
                        <X size={17} strokeWidth={1.75} />
                    </button>
                </header>

                <div className="studio-theme-layout">
                    {/* 左侧：实景「画布 / 主页」实时展台 + 色板 + 极简外观切换 */}
                    <aside className="studio-theme-showcase" aria-label={tUi('主题预览')}>
                        <div className="studio-theme-stage-wrap">
                            <ThemeShowcaseStage spec={showcase} surfaceMode={stageMode} />
                            <div className="studio-theme-stage-switch" role="tablist" aria-label={tUi('预览视图')}>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={stageMode === 'canvas'}
                                    className={stageMode === 'canvas' ? 'is-active' : undefined}
                                    onClick={() => setStageMode('canvas')}
                                >
                                    {tUi('画布')}
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={stageMode === 'home'}
                                    className={stageMode === 'home' ? 'is-active' : undefined}
                                    onClick={() => setStageMode('home')}
                                >
                                    {tUi('主页')}
                                </button>
                            </div>
                        </div>

                        <div className="studio-theme-showcase-info">
                            <div className="studio-theme-showcase-head">
                                <h3 style={{ fontFamily: showcase.heading }}>{tUi(showcase.name)}</h3>
                                <span className={`studio-theme-status${isShowcaseApplied ? ' is-applied' : ''}`}>
                                    {isShowcaseApplied ? (
                                        <>
                                            <Check size={11} strokeWidth={2.5} />
                                            {tUi('当前使用')}
                                        </>
                                    ) : (
                                        tUi('预览中')
                                    )}
                                </span>
                            </div>
                            <p className="studio-theme-showcase-desc">{tUi(showcase.description)}</p>
                            <div className="studio-theme-swatches" aria-label={tUi('配色方案')}>
                                {swatches.map(swatch => (
                                    <span key={swatch.label} className="studio-theme-swatch" title={`${tUi(swatch.label)} ${swatch.color.toUpperCase()}`}>
                                        <i style={{ background: swatch.color }} />
                                        <small>{tUi(swatch.label)}</small>
                                    </span>
                                ))}
                            </div>
                            {showcase.id && !isShowcaseApplied && (
                                <button
                                    type="button"
                                    className="studio-theme-apply-btn"
                                    style={{ background: showcase.accent, color: showcase.onAccent }}
                                    onClick={() => setStudioSidebarThemeMode(showcase.id!)}
                                >
                                    {tUi('应用「{0}」', tUi(showcase.name))}
                                </button>
                            )}
                        </div>

                        <div className="studio-theme-base">
                            <div className="studio-theme-base-heading">
                                <strong>{tUi('纯色外观')}</strong>
                                <span>{tUi('统一底色')}</span>
                            </div>
                            <StudioSidebarThemeBar
                                isDarkChrome={studioSidebarTone(resolveStudioSidebarSurface(theme)) === 'dark'}
                                showLabel={false}
                                popupAlign="left"
                            />
                        </div>
                    </aside>

                    {/* 右侧：分类筛选 + 高性能 memo 三列画廊网格 */}
                    <div className="studio-theme-gallery">
                        <div className="studio-theme-tabs-bar">
                            <div className="studio-theme-tabs" role="tablist" aria-label={tUi('主题分类')}>
                                {CATEGORIES.map(cat => {
                                    const active = !normalizedQuery && category === cat.id;
                                    return (
                                        <button
                                            key={cat.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={active}
                                            className={`studio-theme-tab${active ? ' is-active' : ''}`}
                                            onClick={() => {
                                                setQuery('');
                                                setCategory(cat.id);
                                            }}
                                        >
                                            {cat.id === 'featured' && <Sparkles size={11} strokeWidth={1.8} />}
                                            <span>{tUi(cat.label)}</span>
                                            <em>{categoryCounts[cat.id]}</em>
                                        </button>
                                    );
                                })}
                            </div>
                            {normalizedQuery && (
                                <span className="studio-theme-result-count" aria-live="polite">
                                    {choices.length} / {allEntries.length}
                                </span>
                            )}
                        </div>

                        <ThemeGalleryGrid
                            choices={choices}
                            activeMode={theme.mode}
                            onHover={handleHover}
                            onHoverLeave={handleHoverLeave}
                            onSelect={handleSelect}
                        />
                    </div>
                </div>

                <footer className="studio-theme-footer">
                    <span>{tUi('选择即保存，创作档案与分享卡支持单独切换氛围。')}</span>
                    <button type="button" className="studio-theme-done" onClick={onClose}>{tUi('完成')}</button>
                </footer>
            </section>
        </dialog>,
        document.body,
    );
}
