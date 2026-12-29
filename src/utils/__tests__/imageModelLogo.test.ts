import { expect, it } from 'vitest';
import { getImageModelLogoUrl } from '../imageModelLogo';
import { getMusicModelLogoUrl } from '../musicModelLogo';
import {
    HUNYUAN_3D_PRO_FAL_MODEL_ID,
    HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
} from '../hunyuan3dFal';
import { TRIPO_H3_FAL_MODEL_ID } from '../tripo3dFal';
import { ABOT_WORLD_FAL_MODEL_ID } from '../abotWorldFal';
import { shouldShowBrandModelLogo } from '../modelBrandLogoGate';

it('maps Hunyuan and Tripo 3D models to vendor logos', () => {
    expect(getImageModelLogoUrl(HUNYUAN_3D_PRO_FAL_MODEL_ID, true)).toContain('hunyuan');
    expect(getImageModelLogoUrl(HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID, false)).toContain('hunyuan');
    expect(getImageModelLogoUrl(TRIPO_H3_FAL_MODEL_ID, true)).toContain('tripo');
    expect(getImageModelLogoUrl('tripo_text_to_model_h3', false)).toContain('tripo');
    expect(getImageModelLogoUrl(ABOT_WORLD_FAL_MODEL_ID, true)).toContain('qwen');
    expect(getImageModelLogoUrl('fibo-2-generate-fal', true)).toContain('briaai');
    expect(getImageModelLogoUrl('Fibo 2.0 - Fal', false)).toContain('briaai');
    expect(getImageModelLogoUrl('bria/fibo-2/generate', true)).toContain('briaai');
    expect(getImageModelLogoUrl('moss-image-fal', true)).toContain('moss');
    expect(getImageModelLogoUrl('MOSS Image - Fal', false)).toContain('moss');
    expect(getImageModelLogoUrl('heygen-voice-fal', true)).toContain('heygen');
    expect(getImageModelLogoUrl('heygen-voice-turbo-fal', false)).toContain('heygen');
    expect(getImageModelLogoUrl('minimax-h3-image-fal', true)).toContain('minimax-color');
    expect(getImageModelLogoUrl('MiniMax H3 Image - Fal', false)).toContain('minimax-color');
    expect(getImageModelLogoUrl('runware:minimax-h3-image', true)).toContain('minimax-color');
    expect(getImageModelLogoUrl('MiniMax H3 Image Highspeed · Runware', false)).toContain('minimax-color');
    expect(getMusicModelLogoUrl('HeyGen Voice - Fal', true)).toContain('heygen');
    expect(getMusicModelLogoUrl('HeyGen Voice Turbo - Fal', false)).toContain('heygen');
    expect(shouldShowBrandModelLogo(ABOT_WORLD_FAL_MODEL_ID, { isHidden: false })).toBe(true);
});
