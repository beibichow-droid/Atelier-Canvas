/**
 * 赞助者名单：从项目根目录 赞助者.txt 解析（Vite ?raw）
 * 分隔符：中文顿号、英文逗号、换行
 */
import raw from '../../赞助者.txt?raw';

function parseSponsorRaw(rawText: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const parts = rawText.split(/[,，、\r\n]+/);
    for (const p of parts) {
        const t = p
            .trim()
            .replace(/^[,，、\s]+|[,，、\s]+$/g, '');
        if (!t) continue;
        if (seen.has(t)) continue;
        seen.add(t);
        out.push(t);
    }
    return out;
}

export const SPONSOR_NAMES: readonly string[] = parseSponsorRaw(raw);

/** 稳定哈希：用于头像 seed / 样式轮换 */
export function sponsorHash(id: string): number {
    let h = 0;
    for (let i = 0; i < id.length; i++) {
        h = (Math.imul(31, h) + id.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
}

/** 偏可爱、插画风；DiceBear 免费 API（需联网） */
const AVATAR_STYLES = ['big-ears', 'croodles', 'dylan', 'fun-emoji', 'micah'] as const;

/** DiceBear 9.x 免费头像（偏可爱插画）；离线或失败时由组件回退到 emoji */
export function sponsorAvatarUrl(id: string): string {
    const style = AVATAR_STYLES[sponsorHash(id) % AVATAR_STYLES.length];
    const seed = encodeURIComponent(id.slice(0, 80));
    return `https://api.dicebear.com/9.x/${style}/svg?seed=${seed}`;
}

const CUTE_ANIMALS = ['🐱', '🐶', '🐰', '🦊', '🐻', '🐼', '🐨', '🦁', '🐯', '🐷', '🐹', '🐸', '🦦', '🐾', '🦋'] as const;

export function sponsorFallbackEmoji(id: string): string {
    return CUTE_ANIMALS[sponsorHash(id) % CUTE_ANIMALS.length];
}
