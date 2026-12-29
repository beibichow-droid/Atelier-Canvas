import { ArrowRight, RotateCw, Search } from 'lucide-react';
import type { RefObject } from 'react';
import brandLogoDark from '../../assets/brand-logo-dark.png';
import brandLogoLight from '../../assets/brand-logo.png';
import { siteMark, type InspirationSite } from './inspirationSites';
import type { BookmarkItem } from './workspaceBrowserBookmarks';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

function siteHost(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./i, '');
    } catch {
        return '';
    }
}

export function WorkspaceBrowserHome({
    isDark,
    groups,
    bookmarks = [],
    showSearch = false,
    inputRef,
    query = '',
    onQueryChange,
    onSubmit,
    onShuffle,
    onOpen,
}: {
    isDark: boolean;
    groups: Record<string, InspirationSite[]>;
    bookmarks?: BookmarkItem[];
    showSearch?: boolean;
    inputRef?: RefObject<HTMLInputElement>;
    query?: string;
    onQueryChange?: (value: string) => void;
    onSubmit?: () => void;
    onShuffle: () => void;
    onOpen: (url: string, title: string) => void;
}) {
    useUiLanguage();
    const hasQuery = query.trim().length > 0;
    const inspiration = Object.values(groups).flat();

    const bookmarkCard = ({ url, title }: BookmarkItem) => {
        const host = siteHost(url);
        return (
            <button key={url} type="button" className="wsb-bookmark-card" title={title} onClick={() => onOpen(url, title)}>
                <span className="wsb-bookmark-logo" aria-hidden>{siteMark(title, url)}</span>
                <span className="wsb-bookmark-meta">
                    <span className="wsb-bookmark-title">{title}</span>
                    {host ? <span className="wsb-bookmark-host">{host}</span> : null}
                </span>
            </button>
        );
    };

    const siteChip = ({ url, title }: BookmarkItem) => (
        <button key={url} type="button" className="wsb-chip" title={title} onClick={() => onOpen(url, title)}>
            <span className="wsb-chip-logo" aria-hidden>{siteMark(title, url)}</span>
            <span className="wsb-chip-title">{title}</span>
        </button>
    );

    return (
        <div className="wsb-home">
            <div className="wsb-home-inner">
                <img className="wsb-home-mark" src={isDark ? brandLogoLight : brandLogoDark} alt="" draggable={false} />
                {showSearch ? (
                    <form
                        className="wsb-home-search"
                        onSubmit={(e) => {
                            e.preventDefault();
                            onSubmit?.();
                        }}
                    >
                        <Search size={15} strokeWidth={1.75} className="wsb-home-search-icon" aria-hidden />
                        <input
                            ref={inputRef}
                            value={query}
                            placeholder={tUi("搜索一下或输入链接")}
                            spellCheck={false}
                            onChange={(e) => onQueryChange?.(e.target.value)}
                        />
                        {hasQuery ? (
                            <button type="submit" className="wsb-home-search-go" aria-label={tUi("打开")}>
                                <ArrowRight size={14} strokeWidth={2} />
                            </button>
                        ) : null}
                    </form>
                ) : null}
                {bookmarks.length > 0 && (
                    <section className="wsb-home-section">
                        <div className="wsb-home-copy">
                            <h2 className="wsb-home-heading">{tUi("书签")}</h2>
                        </div>
                        <div className="wsb-bookmark-sites">{bookmarks.map(bookmarkCard)}</div>
                    </section>
                )}
                {inspiration.length > 0 && (
                    <section className="wsb-home-section wsb-home-discover">
                        <div className="wsb-home-copy">
                            <h2 className="wsb-home-heading">{tUi("随便看看")}</h2>
                            <button type="button" className="wsb-icon-btn wsb-home-shuffle" title={tUi("换一批")} aria-label={tUi("换一批")} onClick={onShuffle}>
                                <RotateCw size={12} strokeWidth={1.75} />
                            </button>
                        </div>
                        <div className="wsb-sites">{inspiration.map(siteChip)}</div>
                    </section>
                )}
            </div>
        </div>
    );
}
