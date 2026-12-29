import type { BrushStamp } from './imageBrushTypes';

function svgToDataUrl(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

interface StarterDef {
    id: string;
    name: string;
    svg: string;
}

const STARTER_DEFS: StarterDef[] = [
    {
        id: 'starter-zinnia',
        name: '粉红百日草',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="zp" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#f9b6c7"/><stop offset="72%" stop-color="#ea7d9c"/><stop offset="100%" stop-color="#c95477"/>
    </radialGradient>
    <radialGradient id="zc" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffe074"/><stop offset="65%" stop-color="#b67622"/><stop offset="100%" stop-color="#5d3610"/>
    </radialGradient>
  </defs>
  <g transform="translate(128,128)">
    ${Array.from({ length: 16 }, (_, i) => `<ellipse cx="0" cy="-66" rx="22" ry="44" fill="url(#zp)" stroke="#b34263" stroke-width="1.5" transform="rotate(${i * 22.5})"/>`).join('')}
    ${Array.from({ length: 12 }, (_, i) => `<ellipse cx="0" cy="-48" rx="18" ry="34" fill="#f7a4ba" stroke="#c85a79" stroke-width="1.2" transform="rotate(${i * 30 + 11})"/>`).join('')}
    ${Array.from({ length: 10 }, (_, i) => `<ellipse cx="0" cy="-32" rx="13" ry="23" fill="#ffd2df" transform="rotate(${i * 36 + 5})"/>`).join('')}
    <circle r="27" fill="url(#zc)"/>
    ${Array.from({ length: 14 }, (_, i) => {
        const a = (i * Math.PI * 2) / 14;
        return `<circle cx="${(Math.cos(a) * 16).toFixed(1)}" cy="${(Math.sin(a) * 16).toFixed(1)}" r="3.2" fill="#ffe899"/>`;
    }).join('')}
  </g>
</svg>`,
    },
    {
        id: 'starter-eucalyptus',
        name: '尤加利叶',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="el" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9cb59a"/><stop offset="55%" stop-color="#769378"/><stop offset="100%" stop-color="#4e6953"/>
    </linearGradient>
  </defs>
  <path d="M52 214 C96 170 156 108 206 48" stroke="#536853" stroke-width="5" stroke-linecap="round" fill="none"/>
  <ellipse cx="94" cy="146" rx="44" ry="34" fill="url(#el)" stroke="#48614c" stroke-width="2" transform="rotate(-38 94 146)"/>
  <ellipse cx="152" cy="144" rx="40" ry="32" fill="#8aa68b" stroke="#48614c" stroke-width="2" transform="rotate(24 152 144)"/>
  <ellipse cx="128" cy="88" rx="42" ry="33" fill="url(#el)" stroke="#48614c" stroke-width="2" transform="rotate(-22 128 88)"/>
  <ellipse cx="186" cy="86" rx="34" ry="27" fill="#9bb49b" stroke="#48614c" stroke-width="2" transform="rotate(30 186 86)"/>
  <ellipse cx="192" cy="48" rx="22" ry="18" fill="#a8bfa6" stroke="#48614c" stroke-width="1.8" transform="rotate(-18 192 48)"/>
</svg>`,
    },
    {
        id: 'starter-daisy',
        name: '白雏菊',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <g transform="translate(128,128)">
    ${Array.from({ length: 14 }, (_, i) => `<ellipse cx="0" cy="-64" rx="15" ry="44" fill="#fffdf8" stroke="#dfd8ca" stroke-width="2" transform="rotate(${i * (360 / 14)})"/>`).join('')}
    <circle r="30" fill="#f7be2e" stroke="#d49312" stroke-width="2.5"/>
    <circle r="21" fill="#ffd452"/>
    <circle cx="-7" cy="-6" r="3" fill="#d99315"/><circle cx="7" cy="-5" r="2.6" fill="#d99315"/>
    <circle cx="0" cy="6" r="3.2" fill="#d99315"/><circle cx="-9" cy="7" r="2.2" fill="#d99315"/><circle cx="10" cy="6" r="2.4" fill="#d99315"/>
  </g>
</svg>`,
    },
    {
        id: 'starter-starburst',
        name: '镀金星芒',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="sg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fff4b8"/><stop offset="48%" stop-color="#f2b838"/><stop offset="100%" stop-color="#b97510"/>
    </linearGradient>
  </defs>
  <path d="M128 14 L152 96 L236 128 L152 160 L128 242 L104 160 L20 128 L104 96 Z" fill="url(#sg)" stroke="#9a5f0c" stroke-width="3" stroke-linejoin="round"/>
  <path d="M128 52 L141 111 L200 128 L141 145 L128 204 L115 145 L56 128 L115 111 Z" fill="#fff8d6" opacity="0.72"/>
</svg>`,
    },
    {
        id: 'starter-tape',
        name: '牛皮纸胶带',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 128">
  <path d="M16 26 L238 22 L244 34 L236 46 L245 58 L237 72 L244 86 L236 100 L18 104 L10 90 L19 76 L11 62 L20 48 L12 36 Z" fill="#e0c394" fill-opacity="0.88" stroke="#b99762" stroke-width="2"/>
  <line x1="28" y1="42" x2="226" y2="39" stroke="#caa770" stroke-width="1.5" stroke-dasharray="10 8" opacity="0.6"/>
  <line x1="28" y1="86" x2="226" y2="83" stroke="#caa770" stroke-width="1.5" stroke-dasharray="10 8" opacity="0.6"/>
</svg>`,
    },
    {
        id: 'starter-stamp',
        name: '复古航空邮票',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <rect x="28" y="28" width="200" height="200" rx="10" fill="#fbf5e6" stroke="#c8b99c" stroke-width="4" stroke-dasharray="10 8"/>
  <rect x="44" y="44" width="168" height="168" rx="4" fill="#d9583b"/>
  <circle cx="128" cy="116" r="46" fill="#f7c95c"/>
  <path d="M56 172 Q96 142 128 164 T200 162 L200 202 L56 202 Z" fill="#29465b"/>
  <text x="128" y="70" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="16" fill="#fbf5e6" letter-spacing="3">AIR MAIL</text>
</svg>`,
    },
    {
        id: 'starter-heart',
        name: '果冻红心',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="hg" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#ff8fb1"/><stop offset="55%" stop-color="#ee3969"/><stop offset="100%" stop-color="#a8143b"/>
    </radialGradient>
  </defs>
  <path d="M128 224 C128 224 26 160 26 88 C26 52 54 26 88 26 C108 26 122 38 128 52 C134 38 148 26 168 26 C202 26 230 52 230 88 C230 160 128 224 128 224 Z" fill="url(#hg)" stroke="#8c1031" stroke-width="3"/>
  <ellipse cx="78" cy="72" rx="22" ry="12" fill="#ffffff" opacity="0.45" transform="rotate(-32 78 72)"/>
</svg>`,
    },
    {
        id: 'starter-butterfly',
        name: '蓝闪蝶',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="bf" cx="50%" cy="50%" r="60%">
      <stop offset="0%" stop-color="#7ce4ff"/><stop offset="65%" stop-color="#2279e6"/><stop offset="100%" stop-color="#132652"/>
    </radialGradient>
  </defs>
  <path d="M128 122 C96 52 24 44 26 106 C28 146 86 154 124 138 Z" fill="url(#bf)" stroke="#111a33" stroke-width="4"/>
  <path d="M128 122 C160 52 232 44 230 106 C228 146 170 154 132 138 Z" fill="url(#bf)" stroke="#111a33" stroke-width="4"/>
  <path d="M124 138 C86 144 48 184 74 212 C98 236 124 196 126 156 Z" fill="url(#bf)" stroke="#111a33" stroke-width="4"/>
  <path d="M132 138 C170 144 208 184 182 212 C158 236 132 196 130 156 Z" fill="url(#bf)" stroke="#111a33" stroke-width="4"/>
  <rect x="123" y="88" width="10" height="84" rx="5" fill="#182033"/>
  <path d="M126 88 Q112 60 98 54 M130 88 Q144 60 158 54" stroke="#182033" stroke-width="3" fill="none" stroke-linecap="round"/>
</svg>`,
    },
    {
        id: 'starter-cherry',
        name: '双生樱桃',
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <path d="M90 156 C96 96 126 56 164 34 C150 76 156 126 168 164" stroke="#4d7337" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M164 38 C196 36 220 58 212 82 C184 86 166 68 164 38 Z" fill="#6ca14a" stroke="#3f6329" stroke-width="3"/>
  <circle cx="88" cy="176" r="44" fill="#d9213a" stroke="#8c0e22" stroke-width="3"/>
  <circle cx="170" cy="184" r="42" fill="#e62b45" stroke="#8c0e22" stroke-width="3"/>
  <ellipse cx="72" cy="160" rx="14" ry="8" fill="#ffffff" opacity="0.45" transform="rotate(-30 72 160)"/>
  <ellipse cx="154" cy="168" rx="13" ry="7" fill="#ffffff" opacity="0.45" transform="rotate(-30 154 168)"/>
</svg>`,
    },
];

export function createStarterStamps(): BrushStamp[] {
    const now = Date.now();
    return STARTER_DEFS.map((def, idx) => {
        const url = svgToDataUrl(def.svg);
        const isTape = def.id === 'starter-tape';
        return {
            id: def.id,
            name: def.name,
            baseUrl: url,
            displayUrl: url,
            finish: 'clean',
            width: 256,
            height: isTape ? 128 : 256,
            source: 'starter',
            createdAt: now - (STARTER_DEFS.length - idx) * 1000,
        };
    });
}
