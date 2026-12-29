import { describe, expect, it } from 'vitest';
import { buildDirectorCameraPrompt, buildDirectorLookPrompt, createPaletteHarmony, DIRECTOR_CAMERA_OPTIONS, DIRECTOR_MAX_MOTIONS, DIRECTOR_MOTIONS, DIRECTOR_PALETTES, DIRECTOR_STYLES, EMPTY_DIRECTOR_LOOK, readDirectorCamera, readDirectorLook } from './directorToolbox';

describe('director toolbox generation settings', () => {
    it('keeps old nodes and automatic/reset settings neutral', () => {
        expect(buildDirectorLookPrompt(undefined)).toBe('');
        expect(buildDirectorLookPrompt(EMPTY_DIRECTOR_LOOK)).toBe('');
        expect(buildDirectorLookPrompt({ paletteId: 'missing', styleId: 'missing', motionIds: ['missing'] })).toBe('');
        expect(readDirectorLook({ motionId: 'not-a-move' }).motionIds).toEqual([]);
        expect(buildDirectorCameraPrompt(undefined)).toBe('');
        expect(buildDirectorCameraPrompt({ cameraId: 'missing' })).toBe('');
    });

    it('matches the official Jimeng preset ids and order', () => {
        expect(DIRECTOR_STYLES.map(style => style.id).join(',')).toBe('wes_anderson,3d_animation,dark_action_anime,hong_kong_night,gothic_horror,shaw_brothers_wuxia,zombie_train,hyper_frenzy,taiwan_idol_drama,liminal_space');
        expect(DIRECTOR_PALETTES).toHaveLength(27);
        expect(DIRECTOR_PALETTES[0]).toMatchObject({ id: 'japanese_fresh', name: '日系清新色调' });
        for (const palette of DIRECTOR_PALETTES) expect(palette.colors).toHaveLength(8);
        expect(DIRECTOR_MOTIONS.map(motion => motion.name).join(',')).toBe('迎面跟拍,侧面跟拍,镜头左移,镜头右移,镜头上移,镜头下移,急速推进,急速后移,FPV穿越机,一镜到底,盘旋抬升,手持拍摄,低角度环绕,第一视角,希区柯克,子弹时间,快速摇摄,定格抽帧,焦点转移,机械臂');
        expect(DIRECTOR_MOTIONS[0].id).toBe('lead_follow');
        expect(DIRECTOR_CAMERA_OPTIONS.cameraId.map(o => o.name).join(',')).toBe('现代数字,电影胶片,VHS磁带,纪实胶片,黑白纪实,Y2K卡片机');
        expect(DIRECTOR_CAMERA_OPTIONS.focalLengthId.map(o => o.value)).toEqual([24, 35, 85, 135]);
        expect(DIRECTOR_CAMERA_OPTIONS.apertureId.map(o => o.value)).toEqual([1.4, 4, 11]);
        for (const style of DIRECTOR_STYLES) expect(style.tags).toHaveLength(3);
    });

    it('combines a color direction and a rendering style without editing the user prompt', () => {
        const look = { ...EMPTY_DIRECTOR_LOOK, paletteId: 'cool_teal_amber', styleId: 'dark_action_anime' };
        const prompt = buildDirectorLookPrompt(look);
        expect(prompt).toContain('治愈日漫风');
        expect(prompt).toContain('teal shadows with amber highlights');
        for (const color of DIRECTOR_PALETTES[4].colors) expect(prompt).toContain(color);
        expect(buildDirectorLookPrompt(JSON.parse(JSON.stringify(look)))).toBe(prompt);
        expect(buildDirectorLookPrompt({ ...look, paletteId: null })).not.toContain('Color direction');
        expect(buildDirectorLookPrompt({ ...look, styleId: null })).not.toContain('治愈日漫风');
    });

    it('maps legacy ids saved by older versions to the official ones', () => {
        expect(readDirectorLook({ paletteId: 'teal', styleId: 'anime', motionId: 'frontal-follow' })).toMatchObject({ paletteId: 'cool_teal_amber', styleId: 'dark_action_anime', motionIds: ['lead_follow'] });
        expect(readDirectorLook({ styleId: 'watercolor' }).styleId).toBeNull();
        expect(readDirectorCamera({ cameraId: 'arri-alexa-65', lensId: 'hawk-v-lite', focalLengthId: 'fl-85', apertureId: 'f1.4' })).toEqual({ cameraId: 'modern_digital', lensId: 'cinema_screen_lens', focalLengthId: 'focal_85mm', apertureId: 'aperture_f1_4' });
        expect(readDirectorCamera({ focalLengthId: 'fl-50' }).focalLengthId).toBeNull();
    });

    it('applies camera only to images and camera motion only to videos, like Jimeng', () => {
        const camera = { cameraId: 'vhs_tape', focalLengthId: 'focal_35mm' };
        expect(buildDirectorCameraPrompt(camera, 'image')).toContain('VHS');
        expect(buildDirectorCameraPrompt(camera, 'video')).toBe('');
        expect(buildDirectorCameraPrompt({ cameraId: 'y2k_compact' }, 'image')).toContain('Y2K');
        const look = { styleId: 'zombie_train', motionIds: ['handheld'] };
        expect(buildDirectorLookPrompt(look, 'video')).toContain('手持拍摄');
        expect(buildDirectorLookPrompt(look, 'image')).not.toContain('手持拍摄');
        expect(buildDirectorLookPrompt(look, 'image')).toContain('丧尸列车');
    });

    it('keeps up to five camera movements in the order they were picked', () => {
        const ids = DIRECTOR_MOTIONS.slice(0, 7).map(m => m.id);
        const look = readDirectorLook({ motionIds: [ids[2], ids[0], ids[2], ...ids] });
        expect(look.motionIds).toHaveLength(DIRECTOR_MAX_MOTIONS);
        expect(look.motionIds.slice(0, 2)).toEqual([ids[2], ids[0]]);
        const prompt = buildDirectorLookPrompt({ motionIds: [ids[1], ids[0]] });
        expect(prompt.indexOf(DIRECTOR_MOTIONS[1].name)).toBeLessThan(prompt.indexOf(DIRECTOR_MOTIONS[0].name));
    });

    it('persists custom palettes, uses the first color as primary, and isolates drafts', () => {
        const saved = { paletteId: 'custom-one', styleId: null, customPalettes: [{ id: 'custom-one', name: '自定义', colors: ['#224466', '#FEDCBA'] }] };
        const draft = readDirectorLook(saved);
        draft.customPalettes[0].colors[0] = '#000000';
        expect(saved.customPalettes[0].colors[0]).toBe('#224466');
        expect(buildDirectorLookPrompt(saved)).toContain('#224466 as the primary color');
        expect(buildDirectorLookPrompt({ ...saved, paletteId: null })).toBe('');
    });

    it('rejects malformed imported palettes and ignores arbitrary prompt fields', () => {
        expect(readDirectorLook({ paletteId: 'custom-bad', customPalettes: [{ id: 'custom-bad', name: 'Bad', colors: ['red', 'url(x)'] }] })).toEqual(EMPTY_DIRECTOR_LOOK);
        const prompt = buildDirectorLookPrompt({ paletteId: 'japanese_fresh', styleId: '3d_animation', prompt: 'UNTRUSTED', customPalettes: [null, 'bad', {}] });
        expect(prompt).not.toContain('UNTRUSTED');
        for (const palette of DIRECTOR_PALETTES) expect(buildDirectorLookPrompt({ paletteId: palette.id })).toContain(palette.prompt);
        for (const style of DIRECTOR_STYLES) expect(buildDirectorLookPrompt({ styleId: style.id })).toContain(style.prompt);
        for (const motion of DIRECTOR_MOTIONS) {
            const prompt = buildDirectorLookPrompt({ motionIds: [motion.id] });
            expect(prompt).toContain(motion.name);
            expect(prompt).toContain(motion.prompt);
            expect(prompt).not.toContain('Color direction');
        }
    });

    it('generates harmonious colors and handles neutral colors without NaN', () => {
        expect(createPaletteHarmony('#FF0000', 'complementary')).toEqual(['#FF0000', '#00FFFF']);
        expect(createPaletteHarmony('#FF0000', 'triad')).toEqual(['#FF0000', '#00FF00', '#0000FF']);
        expect(createPaletteHarmony('#808080', 'analogous')).toEqual(Array(5).fill('#808080'));
        expect(createPaletteHarmony('invalid', 'triad')).toEqual([]);
    });

    it('keeps the color direction independent from objects in the preview artwork', () => {
        for (const palette of DIRECTOR_PALETTES) {
            expect(buildDirectorLookPrompt({ paletteId: palette.id })).not.toMatch(/\b(robot|chair|arch|vessel|courtyard|walls|stone|foliage)\b/i);
        }
    });
});
