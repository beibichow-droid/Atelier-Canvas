import type { useGeneration } from '../hooks/useGeneration';

export type UseGenerationBridgeParams = Parameters<typeof useGeneration>[0];

export type GenerationBridgeApi = Pick<
    ReturnType<typeof useGeneration>,
    'generate' | 'runExpandImage' | 'runEditImage' | 'generateChartBatch'
>;
