import { cpSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Plugin } from 'vite';

export function copyPublicWithoutTerrainResources(publicDir: string, outDir: string): void {
    cpSync(publicDir, outDir, {
        recursive: true,
        filter: source => !/^tools\/procedural-terrains\/(textures|downloads|cursors)(\/|$)/.test(relative(publicDir, source).replaceAll('\\', '/')),
    });
}

/** Public files are normally copied wholesale, including over 1 GiB of terrain materials. */
export function terrainExternalResources(): Plugin {
    let publicDir = '', outDir = '';
    return {
        name: 'terrain-external-resources',
        apply: 'build',
        config: () => ({ build: { copyPublicDir: false } }),
        configResolved(config) { publicDir = config.publicDir; outDir = resolve(config.root, config.build.outDir); },
        writeBundle() { if (publicDir) copyPublicWithoutTerrainResources(publicDir, outDir); },
    };
}
