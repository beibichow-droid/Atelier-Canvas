export const PLAN_VIEW = {
    color: {
        underlay: 'rgba(0,0,0,0.38)',
        markerCore: 'rgba(8,10,12,0.78)',
        active: '#EFD77A',
        whiteStroke: 'rgba(255,255,255,0.72)',
        surface: '#030507',
    },
    kindFallback: {
        camera: '#B7A66A',
        person: '#66B8A6',
        object: '#D8B45F',
        light: '#C7A35A',
    },
    marker: {
        visualScale: 1.55,
        direction: { y: -17, size: 5.8 },
        person: { radius: 7.1 },
        object: { size: 9.6, cornerRadius: 2 },
        light: { size: 8.4 },
        camera: {
            glyphScale: 0.68,
            fovShortRadius: 48,
            fovEditRadius: 260,
            handleDistance: 66,
            handleWidth: 17,
            handleHeight: 7,
            hitWidth: 30,
            hitHeight: 24,
        },
    },
    shadow: {
        marker: 'drop-shadow(0 2px 5px rgba(0,0,0,0.48))',
        selected: 'drop-shadow(0 2px 6px rgba(0,0,0,0.42))',
    },
} as const;

export type PlanMarkerKind = 'person' | 'object' | 'light' | 'camera';

export type PlanViewMarker = {
    id: string;
    kind: PlanMarkerKind;
    name: string;
    x: number;
    y: number;
    yawDeg: number;
    selected: boolean;
    color: string;
    fov?: number;
};
