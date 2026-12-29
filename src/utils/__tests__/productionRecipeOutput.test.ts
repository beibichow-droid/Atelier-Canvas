import { describe, expect, it } from 'vitest';
import { createRecipeFromSkill, normalizeProductionRecipeOutput } from '../productionRecipe';
import { compileProductionRecipeExecution } from '../productionRecipeExecution';
import { renderProductionOutputBaseName } from '../productionRecipeOutput';
import { beginProductionRun, normalizeProductionRun } from '../productionRun';
import { compactProductionHistoryRecord, normalizeProductionHistoryRecord } from '../productionHistory';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';

function state(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-output',
        stateVersion: 1,
        updatedAt: 1,
        projectName: '输出测试',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1,
            projectId: 'project-output',
            projectName: '输出测试',
            stage: 'empty',
            updatedAt: 1,
            canonicalReferences: [],
            versionGroups: [],
            assetIndex: [],
            qualityChecks: [],
            risks: [],
            nextActions: [],
        },
    } as SafeCanvasAgentState;
}

describe('production recipe output', () => {
    it('renders stable, filesystem-safe filename variables', () => {
        const name = renderProductionOutputBaseName({
            template: '{{recipeName}}_{{outputLabel}}_{{date}}_{{time}}_{{index}}_{{runId}}',
            recipeName: '电商:主图',
            outputLabel: '正面/海报',
            runId: 'run-7',
            index: 3,
            now: new Date(2026, 8, 3, 9, 8, 7),
        });
        expect(name).toBe('电商_主图_正面_海报_20260903_090807_03_run-7');
    });

    it('normalizes legacy and invalid output settings', () => {
        expect(normalizeProductionRecipeOutput(undefined)).toEqual({
            autoSave: false,
            directory: '',
            fileNameTemplate: '{{recipeName}}_{{date}}_{{index}}',
            collisionPolicy: 'increment',
        });
        expect(normalizeProductionRecipeOutput({
            autoSave: true,
            directory: ' D:\\成品 ',
            fileNameTemplate: ' {{outputLabel}} ',
            collisionPolicy: 'invalid',
        })).toMatchObject({
            autoSave: true,
            directory: 'D:\\成品',
            fileNameTemplate: '{{outputLabel}}',
            collisionPolicy: 'increment',
        });
    });

    it('blocks manual auto-save until an output directory is selected', () => {
        const recipe = createRecipeFromSkill({ skillId: 'image', skillName: '主图', now: 1 });
        recipe.output = { ...recipe.output, autoSave: true };
        const plan = compileProductionRecipeExecution({
            recipe,
            projectId: 'project-output',
            nodes: [],
            now: 2,
        });
        expect(plan.issues.some((issue) => issue.code === 'output_directory_missing' && issue.severity === 'error')).toBe(true);
    });

    it('persists saved paths and requeues an interrupted disk write after restart', () => {
        const base = beginProductionRun({ goal: '保存成品', state: state(), now: 10 });
        const raw = {
            ...base,
            artifacts: [{
                nodeId: 'out-1',
                kind: 'delivery',
                status: 'ready',
                fileName: '主图.png',
                savedPath: 'D:\\成品\\主图.png',
                savedAt: 20,
            }],
            delivery: {
                config: {
                    autoSave: true,
                    directory: 'D:\\成品',
                    fileNameTemplate: '{{outputLabel}}',
                    collisionPolicy: 'increment',
                },
                status: 'saving',
                files: [{
                    nodeId: 'out-1',
                    sourceKey: 'out-1:0',
                    fileName: '主图.png',
                    path: 'D:\\成品\\主图.png',
                    savedAt: 20,
                }],
            },
        };
        const restored = normalizeProductionRun(JSON.parse(JSON.stringify(raw)))!;
        expect(restored.delivery?.status).toBe('pending');
        expect(restored.delivery?.files[0]?.sourceKey).toBe('out-1:0');
        expect(restored.artifacts[0]?.savedPath).toBe('D:\\成品\\主图.png');

        const history = compactProductionHistoryRecord(restored);
        const reloadedHistory = normalizeProductionHistoryRecord(JSON.parse(JSON.stringify(history)))!;
        expect(reloadedHistory.artifacts[0]?.savedPath).toBe('D:\\成品\\主图.png');
        expect(reloadedHistory.delivery?.config.directory).toBe('D:\\成品');
    });
});
