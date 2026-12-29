import type { InspirationCase } from './inspirationLibrary';

const explicit = /\b(?:nsfw|porn(?:ography|ographic)?|hentai|nudes?|nudity|naked|topless|bottomless|erotic|sexual(?:ly)?|sex|fetish|masturbat\w*|genitals?|nipples?|areola|vagina|penis|blowjob|bondage)\b|(?<!角)色情(?!绪)|情色|淫秽|裸体|全裸|裸露(?:胸|乳|下体|私处)|露乳|露点|(?<![剧探整志造表])性交(?![织锋叉筑流通接])|性爱|性行为|性器官|生殖器|阴茎|阴道|自慰|口交(?!易)|肛交|成人内容|成人写真|未成年.*(?:性感|内衣)/i;
/** 命中都在禁止生成类条款里。只放行这几条已经公开、并明确要求展示的技能。 */
const keptIds = new Set([
    'flova-skills:747d41c19d2e47f9b9ff5a1df6ce354d',
    'flova-skills:35cde329596445d5bb80729b5c0c9c32',
    'jimeng-skills:19492364725004',
    'lovart-skills:amazon',
    'lovart-skills:lovart-1788393635-19394822eefe4d4f89fbbce0474059cc',
    'lovart-skills:cinematic-recipe-ad-generator-1789120372-896a4abc762447ffbdd811e8692b72a3',
]);
const checked = new WeakMap<InspirationCase, boolean>();

function positiveText(value: string): string {
    // Keep positive clauses; remove only explicit safety exclusions, not the rest of a prompt.
    return value.normalize('NFKC')
        .replace(/\bnaked (?:eye|truth|emotion labels?|transition)\b/gi, '')
        .replace(/\bsexual or graphic(?:\s+or\s+illegal)?(?:\s+(?:content|material))?\b/gi, '')
        .replace(/\bbottomless(?:\s+\w+){0,4}\s+abyss\b/gi, '')
        .replace(/\b(?:no|without|avoid|exclude|non)[-\s]+(?:any\s+)?(?:nsfw|nudity|nudes?|naked|porn(?:ography|ographic)?|sexual(?:\s+content)?|erotic(?:\s+content)?|nipples?|genitals?)\b/gi, '')
        .replace(/(?:不要|禁止|避免|不得|不含|无|不)(?:(?:[\s*_：:，,、]|任何|形式|的|或){0,8}(?:色情|情色|裸体|全裸|裸露|露点|性暗示|性行为|性器官|成人内容))+/g, '');
}

export function isInspirationCaseAllowed(item: InspirationCase): boolean {
    const cached = checked.get(item);
    if (cached !== undefined) return cached;
    const kept = (item.sourceId === 'flova-skills' || item.sourceId === 'jimeng-skills' || item.sourceId === 'lovart-skills') && keptIds.has(item.id);
    const allowed = !item.nsfw && !item.tags.some(tag => /^(?:xxx|18\+|r18|adult)$/i.test(tag.trim())) && !explicit.test(`${item.title} ${item.tags.join(' ')}`.normalize('NFKC'))
        && (kept || !explicit.test(positiveText(`${item.description}\n${item.prompt}`)));
    checked.set(item, allowed);
    return allowed;
}

