import { updateProductionRunDelivery, type ProductionRun, type ProductionRunDeliveryFile } from '../../utils/productionRun';

const artifactFor = (file: ProductionRunDeliveryFile) => ({
    nodeId: file.nodeId, kind: 'delivery' as const, status: 'ready' as const,
    fileName: file.fileName, savedPath: file.path, savedAt: file.savedAt,
});
export function recordDeliveredFile(run: ProductionRun, file: ProductionRunDeliveryFile): ProductionRun {
    if (!run.delivery) return run;
    return updateProductionRunDelivery({
        ...run,
        artifacts: [...run.artifacts.filter((a) => !(a.kind === 'delivery' && a.savedPath === file.path)), artifactFor(file)],
    }, {
        ...run.delivery, status: 'saving',
        files: [...run.delivery.files.filter((item) => item.sourceKey !== file.sourceKey), file],
    });
}
export function completeOutputDelivery(run: ProductionRun, files: ProductionRunDeliveryFile[]): ProductionRun {
    if (!run.delivery) return run;
    return updateProductionRunDelivery({
        ...run, artifacts: [...run.artifacts.filter((a) => a.kind !== 'delivery'), ...files.map(artifactFor)],
    }, { ...run.delivery, status: 'completed', files, error: undefined });
}
export function failOutputDelivery(run: ProductionRun, error: string): ProductionRun {
    return run.delivery ? updateProductionRunDelivery(run, { ...run.delivery, status: 'failed', error }) : run;
}
