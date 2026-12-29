import type { useStoryboard } from '../../hooks/useStoryboard';
import type { useVideoAnalysis } from '../../hooks/useVideoAnalysis';
import type { useShotBreakdown } from '../../hooks/useShotBreakdown';
import type { useScriptParse } from '../../hooks/useScriptParse';
import type { CanvasNodeContentServices } from '../../components/nodes/CanvasNodeContentServices';

/** 只暴露分镜节点的公开命令，不泄漏轮询器、任务 Map 或分析内部辅助函数。 */
export function createStoryboardNodeServices(
    analysis: ReturnType<typeof useVideoAnalysis> & ReturnType<typeof useShotBreakdown> & ReturnType<typeof useScriptParse>,
    storyboard: ReturnType<typeof useStoryboard>,
    chart: Pick<CanvasNodeContentServices['storyboard'], 'generateChartBatch' | 'chartArtStyles'>,
): CanvasNodeContentServices['storyboard'] {
    return {
        handleGeneratePrompts: analysis.handleGeneratePrompts,
        handleAutoVideoAnalysis: analysis.handleAutoVideoAnalysis,
        handleShotBreakdown: analysis.handleShotBreakdown,
        handleScriptParse: analysis.handleScriptParse,
        handleScriptParseCompose: analysis.handleScriptParseCompose,
        handleScriptParseCreateGrid: analysis.handleScriptParseCreateGrid,
        importShotsFromAnalysis: storyboard.importShotsFromAnalysis,
        updateShot: storyboard.updateShot,
        generateSingleShot: storyboard.generateSingleShot,
        deleteShot: storyboard.deleteShot,
        addEmptyShot: storyboard.addEmptyShot,
        generateFromScript: storyboard.generateFromScript,
        generateFromScriptForChart: storyboard.generateFromScriptForChart,
        splitImageToShots: storyboard.splitImageToShots,
        generateSequenceFromShot: storyboard.generateSequenceFromShot,
        generateChartBatch: chart.generateChartBatch,
        chartArtStyles: chart.chartArtStyles,
    };
}

