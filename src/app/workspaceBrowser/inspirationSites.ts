import sites from './inspiration-sites.json';

export type InspirationCategory = 'filmMotion' | 'visualDesign' | 'brandCreative' | 'architectureProduct' | 'aiTools';

export type InspirationSite = {
    id: string;
    title: string;
    url: string;
    region: 'domestic' | 'overseas';
    category: InspirationCategory;
};

export const INSPIRATION_CATEGORIES: Array<{ id: InspirationCategory; name: string; accent: string }> = [
    { id: 'filmMotion', name: '影视动态', accent: '#9ca3af' },
    { id: 'visualDesign', name: '视觉设计', accent: '#4ade80' },
    { id: 'brandCreative', name: '品牌创意', accent: '#f87171' },
    { id: 'architectureProduct', name: '建筑与产品', accent: '#a78bfa' },
    { id: 'aiTools', name: 'AI', accent: '#60a5fa' },
];

export const INSPIRATION_SITES = sites as InspirationSite[];

/** 本地首字标记。不要请求 Google favicon：缺图标会 404，Edge 还会对 gstatic 报 Tracking Prevention。 */
export function siteMark(title: string, url = ''): string {
    const text = title.trim();
    if (text && !/^https?:/i.test(text)) return text.slice(0, 1).toUpperCase();
    try {
        const host = new URL(url).hostname.replace(/^www\./, '');
        return (host.slice(0, 1) || '#').toUpperCase();
    } catch {
        return '#';
    }
}

export function pickInspirationGroups(count = 4): Record<InspirationCategory, InspirationSite[]> {
    const out = {} as Record<InspirationCategory, InspirationSite[]>;
    for (const cat of INSPIRATION_CATEGORIES) {
        const pool = INSPIRATION_SITES.filter((site) => site.category === cat.id);
        const picks: InspirationSite[] = [];
        const rest = [...pool];
        while (rest.length && picks.length < count) {
            picks.push(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]);
        }
        out[cat.id] = picks;
    }
    return out;
}
