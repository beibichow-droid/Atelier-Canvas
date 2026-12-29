import type { StickerItem } from './stickerTypes';

function svgUrl(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

/** 3 枚精选离线示例贴纸：番茄（亮面荧光绿边）、小黄鸭（立体泡棉蓝边）、彩虹星徽（镭射全息） */
export function createStarterStickers(): StickerItem[] {
    const now = Date.now();
    const tomatoUrl = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360">
  <defs>
    <radialGradient id="tg" cx="38%" cy="34%" r="62%">
      <stop offset="0%" stop-color="#ff7a59"/><stop offset="48%" stop-color="#dc2626"/><stop offset="100%" stop-color="#7f1d1d"/>
    </radialGradient>
  </defs>
  <ellipse cx="180" cy="204" rx="134" ry="118" fill="url(#tg)"/>
  <ellipse cx="132" cy="156" rx="34" ry="18" fill="#ffffff" opacity="0.28" transform="rotate(-24 132 156)"/>
  <path d="M180 96 C168 62 156 54 148 54 C162 72 164 88 166 102 C144 84 114 82 96 96 C122 102 142 110 156 118 C134 126 118 140 112 156 C136 142 156 134 176 128 C184 146 196 160 212 170 C208 148 202 134 196 122 C218 122 240 128 258 142 C244 120 226 108 202 104 C216 86 232 76 246 72 C220 72 200 80 188 96 Z" fill="#2f6b24" stroke="#1e4617" stroke-width="3" stroke-linejoin="round"/>
  <circle cx="222" cy="176" r="4" fill="#fff" opacity="0.65"/><circle cx="242" cy="198" r="3" fill="#fff" opacity="0.55"/><circle cx="212" cy="212" r="2.5" fill="#fff" opacity="0.5"/>
</svg>`);

    const duckUrl = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360">
  <defs>
    <radialGradient id="dg" cx="38%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#fef08a"/><stop offset="55%" stop-color="#facc15"/><stop offset="100%" stop-color="#ca8a04"/>
    </radialGradient>
  </defs>
  <path d="M96 220 C88 278 134 316 206 314 C272 312 312 272 308 220 C306 194 290 176 270 182 C258 186 248 198 232 198 C210 198 214 172 214 152 C214 102 182 68 140 72 C98 76 74 110 80 150 C84 174 100 186 102 200 C104 208 98 212 96 220 Z" fill="url(#dg)" stroke="#a16207" stroke-width="4"/>
  <path d="M168 236 C206 230 248 242 260 264 C236 286 186 288 158 268 Z" fill="#fde047" stroke="#ca8a04" stroke-width="3"/>
  <path d="M78 136 C54 136 40 148 44 160 C48 172 72 174 96 164 Z" fill="#f97316" stroke="#c2410c" stroke-width="3.5" stroke-linejoin="round"/>
  <circle cx="122" cy="126" r="12" fill="#18181b"/>
  <circle cx="118" cy="122" r="4" fill="#ffffff"/>
</svg>`);

    const starUrl = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360">
  <defs>
    <linearGradient id="st1" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fbcfe8"/><stop offset="35%" stop-color="#c4b5fd"/><stop offset="70%" stop-color="#7dd3fc"/><stop offset="100%" stop-color="#bbf7d0"/>
    </linearGradient>
  </defs>
  <path d="M180 34 L218 124 L316 132 L242 196 L264 292 L180 242 L96 292 L118 196 L44 132 L142 124 Z" fill="url(#st1)" stroke="#4c1d95" stroke-width="6" stroke-linejoin="round"/>
  <path d="M180 76 L204 134 L268 140 L220 182 L234 244 L180 212 L126 244 L140 182 L92 140 L156 134 Z" fill="#ffffff" opacity="0.45"/>
  <circle cx="152" cy="170" r="8" fill="#312e81"/><circle cx="208" cy="170" r="8" fill="#312e81"/>
  <path d="M164 196 Q180 212 196 196" fill="none" stroke="#312e81" stroke-width="6" stroke-linecap="round"/>
</svg>`);

    return [
        {
            id: 'starter-sticker-star',
            name: '镭射星徽',
            sourceUrl: starUrl,
            cutoutUrl: starUrl,
            origin: 'starter',
            styleId: 'vinyl',
            prompt: 'Holographic star sticker',
            sizeMm: 65,
            border: { enabled: true, widthMm: 3.5, smoothMm: 2.5, color: '#ffffff' },
            finish: { material: 'holographic', view: '3d', lightX: -0.35, lightY: -0.3, yawDeg: -16, pitchDeg: -10 },
            createdAt: now,
        },
        {
            id: 'starter-sticker-duck',
            name: '泡棉小黄鸭',
            sourceUrl: duckUrl,
            cutoutUrl: duckUrl,
            origin: 'starter',
            styleId: 'clay',
            prompt: 'Puffy rubber duck sticker',
            sizeMm: 60,
            border: { enabled: true, widthMm: 3.5, smoothMm: 2, color: '#3d8bfd' },
            finish: { material: 'puffy', view: '3d', lightX: -0.4, lightY: -0.35, yawDeg: -14, pitchDeg: -8 },
            createdAt: now - 1000,
        },
        {
            id: 'starter-sticker-tomato',
            name: '亮面番茄',
            sourceUrl: tomatoUrl,
            cutoutUrl: tomatoUrl,
            origin: 'starter',
            styleId: 'vinyl',
            prompt: 'Glossy red tomato sticker',
            sizeMm: 60,
            border: { enabled: true, widthMm: 3, smoothMm: 2, color: '#d9f99d' },
            finish: { material: 'glossy', view: '3d', lightX: -0.3, lightY: -0.4, yawDeg: -18, pitchDeg: -10 },
            createdAt: now - 2000,
        },
    ];
}
