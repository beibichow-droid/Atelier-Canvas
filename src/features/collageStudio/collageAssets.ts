import type {
    CollageCutoutAsset,
    CollageItem,
    CollageKitAsset,
    CollagePhotoAsset,
} from './collageTypes';

function svgUrl(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

function todayStampLabel(): string {
    const d = new Date();
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return `${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/** 12 款内置物理素材包：6 款胶带 + 6 款正片叠底橡皮印章 */
export function createCollageKitAssets(): CollageKitAsset[] {
    const dateStr = todayStampLabel();
    const tapes: CollageKitAsset[] = [
        {
            id: 'kit-tape-mustard',
            name: '芥末和纸胶带',
            kind: 'tape',
            width: 320,
            height: 96,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 96">
  <defs><filter id="t1"><feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" result="n"/><feColorMatrix type="matrix" values="0 0 0 0 0.85 0 0 0 0 0.68 0 0 0 0 0.25 0 0 0 0.22 0"/></filter></defs>
  <path d="M14 16 L306 14 L312 28 L302 42 L313 56 L304 70 L310 82 L16 84 L8 70 L18 55 L9 41 L18 28 Z" fill="#dfba58" fill-opacity="0.88" stroke="#b99335" stroke-width="1.4"/>
  <rect x="18" y="18" width="284" height="60" filter="url(#t1)" opacity="0.55"/>
</svg>`),
        },
        {
            id: 'kit-tape-masking',
            name: '米白美纹纸',
            kind: 'tape',
            width: 320,
            height: 92,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 92">
  <path d="M12 16 L308 14 L314 26 L305 38 L313 52 L304 64 L311 78 L14 80 L7 66 L16 52 L8 39 L16 26 Z" fill="#efe6cf" fill-opacity="0.92" stroke="#cfc1a1" stroke-width="1.3"/>
  <line x1="22" y1="30" x2="296" y2="28" stroke="#d9ccb0" stroke-width="1.2" opacity="0.7"/>
  <line x1="22" y1="48" x2="296" y2="46" stroke="#d9ccb0" stroke-width="1" opacity="0.55"/>
  <line x1="22" y1="64" x2="296" y2="62" stroke="#d9ccb0" stroke-width="1.2" opacity="0.65"/>
</svg>`),
        },
        {
            id: 'kit-tape-mint',
            name: '薄荷格纹胶带',
            kind: 'tape',
            width: 320,
            height: 94,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 94">
  <defs>
    <pattern id="mg" width="16" height="16" patternUnits="userSpaceOnUse">
      <path d="M16 0 L0 0 0 16" fill="none" stroke="#6aa994" stroke-width="1.2" opacity="0.5"/>
    </pattern>
    <clipPath id="mc"><path d="M14 14 L306 14 L312 28 L304 42 L313 58 L305 72 L309 82 L14 82 L8 68 L17 52 L9 36 L17 24 Z"/></clipPath>
  </defs>
  <g clip-path="url(#mc)">
    <rect width="320" height="94" fill="#cde8dd" fill-opacity="0.9"/>
    <rect width="320" height="94" fill="url(#mg)"/>
  </g>
</svg>`),
        },
        {
            id: 'kit-tape-duct',
            name: '银灰布基胶带',
            kind: 'tape',
            width: 320,
            height: 98,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 98">
  <defs><linearGradient id="dg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c3c7cc"/><stop offset="50%" stop-color="#9ca2a9"/><stop offset="100%" stop-color="#7f858d"/></linearGradient></defs>
  <path d="M10 14 L310 12 L315 26 L306 38 L314 52 L305 66 L312 84 L12 86 L6 70 L14 56 L7 40 L15 26 Z" fill="url(#dg)" stroke="#6a7078" stroke-width="1.5"/>
  <path d="M22 30 L298 28 M22 50 L298 48 M22 70 L298 68" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2"/>
</svg>`),
        },
        {
            id: 'kit-tape-clear',
            name: '锯齿透明胶带',
            kind: 'tape',
            width: 320,
            height: 90,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90">
  <path d="M12 16 L308 16 L314 24 L308 32 L314 40 L308 48 L314 56 L308 64 L314 72 L308 78 L12 78 L6 70 L12 62 L6 54 L12 46 L6 38 L12 30 L6 22 Z" fill="#ffffff" fill-opacity="0.34" stroke="#ffffff" stroke-opacity="0.58" stroke-width="1.4"/>
  <path d="M26 24 L294 24" stroke="#ffffff" stroke-opacity="0.45" stroke-width="3"/>
</svg>`),
        },
        {
            id: 'kit-tape-striped',
            name: '复古斜纹胶带',
            kind: 'tape',
            width: 320,
            height: 92,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 92">
  <defs>
    <pattern id="st" width="18" height="18" patternTransform="rotate(35)" patternUnits="userSpaceOnUse">
      <rect width="18" height="18" fill="#f7ebd9"/>
      <rect width="8" height="18" fill="#d95d47" opacity="0.82"/>
    </pattern>
    <clipPath id="sc"><path d="M14 14 L306 14 L312 28 L304 44 L312 60 L305 78 L14 78 L8 62 L16 46 L8 30 Z"/></clipPath>
  </defs>
  <rect width="320" height="92" fill="url(#st)" clip-path="url(#sc)" opacity="0.92"/>
</svg>`),
        },
    ];

    const stamps: CollageKitAsset[] = [
        {
            id: 'kit-stamp-par-avion',
            name: 'PAR AVION 航空戳',
            kind: 'stamp',
            width: 320,
            height: 150,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 150">
  <rect x="12" y="14" width="296" height="122" rx="6" fill="none" stroke="#1e4b8f" stroke-width="5" stroke-dasharray="14 6"/>
  <rect x="24" y="26" width="272" height="98" rx="3" fill="none" stroke="#1e4b8f" stroke-width="2.5"/>
  <text x="160" y="79" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="34" fill="#1e4b8f" letter-spacing="4">PAR AVION</text>
  <text x="160" y="108" text-anchor="middle" font-family="monospace" font-weight="700" font-size="14" fill="#1e4b8f" letter-spacing="4">BY AIR MAIL</text>
</svg>`),
        },
        {
            id: 'kit-stamp-postmark',
            name: '当日邮戳',
            kind: 'stamp',
            width: 240,
            height: 240,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">
  <circle cx="120" cy="120" r="98" fill="none" stroke="#24272c" stroke-width="5" stroke-dasharray="22 4 10 3"/>
  <circle cx="120" cy="120" r="76" fill="none" stroke="#24272c" stroke-width="2.4"/>
  <line x1="26" y1="98" x2="214" y2="98" stroke="#24272c" stroke-width="2.5"/>
  <line x1="26" y1="142" x2="214" y2="142" stroke="#24272c" stroke-width="2.5"/>
  <text x="120" y="76" text-anchor="middle" font-family="monospace" font-weight="700" font-size="15" fill="#24272c" letter-spacing="2">ATELIER POST</text>
  <text x="120" y="126" text-anchor="middle" font-family="monospace" font-weight="700" font-size="17" fill="#24272c">${dateStr}</text>
  <text x="120" y="172" text-anchor="middle" font-family="monospace" font-weight="700" font-size="13" fill="#24272c" letter-spacing="3">COLLAGE LAB</text>
</svg>`),
        },
        {
            id: 'kit-stamp-fragile',
            name: 'FRAGILE 易碎章',
            kind: 'stamp',
            width: 300,
            height: 120,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120">
  <rect x="10" y="12" width="280" height="96" rx="8" fill="none" stroke="#b92b27" stroke-width="6"/>
  <rect x="20" y="22" width="260" height="76" rx="4" fill="none" stroke="#b92b27" stroke-width="2"/>
  <text x="150" y="74" text-anchor="middle" font-family="Impact,sans-serif" font-size="44" fill="#b92b27" letter-spacing="6">FRAGILE</text>
</svg>`),
        },
        {
            id: 'kit-stamp-firstclass',
            name: 'FIRST CLASS',
            kind: 'stamp',
            width: 300,
            height: 126,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 126">
  <rect x="12" y="14" width="276" height="98" rx="14" fill="none" stroke="#1d5c42" stroke-width="5"/>
  <text x="150" y="58" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="28" fill="#1d5c42" letter-spacing="3">FIRST CLASS</text>
  <text x="150" y="88" text-anchor="middle" font-family="monospace" font-weight="700" font-size="13" fill="#1d5c42" letter-spacing="4">★ PRIORITY MAIL ★</text>
</svg>`),
        },
        {
            id: 'kit-stamp-heart',
            name: '红泥爱心章',
            kind: 'stamp',
            width: 220,
            height: 220,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220">
  <path d="M110 186 C110 186 24 132 24 74 C24 44 48 24 76 24 C94 24 105 34 110 46 C115 34 126 24 144 24 C172 24 196 44 196 74 C196 132 110 186 110 186 Z" fill="none" stroke="#c8324c" stroke-width="10" stroke-linejoin="round"/>
  <path d="M110 158 C110 158 50 116 50 76 C50 58 64 46 80 46 C94 46 104 54 110 64 C116 54 126 46 140 46 C156 46 170 58 170 76 C170 116 110 158 110 158 Z" fill="#c8324c" opacity="0.22"/>
</svg>`),
        },
        {
            id: 'kit-stamp-botanical',
            name: '植物枝叶印章',
            kind: 'stamp',
            width: 240,
            height: 240,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">
  <path d="M46 196 C88 156 142 104 194 44" stroke="#2d5a42" stroke-width="5" fill="none" stroke-linecap="round"/>
  <ellipse cx="92" cy="144" rx="34" ry="16" fill="none" stroke="#2d5a42" stroke-width="4" transform="rotate(-48 92 144)"/>
  <ellipse cx="144" cy="140" rx="32" ry="15" fill="none" stroke="#2d5a42" stroke-width="4" transform="rotate(20 144 140)"/>
  <ellipse cx="122" cy="94" rx="32" ry="15" fill="none" stroke="#2d5a42" stroke-width="4" transform="rotate(-38 122 94)"/>
  <ellipse cx="168" cy="86" rx="28" ry="13" fill="none" stroke="#2d5a42" stroke-width="4" transform="rotate(28 168 86)"/>
</svg>`),
        },
    ];

    return [...tapes, ...stamps];
}

/** 内置离线示例照片与透明贴纸（首次打开即可体验手撕/剪裁/动画） */
export function createStarterPhotosAndCutouts(): {
    photos: CollagePhotoAsset[];
    cutouts: CollageCutoutAsset[];
} {
    const photos: CollagePhotoAsset[] = [
        {
            id: 'starter-photo-hills',
            name: '手绘苔藓山丘',
            width: 640,
            height: 320,
            builtin: true,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320">
  <defs>
    <linearGradient id="h1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#87995b"/><stop offset="55%" stop-color="#62733f"/><stop offset="100%" stop-color="#3e4b28"/></linearGradient>
  </defs>
  <rect width="640" height="320" fill="url(#h1)"/>
  <path d="M0 110 Q140 40 300 105 T640 80 L640 320 L0 320 Z" fill="#73844b" opacity="0.72"/>
  <path d="M0 185 Q180 120 360 178 T640 150 L640 320 L0 320 Z" fill="#526234" opacity="0.82"/>
  <path d="M0 245 Q220 190 420 240 T640 225 L640 320 L0 320 Z" fill="#3a4723" opacity="0.85"/>
</svg>`),
        },
        {
            id: 'starter-photo-sunset',
            name: '复古胶片晚霞',
            width: 540,
            height: 360,
            builtin: true,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 360">
  <defs><linearGradient id="ss" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2c3e6b"/><stop offset="52%" stop-color="#c95b48"/><stop offset="100%" stop-color="#f1b95c"/></linearGradient></defs>
  <rect width="540" height="360" fill="url(#ss)"/>
  <circle cx="270" cy="196" r="64" fill="#ffe69e" opacity="0.92"/>
  <path d="M0 248 L540 248 L540 360 L0 360 Z" fill="#1f2842"/>
  <rect x="210" y="264" width="120" height="7" rx="3" fill="#ffd98a" opacity="0.7"/>
  <rect x="236" y="282" width="68" height="5" rx="2" fill="#ffd98a" opacity="0.5"/>
</svg>`),
        },
        {
            id: 'starter-photo-checker',
            name: '蓝白海岸窗景',
            width: 480,
            height: 480,
            builtin: true,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480">
  <rect width="480" height="480" fill="#dbe9f4"/>
  <rect x="0" y="280" width="480" height="200" fill="#3a7ca5"/>
  <circle cx="350" cy="120" r="46" fill="#f7c85c"/>
  <path d="M40 480 L40 80 Q240 16 440 80 L440 480 Z" fill="none" stroke="#f8f5ee" stroke-width="46"/>
</svg>`),
        },
    ];

    const cutouts: CollageCutoutAsset[] = [
        {
            id: 'starter-cutout-paddle',
            name: '复古乒乓球拍',
            width: 540,
            height: 360,
            builtin: true,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 360">
  <defs>
    <radialGradient id="pr" cx="42%" cy="40%" r="60%"><stop offset="0%" stop-color="#e84942"/><stop offset="100%" stop-color="#b42422"/></radialGradient>
    <linearGradient id="ph" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e3c095"/><stop offset="100%" stop-color="#ad7d4c"/></linearGradient>
  </defs>
  <g transform="rotate(-14 270 180)">
    <path d="M350 156 L516 142 C526 142 530 154 528 176 C526 196 520 206 510 206 L348 194 Z" fill="url(#ph)" stroke="#6d4a26" stroke-width="4"/>
    <path d="M352 178 L522 172" stroke="#2d4c8a" stroke-width="8"/>
    <path d="M352 186 L520 180" stroke="#c8372d" stroke-width="5"/>
    <ellipse cx="218" cy="186" rx="164" ry="126" fill="#d9b282" stroke="#855a30" stroke-width="5"/>
    <ellipse cx="218" cy="176" rx="160" ry="122" fill="url(#pr)" stroke="#8e1b1a" stroke-width="4"/>
  </g>
</svg>`),
        },
        {
            id: 'starter-cutout-house',
            name: '明黄木屋',
            width: 360,
            height: 300,
            builtin: true,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 300">
  <rect x="266" y="40" width="28" height="84" fill="#9c4a35" stroke="#5b281c" stroke-width="3"/>
  <rect x="52" y="128" width="256" height="142" fill="#f7d147" stroke="#997718" stroke-width="4"/>
  <path d="M34 134 L144 46 L254 134 Z" fill="#3a4149" stroke="#22262b" stroke-width="4" stroke-linejoin="round"/>
  <path d="M144 46 L284 46 L326 134 L254 134 Z" fill="#4e5660" stroke="#22262b" stroke-width="4" stroke-linejoin="round"/>
  <rect x="130" y="182" width="44" height="88" rx="2" fill="#ffffff" stroke="#856817" stroke-width="3"/>
  <rect x="74" y="164" width="38" height="46" fill="#e9f2fa" stroke="#ffffff" stroke-width="5"/>
  <rect x="196" y="164" width="84" height="46" fill="#e9f2fa" stroke="#ffffff" stroke-width="5"/>
  <line x1="238" y1="164" x2="238" y2="210" stroke="#ffffff" stroke-width="4"/>
  <rect x="128" y="88" width="32" height="32" fill="#e9f2fa" stroke="#ffffff" stroke-width="4"/>
</svg>`),
        },
        {
            id: 'starter-cutout-flower',
            name: '复古太阳花',
            width: 240,
            height: 240,
            builtin: true,
            url: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">
  <g transform="translate(120,120)">
    ${Array.from({ length: 12 }, (_, i) => `<ellipse cx="0" cy="-64" rx="18" ry="42" fill="#f5b82e" stroke="#b9770e" stroke-width="2" transform="rotate(${i * 30})"/>`).join('')}
    <circle r="34" fill="#5e3a1c" stroke="#3c220e" stroke-width="3"/>
    <circle r="22" fill="#7c4e27"/>
  </g>
</svg>`),
        },
    ];

    return { photos, cutouts };
}

/** 构造开屏即可玩的高颜值纸艺拼贴初始布局 */
export function createStarterCollageItems(
    kit: CollageKitAsset[],
    photos: CollagePhotoAsset[],
    cutouts: CollageCutoutAsset[],
): CollageItem[] {
    const paddle = cutouts.find((c) => c.id === 'starter-cutout-paddle');
    const house = cutouts.find((c) => c.id === 'starter-cutout-house');
    const hills = photos.find((p) => p.id === 'starter-photo-hills');
    const tape = kit.find((k) => k.id === 'kit-tape-masking');
    const stamp = kit.find((k) => k.id === 'kit-stamp-par-avion');

    const items: CollageItem[] = [];
    if (paddle) {
        items.push({
            id: 'init-paddle',
            name: paddle.name,
            srcUrl: paddle.url,
            kind: 'cutout',
            x: 420,
            y: 440,
            width: 540,
            height: 360,
            scale: 1.05,
            rotation: -6,
            zIndex: 1,
            opacity: 1,
            flipH: false,
            flipV: false,
            hasBorder: false,
            borderSeed: 11,
        });
    }
    if (tape) {
        items.push({
            id: 'init-tape-1',
            name: tape.name,
            srcUrl: tape.url,
            kind: 'tape',
            x: 315,
            y: 195,
            width: 240,
            height: 68,
            scale: 0.9,
            rotation: 4,
            zIndex: 2,
            opacity: 0.95,
            flipH: false,
            flipV: false,
            hasBorder: false,
            borderSeed: 22,
        });
        items.push({
            id: 'init-tape-2',
            name: tape.name,
            srcUrl: tape.url,
            kind: 'tape',
            x: 345,
            y: 252,
            width: 220,
            height: 64,
            scale: 0.85,
            rotation: -3,
            zIndex: 3,
            opacity: 0.95,
            flipH: false,
            flipV: false,
            hasBorder: false,
            borderSeed: 23,
        });
    }
    if (house) {
        items.push({
            id: 'init-house',
            name: house.name,
            srcUrl: house.url,
            kind: 'cutout',
            x: 300,
            y: 410,
            width: 280,
            height: 234,
            scale: 1,
            rotation: 0,
            zIndex: 4,
            opacity: 1,
            flipH: false,
            flipV: false,
            hasBorder: true,
            borderSeed: 42,
        });
    }
    if (hills) {
        items.push({
            id: 'init-hills',
            name: hills.name,
            srcUrl: hills.url,
            kind: 'photo',
            x: 540,
            y: 660,
            width: 480,
            height: 240,
            scale: 1,
            rotation: -4,
            zIndex: 5,
            opacity: 1,
            flipH: false,
            flipV: false,
            hasBorder: true,
            borderSeed: 77,
        });
    }
    if (stamp) {
        items.push({
            id: 'init-stamp',
            name: stamp.name,
            srcUrl: stamp.url,
            kind: 'stamp',
            x: 610,
            y: 165,
            width: 220,
            height: 103,
            scale: 0.92,
            rotation: 8,
            zIndex: 6,
            opacity: 0.92,
            flipH: false,
            flipV: false,
            hasBorder: false,
            borderSeed: 91,
        });
    }
    return items;
}
