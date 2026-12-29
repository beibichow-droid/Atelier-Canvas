import { lexer } from 'marked';
import { isInspirationCaseAllowed } from './inspirationSafety';

export type InspirationSource = {
    id: string; name: string; repo: string; model: string; kind: 'image' | 'video';
    path: string; format: 'markdown' | 'banana' | 'gpt' | 'moke' | 'leader' | 'h3' | 'metaso' | 'flova' | 'jimeng' | 'lovart' | 'xyq' | 'pose' | 'costume' | 'handraw' | 'role'; license: string; enabled: boolean;
};
export type InspirationCase = {
    id: string; sourceId: string; title: string; description: string; prompt: string;
    images: string[]; video: string; videoPage?: string; promptSource?: string; author: string; url: string; tags: string[]; nsfw?: boolean;
    poseViews?: { id: string; angle: string; thumbnail: string; image: string }[];
    referenceImage?: { id: string; angle: string; thumbnail: string; image: string };
};
export type SourceSnapshot = { items: InspirationCase[]; syncedAt: number };
export type InspirationLibrary = { version: 1; sources: InspirationSource[]; snapshots: Record<string, SourceSnapshot>; favorites: string[]; mokeAdded?: boolean; mokeSelectionVersion?: number; leaderAdded?: boolean; h3Added?: boolean; h3CatalogVersion?: number; metasoAdded?: boolean; metasoCatalogVersion?: number; flovaAdded?: boolean; flovaCatalogVersion?: number; jimengAdded?: boolean; jimengCatalogVersion?: number; lovartAdded?: boolean; lovartCatalogVersion?: number; xyqAdded?: boolean; xyqCatalogVersion?: number; poseAdded?: boolean; poseCatalogVersion?: number; costumeAdded?: boolean; handrawAdded?: boolean; handrawCatalogVersion?: number; roleAdded?: boolean; roleCatalogVersion?: number; };

export function inspirationCanvasOutput(item: InspirationCase) {
    return { id: item.id, title: item.title, category: '灵感', text: item.prompt, prompt: item.prompt };
}

export const DEFAULT_SOURCES: InspirationSource[] = [
    ['youmind-seedance', 'YouMind Seedance 2.0', 'YouMind-OpenLab/awesome-seedance-2-prompts', 'Seedance', 'video', 'README_zh.md', 'markdown', 'CC BY 4.0'],
    ['banana-quicker', 'Banana Prompt Quicker', 'glidea/banana-prompt-quicker', 'Nano Banana', 'image', 'prompts.json', 'banana', 'MIT'],
    ['freestyle-gpt', 'Freestylefly GPT Image 2', 'freestylefly/awesome-gpt-image-2', 'GPT Image', 'image', 'data/cases.json', 'gpt', 'MIT'],
    ['zerolu-gpt', 'Awesome GPT Image', 'ZeroLu/awesome-gpt-image', 'GPT Image', 'image', 'README.zh-CN.md', 'markdown', 'MIT'],
    ['youmind-gpt', 'YouMind GPT Image 2', 'YouMind-OpenLab/awesome-gpt-image-2', 'GPT Image', 'image', 'README_zh.md', 'markdown', 'CC BY 4.0'],
    ['youmind-banana', 'YouMind Nano Banana Pro', 'YouMind-OpenLab/awesome-nano-banana-pro-prompts', 'Nano Banana', 'image', 'README_zh.md', 'markdown', 'CC BY 4.0'],
    ['zerolu-banana', 'Awesome Nano Banana Pro', 'ZeroLu/awesome-nanobanana-pro', 'Nano Banana', 'image', 'README.md', 'markdown', '见仓库许可'],
    ['picotrex-banana', 'PicoTrex Nano Banana', 'PicoTrex/Awesome-Nano-Banana-images', 'Nano Banana', 'image', 'README.md', 'markdown', 'Apache-2.0'],
    ['youmind-gemini', 'YouMind Gemini 3', 'YouMind-OpenLab/awesome-gemini-3-prompts', 'Gemini', 'image', 'README_zh.md', 'markdown', 'CC BY 4.0'],
    ['youmind-grok', 'YouMind Grok Imagine', 'YouMind-OpenLab/awesome-grok-imagine-prompts', 'Grok', 'video', 'README_zh.md', 'markdown', 'CC BY 4.0'],
    ['moke-skills', 'MOKE 创作精选', 'https://www.mokeaigc.com/skill.html', '创作方法', 'image', '', 'moke', '按原站与作者许可使用'],
    ['leader-image', '立得生图提示词', 'https://www.leaderai.top/#/preset-prompt-page', 'Nano Banana', 'image', 'image_prompt', 'leader', '按立得AI原站与作者许可使用'],
    ['leader-video', '立得视频提示词', 'https://www.leaderai.top/#/preset-prompt-page?type=video', 'Seedance', 'video', 'video_prompt', 'leader', '按立得AI原站与作者许可使用'],
    ['minimax-h3', 'MiniMax H3', 'https://design.minimax.io', 'MiniMax H3', 'video', '', 'h3', 'MiniMax Design 官方 Skill，使用时保留出处'],
    ['metaso-h3', '秘塔 H3', 'https://metaso.cn/minimax-h3', '秘塔 H3', 'video', '', 'metaso', '按秘塔原站与作者许可使用，保留案例及提示词出处'],
    ['flova-skills', 'Flova', 'https://flova.tv/zh-CN/skill/', 'Flova', 'video', '', 'flova', 'Flova 公开 Skill，使用时保留出处'],
    ['jimeng-skills', 'Jimeng', 'https://jimeng.jianying.com/ai-tool/explore', 'Jimeng', 'video', '', 'jimeng', '即梦技能广场公开内容，使用时保留出处'],
    ['lovart-skills', 'Lovart', 'https://www.lovart.ai/zh/skills', 'Lovart', 'image', '', 'lovart', 'Lovart 技能广场公开内容，使用时保留出处'],
    ['xyq-skills', '小云雀', 'https://xyq.jianying.com/skill', '小云雀', 'video', '', 'xyq', '小云雀技能商店公开内容，使用时保留出处'],
    ['ai-pose-gallery', 'AI 姿势参考', 'anhao/ai-pose-gallery-zh', '姿势参考', 'image', 'data/pose-zh.json', 'pose', '图片及原始数据归ギア所有，仅限非商业用途；代码 MIT 不覆盖素材'],
    ['ai-costume-gallery', 'AI 服装参考', 'https://ai-costume-gallery.pages.dev/', '服装参考', 'image', '', 'costume', '原站允许作品创作、商用及编辑参考；禁止再分发、转载或转售图片数据'],
    ['nopree-role', 'NoPreeRole 角色库', 'https://role.nopree.com/roles/', '角色参考', 'image', '', 'role', '原站说明图片可免费用于短剧、广告和其他商业项目；图片由 AI 生成，不代表真实的人'],
    ['handraw-style', '手绘风格库', 'yang0/handraw-style', '手绘风格', 'image', 'skills/handdraw-style-prompter/references/styles.json', 'handraw', '使用时请保留作者 yang0 与原仓库 https://github.com/yang0/handraw-style'],
].map(([id, name, repo, model, kind, path, format, license]) => ({ id, name, repo, model, kind, path, format, license, enabled: true } as InspirationSource));

export function emptyLibrary(): InspirationLibrary {
    return { version: 1, sources: DEFAULT_SOURCES.map(source => ({ ...source })), snapshots: {}, favorites: [] };
}

export function githubRepo(input: string): string {
    const value = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(value) || value.split('/').some(part => part === '.' || part === '..')) throw new Error('请输入 GitHub 仓库地址，例如 https://github.com/作者/仓库');
    return value;
}

export function sourceUrl(source: InspirationSource): string {
    if (source.format === 'costume') return 'https://ai-costume-gallery.pages.dev/';
    if (source.format === 'role') return 'https://role.nopree.com/roles/';
    if (source.format === 'moke') return 'https://www.mokeaigc.com/skill.html';
    if (source.format === 'leader' || source.format === 'h3' || source.format === 'metaso' || source.format === 'flova' || source.format === 'jimeng' || source.format === 'lovart' || source.format === 'xyq') return source.repo;
    return `https://github.com/${githubRepo(source.repo)}`;
}
export function sourceDataUrl(source: InspirationSource): string {
    if (!/^[\w./-]+$/.test(source.path) || source.path.includes('..')) throw new Error('来源文件路径无效');
    return `https://raw.githubusercontent.com/${githubRepo(source.repo)}/HEAD/${source.path}`;
}

export function safeUrl(value: string, base?: string): string {
    if (!value.trim()) return '';
    try {
        const url = new URL(value.replace(/&amp;/g, '&'), base);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
}

function plain(value: string): string {
    return value.replace(/<[^>]+>/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim();
}
function hash(value: string): string {
    let n = 2166136261;
    for (let i = 0; i < value.length; i++) n = Math.imul(n ^ value.charCodeAt(i), 16777619);
    return (n >>> 0).toString(36);
}
function string(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }
function strings(value: unknown): string[] { return Array.isArray(value) ? value.map(string).filter(Boolean) : []; }

export function parseInspirationSource(source: InspirationSource, text: string): InspirationCase[] {
    const base = sourceDataUrl(source);
    const repoUrl = sourceUrl(source);
    const items: InspirationCase[] = [];
    const add = (item: Omit<InspirationCase, 'id' | 'sourceId'>, identity = item.url + item.title) => {
        if (!item.title || !item.prompt.trim()) return;
        items.push({ ...item, id: `${source.id}:${hash(identity)}`, sourceId: source.id,
            images: [...new Set(item.images.map(url => safeUrl(url, base)).filter(Boolean))],
            url: safeUrl(item.url) || repoUrl, video: safeUrl(item.video, base), tags: [...new Set(item.tags.filter(Boolean))] });
    };
    if (source.format !== 'markdown') {
        const data = JSON.parse(text);
        const rows = source.format === 'gpt' ? data?.cases : data;
        if (!Array.isArray(rows)) throw new Error('来源数据格式已变化，未覆盖上次同步');
        for (const row of rows) {
            if (!row || typeof row !== 'object') continue;
            const image = source.format === 'gpt' ? string(row.image).replace(/^\//, '') : string(row.preview);
            add({ title: string(row.title), description: '', prompt: string(row.prompt),
                images: image ? [image] : [], video: '', author: string(row.sourceLabel || row.author), nsfw: row.nsfw === true || row.is_nsfw === true,
                url: string(row.sourceUrl || row.link || row.githubUrl),
                tags: [string(row.category), string(row.sub_category), ...strings(row.styles), ...strings(row.scenes)] },
            String(row.id ?? (string(row.link) + string(row.title))));
        }
    } else {
        let category = '', title = '', raw = '', prompts: string[] = [];
        const flush = () => {
            if (!prompts.length || !title) return;
            if (source.repo.startsWith('YouMind-OpenLab/') && !/^####[^\n]*(?:提示词|Prompt)\s*$/mi.test(raw)) return;
            const links = [...raw.matchAll(/(?<!!)\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)];
            const sourceLine = raw.split('\n').find(line => /(?:\*?来源|\*?Source)\s*[:：]/i.test(line));
            const sourceLink = sourceLine?.match(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/);
            const author = raw.match(/(?:作者|Author)\s*[:：]\*?\*?\s*\[([^\]]+)\]/i)?.[1]
                || raw.match(/(?:by\s*)\[([^\]]+)\]/i)?.[1] || sourceLink?.[1] || '';
            const original = sourceLink?.[2] || links.find(link => /x\.com|twitter\.com|xiaohongshu\.com/.test(link[2]))?.[2];
            const images = [...raw.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']|!\[[^\]]*\]\(([^\s)]+)\)/gi)]
                .map(match => match[1] || match[2]).filter(url => !/shields\.io|badge|awesome\.re/i.test(url));
            // Input/output examples put the generated result last; keep every image in the detail view.
            if (source.id === 'picotrex-banana') images.reverse();
            const video = raw.match(/(?:href|src)=["']([^"']+\.mp4(?:\?[^"']*)?)["']/i)?.[1]
                || links.find(link => /\.mp4(?:\?|$)/i.test(link[2]))?.[2] || '';
            const videoPage = source.kind === 'video' ? safeUrl(links.find(link => /^https:\/\/youmind\.com\/(?:[\w-]+\/)?[\w-]+-prompts\?id=\d+$/.test(link[2]))?.[2] || '') : '';
            const description = plain(raw.match(/####[^\n]*(?:描述|Description)\s*\n([\s\S]*?)(?=\n####|$)/i)?.[1] || '');
            const cleanTitle = plain(title).replace(/^(?:No\.\s*\d+\s*[:：]|例\s*\d+\s*[:：]|\d+\.\d+\.?\s*)\s*/i, '').replace(/[（(]by\s+.*$/i, '').trim();
            add({ title: cleanTitle, description, prompt: prompts.join('\n\n'), images, video, videoPage, author,
                url: original || repoUrl, tags: [plain(category).replace(/^[^\p{L}\p{N}]+/u, ''), /Featured|精选/.test(raw) ? '精选' : ''] },
            (original || repoUrl) + cleanTitle);
        };
        // The Markdown lexer keeps headings inside fenced prompts intact and never renders upstream HTML.
        for (const token of lexer(text)) {
            if (token.type === 'heading' && token.depth <= 3) {
                flush(); title = token.depth === 3 ? token.text : ''; raw = token.raw; prompts = [];
                if (token.depth === 2) category = token.text;
            } else {
                raw += token.raw;
                if (token.type === 'code') prompts.push(token.text.trim());
            }
        }
        flush();
    }
    const unique = [...new Map(items.map(item => [item.id, item])).values()];
    if (!unique.length) throw new Error('未找到可读取的提示词，已保留上次同步。可前往仓库查看原文。');
    return unique.filter(isInspirationCaseAllowed);
}

/** 画廊默认要有封面。官方 H3、Flova、Jimeng、Lovart、小云雀、MOKE 和带视频的案例没有封面图也要列出来。 */
export function isListedInspirationCase(item: InspirationCase): boolean {
    return isInspirationCaseAllowed(item) && (item.images.length > 0 || !!item.video || item.sourceId === 'minimax-h3' || item.sourceId === 'flova-skills' || item.sourceId === 'jimeng-skills' || item.sourceId === 'lovart-skills' || item.sourceId === 'xyq-skills' || item.sourceId === 'moke-skills');
}

const inspirationSearchHaystackCache = new WeakMap<InspirationCase, string>();

function getInspirationSearchHaystack(item: InspirationCase): string {
    let cached = inspirationSearchHaystackCache.get(item);
    if (cached === undefined) {
        cached = `${item.title} ${item.description} ${item.prompt} ${item.author} ${item.tags.join(' ')}`.toLocaleLowerCase();
        inspirationSearchHaystackCache.set(item, cached);
    }
    return cached;
}

export function filterInspirationCases(library: InspirationLibrary, filters: { model: string; source: string; tag: string; query: string; favorites: boolean }): InspirationCase[] {
    const words = filters.query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const favoriteSet = filters.favorites ? new Set(library.favorites) : null;
    const out: InspirationCase[] = [];
    for (const source of library.sources) {
        if (!source.enabled) continue;
        if (filters.model && source.model !== filters.model) continue;
        if (filters.source && source.id !== filters.source) continue;
        const items = library.snapshots[source.id]?.items;
        if (!items?.length) continue;
        for (let i = 0; i < items.length; i++) {
            const item = items[i]!;
            if (!isInspirationCaseAllowed(item)) continue;
            if (favoriteSet && !favoriteSet.has(item.id)) continue;
            if (filters.tag && !item.tags.includes(filters.tag)) continue;
            if (words.length > 0) {
                const hay = getInspirationSearchHaystack(item);
                let matched = true;
                for (let w = 0; w < words.length; w++) {
                    if (!hay.includes(words[w]!)) {
                        matched = false;
                        break;
                    }
                }
                if (!matched) continue;
            }
            out.push(item);
        }
    }
    return out;
}
