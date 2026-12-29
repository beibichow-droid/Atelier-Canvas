export interface DirectorPalette {
    id: string;
    name: string;
    colors: string[];
}

/**
 * 镜头工坊预设，按即梦画布 `octo_api/v1/generation_specs` 的 `tool_presets.items` 对齐（2026-11-03 读取）：
 * id、显示顺序、名称、风格标签、配色色值与官方一致。官方提示词在服务端拼接、不下发前端，
 * 这里的英文提示词按「名称 + 标签」自行撰写，含义对齐但非官方原文。
 * 官方规则：图片生成可用 相机/风格/配色；视频生成可用 风格/配色/运镜，运镜最多 5 个。
 */
export type DirectorTarget = 'image' | 'video';

export interface DirectorLookConfig {
    paletteId: string | null;
    styleId: string | null;
    /** 镜头工坊「运镜」，按选择顺序，最多 DIRECTOR_MAX_MOTIONS 个；空数组表示自动。 */
    motionIds: string[];
    customPalettes: DirectorPalette[];
}

export const DIRECTOR_MAX_MOTIONS = 5;

/** 官方 27 套配色；名称取即梦线上文案（个别与接口 fallback 不同时以线上为准）。 */
export const DIRECTOR_PALETTES = [
    { id: 'japanese_fresh', name: '日系清新色调', colors: ['#F1EEE7', '#C7D5DF', '#B8B7CB', '#D8E6E9', '#8E98B2', '#555F75', '#F0DCCF', '#DDBAA9'], prompt: 'Japanese fresh color grading, airy off-white and pale sky blue, soft lavender-grey shadows, gentle peach accents, low contrast and bright exposure' },
    { id: 'mist_blue_ivory', name: '雾蓝米白色调', colors: ['#A8BAC4', '#E3DED0', '#B7AA8E', '#7F98A8', '#9B8975', '#8F9A82', '#C7A08D', '#414A50'], prompt: 'misty blue and warm ivory palette, cool soft shadows, sandy beige midtones, quiet low-saturation grading' },
    { id: 'retro_candy', name: '复古糖果色调', colors: ['#F4A8B9', '#F5CBA7', '#D4A8C7', '#FFE9EC', '#8FA0B3', '#7E7089', '#E8A798', '#5B4A63'], prompt: 'retro candy pastel palette, bubblegum pink, peach and lilac, soft dusty-blue accents, sweet nostalgic grading' },
    { id: 'warm_yellow_taupe', name: '暖黄灰褐色调', colors: ['#C69A48', '#D2BB86', '#66634A', '#59402D', '#B98262', '#4F615B', '#A84335', '#1D1A15'], prompt: 'warm golden yellow highlights over taupe and olive midtones, deep brown shadows, small brick-red accents' },
    { id: 'cool_teal_amber', name: '冷青琥珀色调', colors: ['#123C40', '#061719', '#9B9948', '#B66F25', '#315C66', '#70272A', '#A8795C', '#CAC8A6'], prompt: 'cinematic deep teal shadows with amber highlights, warm skin tones, controlled color contrast' },
    { id: 'french_riviera', name: '南法假日色调', colors: ['#8E9A5E', '#D9D2A0', '#F3EAD7', '#3A3F24', '#5FB0A4', '#A9C6D5', '#C88A66', '#9C8FB8'], prompt: 'French Riviera holiday palette, olive green and pale lemon, sun-washed cream, turquoise sea accents, gentle contrast' },
    { id: 'dune', name: '沙漠史诗色调', colors: ['#C99A5B', '#B9743E', '#E4C48C', '#6E4A2E', '#3A342C', '#C0885E', '#EDE0C6', '#8C8578'], prompt: 'desert epic grading, sand gold and burnt amber, hazy cream highlights, dusty umber shadows, vast warm atmosphere' },
    { id: 'retro_hollywood', name: '复古好莱坞色调', colors: ['#D8A840', '#F4EDDF', '#A83B44', '#D8A898', '#3A2E22', '#2A8A3A', '#3A7ABA', '#F6E6B8'], prompt: 'classic Technicolor Hollywood palette, golden yellow and ivory, saturated ruby red, emerald and royal blue accents, rich vintage contrast' },
    { id: 'fantasy_epic', name: '幻彩史诗色调', colors: ['#8F0B18', '#315D5A', '#607FA3', '#A76522', '#777033', '#9B7A3B', '#A66F54', '#101516'], prompt: 'lush epic chromatic harmony, crimson and antique gold, steel blue and dark teal, deep cinematic shadows' },
    { id: 'faded_warm_yellow', name: '过期暖黄色调', colors: ['#B88932', '#747632', '#1F2417', '#D2A84B', '#E2D09A', '#B27A55', '#514B32', '#673B32'], prompt: 'expired film stock look, mustard yellow cast, olive shadows, faded cream highlights, reddish-brown accents' },
    { id: 'amber_brown', name: '琥珀棕褐色调', colors: ['#9A6434', '#6B4228', '#241A15', '#B8874E', '#D5BE91', '#A87557', '#494534', '#5B302B'], prompt: 'deep amber and sepia brown palette, tobacco shadows, candle-warm highlights, restrained saturation' },
    { id: 'french_red_green', name: '法式红绿色调', colors: ['#315E28', '#B89A2E', '#A63828', '#6F2725', '#182719', '#B77C56', '#477B78', '#D4C68E'], prompt: 'French red-green harmony, forest green and oxblood red, mustard gold, creamy warm highlights' },
    { id: 'dark_green_warm_yellow', name: '墨绿暖黄色调', colors: ['#33483A', '#B28A2E', '#4F7770', '#76523A', '#C8B276', '#A8755C', '#B3543E', '#121A16'], prompt: 'dark ink-green shadows, saffron and pale-gold highlights, warm rust accents, quiet vintage colors' },
    { id: 'grey_green_brick_red', name: '灰绿砖红色调', colors: ['#87A99A', '#24543C', '#182B43', '#B8C8B4', '#6A442D', '#A9785A', '#B65C49', '#101614'], prompt: 'desaturated sage grey-green palette, burnt brick-red accents, misty cool shadows, restrained contrast' },
    { id: 'korean_cool_teal', name: '韩系冷青色调', colors: ['#647776', '#7D877A', '#293738', '#C5CBC6', '#111817', '#A28C79', '#77705E', '#674E49'], prompt: 'Korean cinema cool teal-grey grading, muted green-grey midtones, misty highlights, warm brown accents, moody contrast' },
    { id: 'matrix_brutalist', name: '赛博冷绿色调', colors: ['#607B68', '#B4C1AC', '#243B2D', '#4B7469', '#0B1510', '#A79E79', '#7C7150', '#DCE2CD'], prompt: 'cold cyber green grading, sickly green midtones, black-green shadows, muted khaki accents, brutalist mood' },
    { id: 'dunkirk', name: '灰蓝海岸色调', colors: ['#146F75', '#E5DFC0', '#123F43', '#081918', '#AC927B', '#78918B', '#B3A075', '#414235'], prompt: 'grey-blue coastal palette, cold teal sea tones, overcast beige highlights, dark slate shadows, restrained war-film grading' },
    { id: 'beige_sky_blue', name: '米黄天蓝色调', colors: ['#2FA5A5', '#D6AA63', '#E7D6A2', '#B96543', '#83A98D', '#91C4BD', '#C98B6F', '#284A4A'], prompt: 'airy turquoise sky blue and creamy beige palette, pale sand tones, jade accents, soft peach highlights' },
    { id: 'teal_orange', name: '青橙色调', colors: ['#C87A2A', '#1F5D78', '#E8B85E', '#6E3D1E', '#241611', '#C9976B', '#EDE3CE', '#6E7A80'], prompt: 'strong teal-and-orange complementary grading, petrol-teal shadows, vivid burnt-orange highlights, clear color separation' },
    { id: 'hong_kong_neon', name: '港片霓虹色调', colors: ['#1C3B54', '#5E7A3E', '#A62A4E', '#0C0E10', '#24413A', '#2FA37E', '#D9803A', '#C9926B'], prompt: 'Hong Kong film neon grading, teal-blue night shadows, emerald and magenta neon accents, saturated amber highlights' },
    { id: 'peacock_blue', name: '孔雀蓝色调', colors: ['#0D4059', '#071C2B', '#D8D6CE', '#6F8791', '#B49362', '#B77C78', '#A91424', '#05090D'], prompt: 'deep peacock blue palette, ink-blue shadows, champagne ivory highlights, small muted red accents' },
    { id: 'monochrome_blue', name: '单色蓝色调', colors: ['#56718A', '#A9C2CF', '#243B5A', '#789AA5', '#0D1724', '#D5E0E2', '#899AA5', '#3F4D5B'], prompt: 'monochromatic blue grading, coherent cool blue and silver tonal values, full tonal depth' },
    { id: 'dark_cool', name: '暗黑冷色调', colors: ['#35424E', '#202B35', '#090C10', '#77818A', '#C4C8C8', '#927B6C', '#4A4B3E', '#5A3734'], prompt: 'low-key dark cool grading, graphite and blue-black tones, subdued bronze accents, readable deep shadows' },
    { id: 'monochrome_red', name: '单色红色调', colors: ['#A3131A', '#681017', '#230609', '#C92A28', '#E05B50', '#B77A78', '#4B2020', '#E7AAA0'], prompt: 'dramatic monochromatic red grading, crimson midtones, coral highlights, burgundy-black shadows' },
    { id: 'crimson_purple_grey', name: '绛红紫灰色调', colors: ['#B00018', '#721F25', '#2A0C0B', '#292632', '#754849', '#686777', '#B77C78', '#C28B91'], prompt: 'crimson and purple-grey grading, dusty rose highlights, deep plum shadows, cool violet-grey midtones' },
    { id: 'la_la_land', name: '都市暮色蓝调', colors: ['#5A5566', '#CAB9B2', '#2A2838', '#0D0B0E', '#E0B79A', '#F0E4C8', '#C8A6AE', '#6E5A4A'], prompt: 'city twilight blue-hour grading, dusky violet-blue shadows, blush and apricot highlights, romantic soft glow' },
    { id: 'bw_documentary', name: '黑白纪实色调', colors: ['#808080', '#A6A6A6', '#5A5A5A', '#E4E0D6', '#C9C9C9', '#363636', '#0E0E0E', '#D6D0C4'], prompt: 'neutral black-and-white documentary grading, no color tint, ivory highlights, charcoal blacks, crisp tonal detail' },
];

/** 官方 10 个风格，tags 为卡片下的三个标签。 */
export const DIRECTOR_STYLES = [
    { id: 'wes_anderson', name: '复古对称美学', tags: ['对称构图', '糖果配色', '机械运镜'], prompt: 'Wes Anderson inspired retro aesthetic, perfectly symmetrical centered composition, pastel candy color palette, flat frontal staging, precise mechanical camera moves' },
    { id: '3d_animation', name: '3D动画风', tags: ['3D卡通', '细腻质感', '电影光影'], prompt: 'high-end 3D animated feature style, stylized cartoon characters, finely detailed soft materials, cinematic global illumination and rim light' },
    // 线上文案把这个 id 的标签写成了「暗黑线稿 / 快切定格 / 爆裂特效」，与名称和示例图不符，这里沿用接口里与名称一致的标签
    { id: 'dark_action_anime', name: '治愈日漫风', tags: ['赛璐璐', '柔和水彩', '治愈童话'], prompt: 'healing Japanese anime film style, clean cel-shaded characters, soft hand-painted watercolor backgrounds, warm gentle fairy-tale atmosphere' },
    { id: 'hong_kong_night', name: '港夜迷离风', tags: ['冷绿暖黄', '胶片颗粒', '慢门拖影'], prompt: '1990s Hong Kong night cinema style, cold green and warm sodium-yellow light, heavy film grain, slow-shutter step-printed motion blur, dreamy urban melancholy' },
    { id: 'gothic_horror', name: '哥特式恐怖', tags: ['浓郁冷色', '戏剧暗影', '诡异对称'], prompt: 'gothic horror film style, rich cold blue and deep crimson tones, dramatic chiaroscuro shadows, eerie symmetrical framing, ornate decaying architecture' },
    { id: 'shaw_brothers_wuxia', name: '邵氏武侠风', tags: ['戏曲式棚景', '浓烈撞色', '急推急拉'], prompt: 'classic Shaw Brothers wuxia film style, theatrical painted studio sets, bold saturated clashing colors, sudden crash zooms in and out, 1970s film texture' },
    { id: 'zombie_train', name: '丧尸列车', tags: ['冷灰色调', '狭窄构图', '手持跟拍'], prompt: 'Korean zombie thriller style, cold desaturated grey-green grading, cramped narrow framing inside confined spaces, urgent handheld tracking camera' },
    { id: 'hyper_frenzy', name: '美式迷幻青春', tags: ['蓝紫霓虹', '柔焦光晕', '动态跟拍'], prompt: 'American psychedelic youth film style, blue and purple neon lighting, soft-focus glow and halation, energetic dynamic tracking shots' },
    { id: 'taiwan_idol_drama', name: '台湾偶像剧', tags: ['千禧暖黄', '复古DV', '柔焦平光'], prompt: 'early-2000s Taiwanese idol drama style, warm millennial yellow tint, retro DV camcorder texture, soft-focus flat frontal lighting' },
    { id: 'liminal_space', name: '异常阈限空间', tags: ['灰黄冷调', '空旷构图', '低清噪点'], prompt: 'liminal space aesthetic, empty uncanny interiors, greyish-yellow fluorescent cold tone, wide empty composition, low-resolution digital noise' },
];

export interface DirectorCameraOption { id: string; name: string; value?: number; prompt: string; targets?: DirectorTarget[] }
export type DirectorCameraAxis = 'cameraId' | 'lensId' | 'focalLengthId' | 'apertureId';
/** 相机（成像风格）。存在节点 settings.cinemaConfig 里，字段沿用旧结构。 */
export const DIRECTOR_CAMERA_OPTIONS: Record<DirectorCameraAxis, DirectorCameraOption[]> = {
    cameraId: [
        { id: 'modern_digital', name: '现代数字', prompt: 'shot on a modern digital cinema camera, clean high-dynamic-range image, natural color science, crisp detail' },
        { id: 'warm_35mm_film', name: '电影胶片', prompt: '35mm motion picture film look, warm color rendering, organic film grain, soft highlight roll-off' },
        { id: 'vhs_tape', name: 'VHS磁带', prompt: 'VHS tape footage look, analog video noise, color bleeding, soft low resolution, faint tracking lines' },
        { id: 'documentary_16mm_film', name: '纪实胶片', prompt: '16mm documentary film look, visible grain, natural available light, slightly muted colors' },
        { id: 'bw_documentary', name: '黑白纪实', prompt: 'black-and-white documentary photography, high-contrast monochrome, natural grain' },
        { id: 'y2k_compact', name: 'Y2K卡片机', prompt: 'Y2K compact digital camera snapshot, direct on-camera flash, slight overexposure, early-2000s digital colors', targets: ['image'] },
    ],
    lensId: [
        { id: 'clean_sharp_lens', name: '干净锐利镜头', prompt: 'clean sharp modern lens, high micro-contrast, no distortion' },
        { id: 'cinema_screen_lens', name: '银幕电影镜头', prompt: 'cinema anamorphic lens, widescreen look, oval bokeh, subtle horizontal lens flares' },
        { id: 'warm_vintage_lens', name: '暖调复古镜头', prompt: 'warm vintage lens, gentle softness, lower contrast, warm golden rendering' },
        { id: 'soft_mist_lens', name: '黑柔滤镜镜头', prompt: 'black mist diffusion filter, blooming highlights, softened contrast, dreamy glow' },
        { id: 'fisheye_lens', name: '鱼眼广角镜头', prompt: 'fisheye ultra-wide lens, strong barrel distortion, exaggerated perspective' },
        { id: 'light_leak_lens', name: '漏光镜头', prompt: 'analog light leaks, warm orange and red light-leak flares bleeding in from the frame edges' },
    ],
    focalLengthId: [
        { id: 'focal_24mm', name: '24mm', value: 24, prompt: '24mm wide-angle lens, expansive environment, strong spatial depth' },
        { id: 'focal_35mm', name: '35mm', value: 35, prompt: '35mm lens, natural storytelling perspective' },
        { id: 'focal_85mm', name: '85mm', value: 85, prompt: '85mm portrait lens, flattering perspective compression' },
        { id: 'focal_135mm', name: '135mm', value: 135, prompt: '135mm telephoto lens, strongly compressed background' },
    ],
    apertureId: [
        { id: 'aperture_f1_4', name: 'f1.4浅景深', value: 1.4, prompt: 'f/1.4 shallow depth of field, creamy bokeh, subject isolated from the background' },
        { id: 'aperture_f4', name: 'f4中景深', value: 4, prompt: 'f/4 moderate depth of field' },
        { id: 'aperture_f11', name: 'f11深景深', value: 11, prompt: 'f/11 deep depth of field, foreground and background both sharp' },
    ],
};

/** 旧版 id → 官方 id。旧节点、画布 Agent 写入的旧值靠它继续生效；对不上的旧值视为自动。 */
const LEGACY_IDS: Record<string, string> = {
    // 配色（旧版名称基本就是官方名称去掉「色调」）
    mist: 'mist_blue_ivory', candy: 'retro_candy', honey: 'warm_yellow_taupe', teal: 'cool_teal_amber', holiday: 'french_riviera',
    sand: 'dune', classic: 'retro_hollywood', epic: 'fantasy_epic', expired: 'faded_warm_yellow', amber: 'amber_brown',
    french: 'french_red_green', forest: 'dark_green_warm_yellow', 'grey-green': 'grey_green_brick_red', korean: 'korean_cool_teal',
    cyber: 'matrix_brutalist', steel: 'dunkirk', sky: 'beige_sky_blue', 'orange-teal': 'teal_orange', neon: 'hong_kong_neon',
    peacock: 'peacock_blue', 'mono-blue': 'monochrome_blue', dark: 'dark_cool', 'mono-red': 'monochrome_red',
    burgundy: 'crimson_purple_grey', mauve: 'la_la_land', mono: 'bw_documentary',
    // 风格
    anime: 'dark_action_anime', clay: '3d_animation',
    // 相机机身 / 镜头 / 焦距 / 光圈
    'arri-alexa-35': 'modern_digital', 'arri-alexa-65': 'modern_digital', 'red-v-raptor': 'modern_digital', 'sony-venice': 'modern_digital', 'panavision-dxl2': 'modern_digital', 'imax-keighley': 'modern_digital',
    'arricam-lt': 'warm_35mm_film', 'arriflex-435': 'warm_35mm_film', 'imax-film': 'warm_35mm_film', 'arriflex-16sr': 'documentary_16mm_film',
    'zeiss-ultra': 'clean_sharp_lens', 'arri-signature': 'clean_sharp_lens', 'panavision-primo': 'clean_sharp_lens', 'cooke-s4': 'clean_sharp_lens',
    'hawk-v-lite': 'cinema_screen_lens', 'hawk-class-x': 'cinema_screen_lens', 'jdc-xtal': 'cinema_screen_lens', 'panavision-c': 'cinema_screen_lens',
    'canon-k35': 'warm_vintage_lens', 'cooke-sf-18x': 'warm_vintage_lens', 'cooke-speed-panchro': 'warm_vintage_lens', petzval: 'warm_vintage_lens', helios: 'warm_vintage_lens',
    lensbaby: 'soft_mist_lens',
    'fl-24': 'focal_24mm', 'fl-35': 'focal_35mm', 'fl-85': 'focal_85mm', 'fl-135': 'focal_135mm',
    'f1.4': 'aperture_f1_4', f4: 'aperture_f4', f11: 'aperture_f11',
    // 运镜
    'frontal-follow': 'lead_follow',
    'side-follow': 'side_tracking',
    'move-left': 'truck_left',
    'move-right': 'truck_right',
    'move-up': 'pedestal_up',
    'move-down': 'pedestal_down',
    'crash-in': 'rapid_dolly_in',
    'crash-out': 'rapid_dolly_out',
    'fpv': 'fpv_drone',
    'spiral-rise': 'orbit_rise',
    'low-orbit': 'low_angle_orbit',
    'hitchcock': 'dolly_zoom',
    'bullet-time': 'bullet_time',
    'whip-pan': 'whip_pan',
    'stutter': 'stop_motion',
    'rack-focus': 'rack_focus',
    'robot-arm': 'robotic_arm',
};
const resolveId = <T extends { id: string }>(list: readonly T[], raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const id = LEGACY_IDS[raw] ?? raw;
    return list.some(item => item.id === id) ? id : null;
};

/** 节点里的相机设置；只保留认得的官方 id（旧 id 先映射）。 */
export function readDirectorCamera(value: unknown): Record<DirectorCameraAxis, string | null> {
    const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    return {
        cameraId: resolveId(DIRECTOR_CAMERA_OPTIONS.cameraId, raw.cameraId),
        lensId: resolveId(DIRECTOR_CAMERA_OPTIONS.lensId, raw.lensId),
        focalLengthId: resolveId(DIRECTOR_CAMERA_OPTIONS.focalLengthId, raw.focalLengthId),
        apertureId: resolveId(DIRECTOR_CAMERA_OPTIONS.apertureId, raw.apertureId),
    };
}

/** 节点类型 → 镜头工坊生效的输出类型。 */
export const directorTargetFor = (nodeType: string | undefined): DirectorTarget => nodeType === 'gen-video' ? 'video' : 'image';

/** 相机只作用于图片生成（与即梦一致）；Y2K卡片机另外限定图片。 */
export function buildDirectorCameraPrompt(value: unknown, target: DirectorTarget = 'image'): string {
    if (target !== 'image') return '';
    const config = readDirectorCamera(value);
    return (Object.keys(DIRECTOR_CAMERA_OPTIONS) as DirectorCameraAxis[])
        .map(axis => DIRECTOR_CAMERA_OPTIONS[axis].find(option => option.id === config[axis]))
        .filter((option): option is DirectorCameraOption => !!option && (!option.targets || option.targets.includes(target)))
        .map(option => option.prompt)
        .join(', ');
}

/** 官方 20 个运镜，顺序与 id 同即梦。 */
export const DIRECTOR_MOTIONS = [
    { id: 'lead_follow', name: '迎面跟拍', prompt: 'Camera movement「迎面跟拍」: frontal tracking shot, the camera faces the subject and moves with them as they walk toward the lens, subject stays centered' },
    { id: 'side_tracking', name: '侧面跟拍', prompt: 'Camera movement「侧面跟拍」: side tracking shot, the camera trucks alongside the subject and matches their pace' },
    { id: 'truck_left', name: '镜头左移', prompt: 'Camera movement「镜头左移」: smooth lateral camera move to the left, the frame travels left across the scene' },
    { id: 'truck_right', name: '镜头右移', prompt: 'Camera movement「镜头右移」: smooth lateral camera move to the right, the frame travels right across the scene' },
    { id: 'pedestal_up', name: '镜头上移', prompt: 'Camera movement「镜头上移」: the camera rises in a gentle boom up, revealing the space above' },
    { id: 'pedestal_down', name: '镜头下移', prompt: 'Camera movement「镜头下移」: the camera descends in a gentle boom down toward the subject' },
    { id: 'rapid_dolly_in', name: '急速推进', prompt: 'Camera movement「急速推进」: rapid push-in, the camera rushes quickly toward the subject' },
    { id: 'rapid_dolly_out', name: '急速后移', prompt: 'Camera movement「急速后移」: rapid pull-back, the camera rushes quickly away and reveals the wider scene' },
    { id: 'fpv_drone', name: 'FPV穿越机', prompt: 'Camera movement「FPV穿越机」: FPV drone fly-through, fast low agile flight weaving through the space' },
    { id: 'oner', name: '一镜到底', prompt: 'Camera movement「一镜到底」: one continuous take with no cuts, a single unbroken camera move through the whole scene' },
    { id: 'orbit_rise', name: '盘旋抬升', prompt: 'Camera movement「盘旋抬升」: the camera orbits the subject while steadily rising' },
    { id: 'handheld', name: '手持拍摄', prompt: 'Camera movement「手持拍摄」: handheld camera with organic slight shake and natural breathing movement' },
    { id: 'low_angle_orbit', name: '低角度环绕', prompt: 'Camera movement「低角度环绕」: low-angle orbit, the camera circles the subject close to the ground' },
    { id: 'pov', name: '第一视角', prompt: 'Camera movement「第一视角」: first-person point of view, the camera moves as the viewer\'s own eyes' },
    { id: 'dolly_zoom', name: '希区柯克', prompt: 'Camera movement「希区柯克」: Hitchcock dolly zoom, the camera moves closer while the lens zooms out so the background stretches and the subject stays the same size' },
    { id: 'bullet_time', name: '子弹时间', prompt: 'Camera movement「子弹时间」: bullet time, the subject stays frozen while the camera arcs around them' },
    { id: 'whip_pan', name: '快速摇摄', prompt: 'Camera movement「快速摇摄」: fast whip pan, a rapid horizontal camera swing with directional motion blur' },
    { id: 'stop_motion', name: '定格抽帧', prompt: 'Camera movement「定格抽帧」: freeze-frame stutter, motion holds and steps forward in discrete frames' },
    { id: 'rack_focus', name: '焦点转移', prompt: 'Camera movement「焦点转移」: rack focus, focus shifts from one plane to another' },
    { id: 'robotic_arm', name: '机械臂', prompt: 'Camera movement「机械臂」: precise robotic-arm camera move, mechanically smooth and perfectly controlled' },
];

export const EMPTY_DIRECTOR_LOOK: DirectorLookConfig = { paletteId: null, styleId: null, motionIds: [], customPalettes: [] };
export const isDirectorHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

/** Imported node settings are untrusted; keep only complete, renderable palettes and known preset ids. */
export function readDirectorLook(value: unknown): DirectorLookConfig {
    if (!value || typeof value !== 'object') return { ...EMPTY_DIRECTOR_LOOK, motionIds: [] };
    const raw = value as Record<string, unknown>;
    const customPalettes = (Array.isArray(raw.customPalettes) ? raw.customPalettes : []).filter((p): p is DirectorPalette => (
        !!p && typeof p.id === 'string' && p.id.startsWith('custom-') && typeof p.name === 'string' &&
        Array.isArray(p.colors) && p.colors.length >= 2 && p.colors.length <= 8 &&
        p.colors.every((c: unknown) => typeof c === 'string' && isDirectorHex(c))
    )).map(p => ({ id: p.id, name: p.name.slice(0, 32), colors: [...p.colors] }));
    // 旧版只存单个 motionId；新版 motionIds 按选择顺序，去重后截到上限
    const rawMotions = Array.isArray(raw.motionIds) ? raw.motionIds : [raw.motionId];
    const motionIds = [...new Set(rawMotions.map(id => resolveId(DIRECTOR_MOTIONS, id)).filter((id): id is string => !!id))].slice(0, DIRECTOR_MAX_MOTIONS);
    const customId = typeof raw.paletteId === 'string' && customPalettes.some(p => p.id === raw.paletteId) ? raw.paletteId : null;
    return {
        paletteId: customId ?? resolveId(DIRECTOR_PALETTES, raw.paletteId),
        styleId: resolveId(DIRECTOR_STYLES, raw.styleId),
        motionIds,
        customPalettes,
    };
}

/** 风格、配色对图片和视频都生效；运镜只对视频生效（与即梦的 tool_kinds 一致）。 */
export function buildDirectorLookPrompt(value: unknown, target: DirectorTarget = 'video'): string {
    const config = readDirectorLook(value);
    const preset = DIRECTOR_PALETTES.find(p => p.id === config.paletteId);
    const custom = config.customPalettes.find(p => p.id === config.paletteId);
    const style = DIRECTOR_STYLES.find(s => s.id === config.styleId);
    const motions = target === 'video' ? config.motionIds.map(id => DIRECTOR_MOTIONS.find(m => m.id === id)!).filter(Boolean) : [];
    return [
        style && `Visual style「${style.name}」: ${style.prompt}`,
        preset && `Color direction: ${preset.prompt}; palette ${preset.colors.join(', ')}`,
        custom && `Color direction: use a cohesive palette of ${custom.colors.join(', ')}, with ${custom.colors[0]} as the primary color`,
        motions.length > 1 ? `Camera movements in order: ${motions.map(m => m.prompt).join('; then ')}` : motions[0]?.prompt,
    ].filter(Boolean).join('. ');
}

export type PaletteHarmony = 'free' | 'analogous' | 'complementary' | 'triad';

/** Rotate a base color's hue while preserving its saturation and lightness. */
export function createPaletteHarmony(hex: string, mode: PaletteHarmony): string[] {
    if (!isDirectorHex(hex)) return [];
    if (mode === 'free') return [hex.toUpperCase()];
    const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(...rgb), min = Math.min(...rgb), d = max - min, light = (max + min) / 2;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * light - 1));
    const [r, g, b] = rgb;
    const hue = d === 0 ? 0 : 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
    const offsets = mode === 'analogous' ? [0, -30, 30, -60, 60] : mode === 'complementary' ? [0, 180] : [0, 120, 240];
    return offsets.map(offset => {
        const h = ((hue + offset + 360) % 360) / 60, c = (1 - Math.abs(2 * light - 1)) * sat;
        const x = c * (1 - Math.abs(h % 2 - 1)), m = light - c / 2;
        const channels = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
        return '#' + channels.map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
    });
}
