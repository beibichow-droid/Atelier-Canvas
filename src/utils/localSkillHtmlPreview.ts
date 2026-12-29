import { readLocalSkillImageBytes, readLocalSkillText, resolveInsideLocalSkillRoot, toLocalSkillRelPath } from './localSkillWorkspace';

export async function prepareLocalSkillHtml(root: string, path: string, source: string): Promise<{ html: string; warnings: string[] }> {
    const document = new DOMParser().parseFromString(source, 'text/html');
    const warnings = new Set<string>();
    const cache = new Map<string, string>();
    let bytes = 0;
    let count = 0;
    const relative = (from: string, url: string): string => {
        if (/^(?:[a-z][\w+.-]*:|\/\/|[\\/])/i.test(url)) throw new Error('仅支持工作区内的相对资源');
        const directory = from.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
        return toLocalSkillRelPath(root, resolveInsideLocalSkillRoot(root, `${directory}/${decodeURIComponent(url.split(/[?#]/)[0])}`.replace(/^\//, ''), 'workspace'));
    };
    const read = async (from: string, url: string, kind: 'image' | 'css' | 'script', parents: string[] = []): Promise<string> => {
        if (/^(?:data:|#)/i.test(url)) return url;
        const target = relative(from, url);
        if (parents.includes(target) || parents.length > 6) throw new Error('资源引用循环或层级过深');
        const key = `${kind}:${target}`;
        if (cache.has(key)) return cache.get(key)!;
        if (++count > 64) throw new Error('预览资源超过 64 项');
        let result: string;
        if (kind === 'image') {
            const image = await readLocalSkillImageBytes(root, target, 2 * 1024 * 1024);
            result = `data:${image.mime};base64,${image.base64}`;
        } else {
            const file = await readLocalSkillText(root, target, { full: true, coding: true, fresh: true });
            if (file.truncated || file.content.length > 2 * 1024 * 1024) throw new Error('资源过大');
            result = kind === 'css' ? await css(target, file.content, [...parents, target]) : file.content;
        }
        bytes += result.length;
        if (bytes > 8 * 1024 * 1024) throw new Error('静态预览超过 8 MB');
        cache.set(key, result);
        return result;
    };
    const css = async (from: string, text: string, parents: string[]): Promise<string> => {
        for (const match of [...text.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?\s*;/gi)].reverse()) {
            const body = await read(from, match[1], 'css', parents);
            text = text.slice(0, match.index) + body + text.slice(match.index! + match[0].length);
        }
        for (const match of [...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].reverse()) {
            const url = await read(from, match[1].trim(), 'image', parents);
            text = text.slice(0, match.index) + `url("${url}")` + text.slice(match.index! + match[0].length);
        }
        return text;
    };
    const attempt = async (label: string, work: () => Promise<void>) => {
        try { await work(); } catch (error) { warnings.add(`${label}：${error instanceof Error ? error.message : String(error)}`); }
    };
    document.querySelectorAll('base').forEach(node => node.remove());
    for (const node of document.querySelectorAll('link[rel="stylesheet"][href]')) await attempt(node.getAttribute('href')!, async () => {
        const style = document.createElement('style');
        style.textContent = (await read(path, node.getAttribute('href')!, 'css')).replace(/</g, '\\3c ');
        node.replaceWith(style);
    });
    for (const node of document.querySelectorAll('style')) await attempt('内联 CSS', async () => { node.textContent = (await css(path, node.textContent || '', [])).replace(/</g, '\\3c '); });
    for (const node of document.querySelectorAll('[style]')) await attempt('样式图片', async () => { node.setAttribute('style', await css(path, node.getAttribute('style')!, [])); });
    for (const node of document.querySelectorAll('img[src], image[href]')) await attempt('图片', async () => {
        const attribute = node.hasAttribute('src') ? 'src' : 'href';
        node.setAttribute(attribute, await read(path, node.getAttribute(attribute)!, 'image'));
        node.removeAttribute('srcset');
    });
    for (const node of document.querySelectorAll('script[src]')) await attempt(node.getAttribute('src')!, async () => {
        if (node.getAttribute('type') === 'module') throw new Error('模块脚本请使用开发服务预览');
        const text = await read(path, node.getAttribute('src')!, 'script');
        node.setAttribute('src', `data:text/javascript;charset=utf-8,${encodeURIComponent(text)}`);
        node.removeAttribute('integrity');
    });
    return { html: document.documentElement.outerHTML, warnings: [...warnings] };
}
