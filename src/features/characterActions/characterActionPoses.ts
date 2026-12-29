import type { CharacterAction } from './characterActions';

const poses = import.meta.glob('./poses/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const actionPoseUrl = (action: CharacterAction) => {
    const url = poses[`./poses/${action.pose}.png`] || '';
    return url.startsWith('/') ? new URL(url, window.location.href).href : url;
};
