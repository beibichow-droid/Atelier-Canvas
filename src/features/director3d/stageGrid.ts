import * as THREE from 'three';

export const STAGE_FADE_NEAR = 30;
export const STAGE_FADE_FAR = 95;
export const createStageGrid = (size: number, groundY: number, unit = 1) => {
    const material = new THREE.ShaderMaterial({
        uniforms: {
            gridUnit: { value: unit },
            gridColor: { value: new THREE.Color('#8a8a8a') },
            gridFade: { value: new THREE.Vector2(STAGE_FADE_NEAR * unit, STAGE_FADE_FAR * unit) },
        },
        vertexShader: `
            varying vec2 vGridPosition;
            varying float vViewDepth;
            void main() {
                vGridPosition = position.xy;
                vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
                vViewDepth = -viewPosition.z;
                gl_Position = projectionMatrix * viewPosition;
            }
        `,
        fragmentShader: `
            uniform float gridUnit;
            uniform vec3 gridColor;
            uniform vec2 gridFade;
            varying vec2 vGridPosition;
            varying float vViewDepth;
            float gridLine(float cellSize, float width) {
                vec2 coord = vGridPosition / cellSize;
                vec2 footprint = max(fwidth(coord), vec2(0.00001));
                vec2 distanceToLine = abs(fract(coord + 0.5) - 0.5) / footprint;
                vec2 line = 1.0 - smoothstep(vec2(width * 0.5 - 0.5), vec2(width * 0.5 + 0.5), distanceToLine);
                // Subpixel cells fade instead of accumulating a bright, shimmering horizon.
                line *= 1.0 - smoothstep(vec2(0.08), vec2(0.35), footprint);
                return max(line.x, line.y);
            }
            void main() {
                float minor = gridLine(gridUnit, 0.65);
                float major = gridLine(gridUnit * 10.0, 1.25);
                float fade = isOrthographic ? 1.0 : 1.0 - smoothstep(gridFade.x, gridFade.y, vViewDepth);
                float alpha = mix(minor * 0.045, 0.48, major) * fade;
                gl_FragColor = vec4(gridColor, alpha);
                #include <colorspace_fragment>
            }
        `,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
    });
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
    grid.name = 'director-stage-grid';
    grid.rotation.x = -Math.PI / 2;
    grid.position.y = groundY + 0.002 * unit;
    grid.renderOrder = 1;
    grid.frustumCulled = false;
    grid.userData.isDirectorGizmo = true;
    grid.userData.disposeOnRemove = true;
    return grid;
};
