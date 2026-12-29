import { prepareEditImageRegionForApi } from '../../../utils/editImageRegionPrepare';
import { resolveEditImageResultForDownstream } from '../../../utils/resolveEditImageResult';
import { loadEraserResultWithDimensions } from '../../../utils/smartEraseApi';
import type { EditImageExecutionIO } from './editImageExecution';

// Reuse existing media/OSS/region implementations; no parallel cache or provider routing.
export const defaultEditImageExecutionIO: Omit<EditImageExecutionIO, 'run' | 'resolveMedia'> = {
    prepareRegion: prepareEditImageRegionForApi,
    dimensions: loadEraserResultWithDimensions,
    resolveResult: resolveEditImageResultForDownstream,
    now: () => Date.now(),
};
