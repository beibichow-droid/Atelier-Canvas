import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { GitHubSourceLink } from '../../components/UI/GitHubSourceLink';
import { PROCEDURAL_TERRAIN_REPOSITORY, type ProceduralTerrainRecipe } from './proceduralTerrain';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import type { HistoryItem } from '../../types';
// @ts-expect-error The vendored JavaScript studio has no TypeScript declaration.
import { clampDrawerWidth, normalizeDrawerLayout, SIDE_DRAWER_DESKTOP_WIDTH } from '../../../third_party/procedural-terrains/src/components/ui/toolsRailLayout.js';
// @ts-expect-error The vendored JavaScript studio has no TypeScript declaration.
import { getHostStatus, setHostStatus, subscribeHostStatus } from '../../../third_party/procedural-terrains/src/atelier/hostStatus.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');

describe('原版地形与画布接入', () => {
    it('地形与 Harness 使用同一 GitHub 来源组件，各自指向真实上游', () => {
        for (const repository of [PROCEDURAL_TERRAIN_REPOSITORY, 'deepseek-ai/deepseek-harness']) {
            const html = renderToStaticMarkup(<GitHubSourceLink repository={repository} />);
            expect(html).toContain(`href="https://github.com/${repository}"`); expect(html).toContain('github-source-link'); expect(html).toContain('GitHub');
        }
    });
    it('冷历史和 SQL 完整保留可移植原版工程引用', () => {
        const recipe: ProceduralTerrainRecipe = { version: 1, upstreamVersion: '2.0.1', seed: 1337, worldMode: 'planet', kind: 'model', project: { assetId: 'local-original-project', url: '', name: 'terrain.ptrterrain', bytes: 20480 } };
        const item: HistoryItem = { id: 'original-record', type: '3d', url: '', time: '', progress: 100, modelName: 'Procedural Terrains', status: 'completed', studioTool: 'terrain-editor', proceduralTerrain: recipe };
        const [packed] = packHistoryForClosedPanelMemory([item]);
        expect(toHistoryUpsertItem(packed).payload).toMatchObject({ proceduralTerrain: recipe });
        expect(planHistoryPersistence([item], [{ ...item, proceduralTerrain: { ...recipe, seed: 42 } }]).changed).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_terrain_original_v1')).toBe(true);
    });
    it('属性面板宽度可拖动并限制范围，旧布局补上默认宽度', () => {
        expect(clampDrawerWidth(180)).toBe(260);
        expect(clampDrawerWidth(900)).toBe(560);
        expect(normalizeDrawerLayout({ side: 'left' })).toEqual({ side: 'left', width: SIDE_DRAWER_DESKTOP_WIDTH });
        expect(normalizeDrawerLayout({ side: 'right', width: 420 })).toEqual({ side: 'right', width: 420 });
    });
    it('画布草稿状态写入原版底栏订阅，不另起一行', () => {
        const seen: string[] = [];
        const stop = subscribeHostStatus(value => seen.push(value));
        setHostStatus('草稿已保存');
        expect(getHostStatus()).toBe('草稿已保存');
        expect(seen).toEqual(['草稿已保存']);
        stop();
        setHostStatus('');
        expect(getHostStatus()).toBe('');
    });
    it('内嵌首页按钮和底栏沿用画布颜色，外层顶栏保持单行', () => {
        const chrome = readFileSync(path.join(root, 'src/features/terrainEditor/proceduralTerrain.css'), 'utf8');
        const appearance = readFileSync(path.join(root, 'third_party/procedural-terrains/src/atelier/appearance.css'), 'utf8');
        expect(chrome).toContain('flex-direction: row');
        expect(chrome).toContain('.pt-status { display: none; }');
        expect(appearance).toContain('.atelier-embedded .lp-primary');
        expect(appearance).toContain('var(--atelier-on-accent)');
        expect(appearance).toContain('.atelier-host-status');
        expect(appearance).toContain('.atelier-embedded .lp-bg');
    });
});
