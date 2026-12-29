import type { FalToolCanvasSender } from './StudioFalToolWorkspace';
import type { ScriptCanvasSender } from '../../features/scriptWriter/scriptWriterTransfer';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { useDeferredGeneration } from '../useDeferredGeneration';
import { useCanvasNodeQueryServices } from '../nodeServices/useCanvasNodeQueryServices';
import { mergeGenerationRunningNode } from '../generation/generationNodePatch';
import { StudioToolboxPage, toolboxScreenLabel } from './StudioToolboxPage';
import { getStudioToolboxSurface, syncStudioToolboxScreen } from './studioToolboxSession';
import { useStudioShellValue } from './studioShellStore';
import { useStudioContentTheme } from './studioContentTheme';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { patternTools, type PatternToolId } from '../../features/patternStudio/patternCatalog';
import { sceneRecipe, tagSceneHistory, type SceneRecipe } from '../../features/sceneGeneration/sceneGeneration';
import { DESIGN_TOOLS, type InteriorToolId } from '../../features/interiorDesign/interiorDesign';
import { LISTING_TOOLS, type ListingToolId } from '../../features/commerce/listingSuite';


const ScriptWorkspace = lazy(() => import('../ScriptWriterHost').then(m => ({ default: m.ScriptWriterHost })));
const MotionWorkspace = lazy(() => import('./StudioMotionControlWorkspace'));
const LayerSplitWorkspace = lazy(() => import('./StudioLayerSplitWorkspace'));
const CutoutRepairWorkspace = lazy(() => import('../../features/cutoutRepair/CutoutRepairWorkspace'));
const TileWorkspace = lazy(() => import('./StudioImageTileWorkspace'));
const FalWorkspace = lazy(() => import('./StudioFalToolWorkspace'));
const PatternWorkspace = lazy(() => import('../../features/patternStudio/PatternWorkspace'));
const ImageWashWorkspace = lazy(() => import('../../features/imageWash/ImageWashWorkspace'));
const ImageUpscaleWorkspace = lazy(() => import('../../features/imageUpscale/ImageUpscaleWorkspace'));
const DualAlphaWorkspace = lazy(() => import('../../features/dualAlpha/DualAlphaWorkspace'));
const LocalEditWorkspace = lazy(() => import('../../features/localEdit/LocalEditWorkspace'));
const MediaDownloadWorkspace = lazy(() => import('../../features/mediaDownload/MediaDownloadWorkspace'));
const FileConvertWorkspace = lazy(() => import('../../features/fileConvert/FileConvertWorkspace'));
const SeeThroughWorkspace = lazy(() => import('../../features/seeThrough/SeeThroughWorkspace'));
const EightDirectionsWorkspace = lazy(() => import('../../features/eightDirections/EightDirectionsWorkspace'));
const SceneGenerationWorkspace = lazy(() => import('../../features/sceneGeneration/SceneGenerationWorkspace'));
const CommerceWorkspace = lazy(() => import('../../features/commerce/CommerceWorkspace'));
const ListingSuiteWorkspace = lazy(() => import('../../features/commerce/ListingSuiteWorkspace'));
const InteriorDesignWorkspace = lazy(() => import('../../features/interiorDesign/InteriorDesignWorkspace'));
const PixelCharacterWorkspace = lazy(() => import('../../features/pixelCharacter/PixelCharacterWorkspace'));
const CharacterActionsWorkspace = lazy(() => import('../../features/characterActions/CharacterActionsWorkspace'));
const ImageMatteWorkspace = lazy(() => import('../../features/imageMatte/ImageMatteWorkspace'));
const VideoFramesWorkspace = lazy(() => import('../../features/videoFrames/VideoFramesWorkspace'));
const FreeSequenceWorkspace = lazy(() => import('../../features/freeSequence/FreeSequenceWorkspace'));
const StarterCharacterWorkspace = lazy(() => import('../../features/starterCharacter/StarterCharacterWorkspace'));
const Hd2dCharacterWorkspace = lazy(() => import('../../features/hd2dCharacter/Hd2dCharacterWorkspace'));
const EffectLibraryWorkspace = lazy(() => import('../../features/effectLibrary/EffectLibraryWorkspace'));
const TileAdjustWorkspace = lazy(() => import('../../features/tileAdjust/TileAdjustWorkspace'));
const SpriteSheetAdjustWorkspace = lazy(() => import('../../features/spriteSheetAdjust/SpriteSheetAdjustWorkspace'));
const GifMergeWorkspace = lazy(() => import('../../features/gifMerge/GifMergeWorkspace'));
const Hd2dOptimizeWorkspace = lazy(() => import('../../features/hd2dOptimize/Hd2dOptimizeWorkspace'));
const MapStitchWorkspace = lazy(() => import('../../features/mapStitch/MapStitchWorkspace'));
const LayerComposerWorkspace = lazy(() => import('../../features/layerComposer/LayerComposerWorkspace'));
const SpineLabWorkspace = lazy(() => import('../../features/spineLab/SpineLabWorkspace'));
const GameImageProcessWorkspace = lazy(() => import('../../features/gameImageProcess/GameImageProcessWorkspace'));
const PixelOptimizeWorkspace = lazy(() => import('../../features/pixelOptimize/PixelOptimizeWorkspace'));
const AssetFlowWorkspace = lazy(() => import('../../features/assetFlow/AssetFlowWorkspace'));
const FrameTweenWorkspace = lazy(() => import('../../features/frameTween/FrameTweenWorkspace'));
const CharacterPartsWorkspace = lazy(() => import('../../features/characterParts/CharacterPartsWorkspace'));
const PsdWorkbench = lazy(() => import('../../features/psdWorkbench/PsdWorkbenchWorkspace'));
const SketchUiWorkspace = lazy(() => import('../../features/sketchUi/SketchUiWorkspace'));
const PsdUiWorkspace = lazy(() => import('../../features/psdUi/PsdUiWorkspace'));
const MapBorderExpandWorkspace = lazy(() => import('../../features/mapBorderExpand/MapBorderExpandWorkspace'));
const TerrainEditorWorkspace = lazy(() => import('../../features/terrainEditor/ProceduralTerrainWorkspace'));
const JimengWorkbenchWorkspace = lazy(() => import('../../features/jimengWorkbench/JimengWorkbenchWorkspace'));
const ImageExtractWorkspace = lazy(() => import('../../features/imageExtract/ImageExtractWorkspace'));
const SvgEditorWorkspace = lazy(() => import('../../features/svgEditor/SvgEditorWorkspace'));
const ParallaxPosterWorkspace = lazy(() => import('../../features/parallaxPoster/ParallaxPosterWorkspace'));
const BlueprintEditorWorkspace = lazy(() => import('../../features/blueprintEditor/BlueprintEditorWorkspace'));
const ImageBrushWorkspace = lazy(() => import('../../features/imageBrush/ImageBrushWorkspace'));
const CollageStudioWorkspace = lazy(() => import('../../features/collageStudio/CollageStudioWorkspace'));
const StickerMakerWorkspace = lazy(() => import('../../features/stickerMaker/StickerMakerWorkspace'));
const FormFillWorkspace = lazy(() => import('../../features/formFill/FormFillWorkspace'));
const SmartObjectEditWorkspace = lazy(() => import('../../features/smartObjectEdit/SmartObjectEditWorkspace'));
const SpriteHopWorkspace = lazy(() => import('../../features/spriteHop/SpriteHopWorkspace'));

export type ToolboxScreen = ListingToolId | 'product-clone' | 'jimeng-workbench' | 'image-extract' | 'svg-editor' | 'parallax-poster' | 'blueprint-editor' | 'image-brush' | 'collage-studio' | 'sticker-maker' | 'form-fill' | 'smart-object-edit' | 'sprite-hop' | 'home' | 'edit' | 'motion' | 'layers' | 'see-through' | 'eight-directions' | 'scene-generation' | 'pixel-character' | 'starter-character' | 'hd2d-character' | 'effect-library' | 'tile-adjust' | 'sprite-sheet-adjust' | 'gif-merge' | 'hd2d-optimize' | 'character-actions' | 'image-matte' | 'pixel-optimize' | 'image-process' | 'asset-flow' | 'frame-tween' | 'character-parts' | 'psd-ui' | 'sketch-ui-psd' | 'map-border-expand' | 'psd-workbench' | 'layer-composer' | 'spine-lab' | 'video-frames' | 'free-sequence' | 'map-stitch' | 'terrain-editor' | 'local-edit' | 'cutout-repair' | 'dual-alpha' | 'image-wash' | 'image-upscale' | 'media-download' | 'file-convert' | 'script' | 'product' | 'relight' | 'instruct' | 'tile' | PatternToolId | InteriorToolId;

const TOOLBOX_DOCUMENT_ID = 'studio-toolbox';

/** 工具改图走独立文档上的同一条 runEditImage，不往画布节点里写结果。 */
export default function StudioToolboxWorkspace({ projectId, host, apiConfigs, scriptApiConfigs, globalApiKey, history, setHistory, setHistoryFromStorage, getCanvasNodes, onSendScriptToCanvas, onSendMediaToCanvas }: { projectId: string | null; onSendMediaToCanvas?: FalToolCanvasSender; onSendScriptToCanvas: ScriptCanvasSender; getCanvasNodes: () => CanvasNode[]; host: HTMLElement | null; apiConfigs: ApiConfig[]; scriptApiConfigs: ApiConfig[]; globalApiKey: string; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; setHistoryFromStorage: Dispatch<SetStateAction<HistoryItem[]>> }) {
    useUiLanguage();
    const view = useStudioShellValue('view');
    const { isDark } = useStudioContentTheme();
    const [screen, setScreen] = useState<ToolboxScreen>(() => getStudioToolboxSurface().screen as ToolboxScreen);
    const [convertStarted, setConvertStarted] = useState(false);
    useEffect(() => { if (screen === 'file-convert') setConvertStarted(true); }, [screen]);
    const patternId = patternTools.find(tool => tool.id === screen)?.id || null;
    const [patternStarted, setPatternStarted] = useState(false);
    useEffect(() => { if (patternId) setPatternStarted(true); }, [patternId]);
    const interiorId = DESIGN_TOOLS.find(tool => tool.id === screen)?.id || null;
    const [interiorStarted, setInteriorStarted] = useState(false);
    const [commerceStarted, setCommerceStarted] = useState(false);
    const listingId = LISTING_TOOLS.find(tool => tool.id === screen)?.id;
    const [listingOpened, setListingOpened] = useState<ListingToolId[]>([]);
    useEffect(() => { if (listingId) setListingOpened(previous => previous.includes(listingId) ? previous : [...previous, listingId]); }, [listingId]);
    useEffect(() => { if (screen === 'product-clone') setCommerceStarted(true); }, [screen]);
    useEffect(() => { if (interiorId) setInteriorStarted(true); }, [interiorId]);
    useLayoutEffect(() => {
        syncStudioToolboxScreen(screen, screen === 'home' ? '' : toolboxScreenLabel(screen));
        if (!host) return;
        host.dataset.toolboxScreen = screen;
        return () => { delete host.dataset.toolboxScreen; };
    }, [host, screen]);
    const [tileStarted, setTileStarted] = useState(false);
    useEffect(() => { if (screen === 'tile') setTileStarted(true); }, [screen]);
    const [falStarted, setFalStarted] = useState<string[]>([]);
    useEffect(() => { if (screen === 'product' || screen === 'relight' || screen === 'instruct') setFalStarted(previous => previous.includes(screen) ? previous : [...previous, screen]); }, [screen]);
    const [scriptStarted, setScriptStarted] = useState(false);
    useEffect(() => { if (screen === 'script') setScriptStarted(true); }, [screen]);
    const [motionStarted, setMotionStarted] = useState(false);
    const [layersStarted, setLayersStarted] = useState(false);
    const [imageExtractStarted, setImageExtractStarted] = useState(false);
    useEffect(() => { if (screen === 'image-extract') setImageExtractStarted(true); }, [screen]);
    const [svgEditorStarted, setSvgEditorStarted] = useState(false);
    useEffect(() => { if (screen === 'svg-editor') setSvgEditorStarted(true); }, [screen]);
    const [parallaxStarted, setParallaxStarted] = useState(false);
    useEffect(() => { if (screen === 'parallax-poster') setParallaxStarted(true); }, [screen]);
    const [blueprintStarted, setBlueprintStarted] = useState(false);
    useEffect(() => { if (screen === 'blueprint-editor') setBlueprintStarted(true); }, [screen]);
    const [imageBrushStarted, setImageBrushStarted] = useState(false);
    useEffect(() => { if (screen === 'image-brush') setImageBrushStarted(true); }, [screen]);
    const [collageStarted, setCollageStarted] = useState(false);
    useEffect(() => { if (screen === 'collage-studio') setCollageStarted(true); }, [screen]);
    const [stickerMakerStarted, setStickerMakerStarted] = useState(false);
    useEffect(() => { if (screen === 'sticker-maker') setStickerMakerStarted(true); }, [screen]);
    const [formFillStarted, setFormFillStarted] = useState(false);
    useEffect(() => { if (screen === 'form-fill') setFormFillStarted(true); }, [screen]);
    const [smartObjectStarted, setSmartObjectStarted] = useState(false);
    useEffect(() => { if (screen === 'smart-object-edit') setSmartObjectStarted(true); }, [screen]);
    const [seeThroughStarted, setSeeThroughStarted] = useState(false);
    const [directionsStarted, setDirectionsStarted] = useState(false);
    const [sceneStarted, setSceneStarted] = useState(false);
    const [pixelStarted, setPixelStarted] = useState(false);
    useEffect(() => { if (screen === 'pixel-character') setPixelStarted(true); }, [screen]);
    const [actionsStarted, setActionsStarted] = useState(false);
    useEffect(() => { if (screen === 'character-actions') setActionsStarted(true); }, [screen]);
    const [matteStarted, setMatteStarted] = useState(false);
    useEffect(() => { if (screen === 'image-matte') setMatteStarted(true); }, [screen]);
    const [framesStarted, setFramesStarted] = useState(false);
    useEffect(() => { if (screen === 'video-frames') setFramesStarted(true); }, [screen]);
    const [sequenceStarted, setSequenceStarted] = useState(false);
    useEffect(() => { if (screen === 'free-sequence') setSequenceStarted(true); }, [screen]);
    const [spriteHopStarted, setSpriteHopStarted] = useState(false);
    useEffect(() => { if (screen === 'sprite-hop') setSpriteHopStarted(true); }, [screen]);
    const [starterStarted, setStarterStarted] = useState(false);
    useEffect(() => { if (screen === 'starter-character') setStarterStarted(true); }, [screen]);
    const [hd2dCharacterStarted, setHd2dCharacterStarted] = useState(false);
    useEffect(() => { if (screen === 'hd2d-character') setHd2dCharacterStarted(true); }, [screen]);
    const [effectLibraryStarted, setEffectLibraryStarted] = useState(false);
    useEffect(() => { if (screen === 'effect-library') setEffectLibraryStarted(true); }, [screen]);
    const [tileAdjustStarted, setTileAdjustStarted] = useState(false);
    useEffect(() => { if (screen === 'tile-adjust') setTileAdjustStarted(true); }, [screen]);
    const [spriteAdjustStarted, setSpriteAdjustStarted] = useState(false);
    useEffect(() => { if (screen === 'sprite-sheet-adjust') setSpriteAdjustStarted(true); }, [screen]);
    const [gifMergeStarted, setGifMergeStarted] = useState(false);
    useEffect(() => { if (screen === 'gif-merge') setGifMergeStarted(true); }, [screen]);
    const [hd2dStarted, setHd2dStarted] = useState(false);
    useEffect(() => { if (screen === 'hd2d-optimize') setHd2dStarted(true); }, [screen]);
    const [terrainStarted, setTerrainStarted] = useState(false);
    useEffect(() => { if (screen === 'terrain-editor') setTerrainStarted(true); }, [screen]);
    const [mapStarted, setMapStarted] = useState(false);
    useEffect(() => { if (screen === 'map-stitch') setMapStarted(true); }, [screen]);
    const [composerStarted, setComposerStarted] = useState(false);
    useEffect(() => { if (screen === 'layer-composer') setComposerStarted(true); }, [screen]);
    const [imageProcessStarted, setImageProcessStarted] = useState(false);
    useEffect(() => { if (screen === 'image-process') setImageProcessStarted(true); }, [screen]);
    const [pixelOptimizeStarted, setPixelOptimizeStarted] = useState(false);
    useEffect(() => { if (screen === 'pixel-optimize') setPixelOptimizeStarted(true); }, [screen]);
    const [assetFlowStarted, setAssetFlowStarted] = useState(false);
    useEffect(() => { if (screen === 'asset-flow') setAssetFlowStarted(true); }, [screen]);
    const [tweenStarted, setTweenStarted] = useState(false);
    const [partsStarted, setPartsStarted] = useState(false);
    useEffect(() => { if (screen === 'character-parts') setPartsStarted(true); }, [screen]);
    const [sketchStarted, setSketchStarted] = useState(false);
    useEffect(() => { if (screen === 'sketch-ui-psd') setSketchStarted(true); }, [screen]);
    const [psdTransfer, setPsdTransfer] = useState<{ path: string } | null>(null);
    const [psdStarted, setPsdStarted] = useState(false);
    useEffect(() => { if (screen === 'psd-ui') setPsdStarted(true); }, [screen]);
    const [mapBorderStarted, setMapBorderStarted] = useState(false);
    useEffect(() => { if (screen === 'map-border-expand') setMapBorderStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'frame-tween') setTweenStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'scene-generation') setSceneStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'eight-directions') setDirectionsStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'see-through') setSeeThroughStarted(true); }, [screen]);
    const [repairStarted, setRepairStarted] = useState(false);
    const [localEditStarted, setLocalEditStarted] = useState(false);
    useEffect(() => { if (screen === 'local-edit') setLocalEditStarted(true); }, [screen]);
    const [washStarted, setWashStarted] = useState(false);
    const [upscaleStarted, setUpscaleStarted] = useState(false);
    useEffect(() => { if (screen === 'image-upscale') setUpscaleStarted(true); }, [screen]);
    const [alphaStarted, setAlphaStarted] = useState(false);
    useEffect(() => { if (screen === 'dual-alpha') setAlphaStarted(true); }, [screen]);
    const [jimengStarted, setJimengStarted] = useState(false);
    useEffect(() => { if (screen === 'jimeng-workbench') setJimengStarted(true); }, [screen]);
    const [downloadStarted, setDownloadStarted] = useState(false);
    useEffect(() => { if (screen === 'media-download') setDownloadStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'image-wash') setWashStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'cutout-repair') setRepairStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'motion') setMotionStarted(true); }, [screen]);
    useEffect(() => { if (screen === 'layers') setLayersStarted(true); }, [screen]);
    const [nodes, setNodes] = useState<CanvasNode[]>([]);
    const sceneRecipes = useRef(new Map<string, SceneRecipe>());
    sceneRecipes.current = new Map(nodes.flatMap(node => { const recipe = sceneRecipe(node); return recipe ? [[node.id, recipe]] : []; }));
    const setGenerationHistory = useCallback<Dispatch<SetStateAction<HistoryItem[]>>>(action => {
        const recipes = sceneRecipes.current;
        setHistory(previous => tagSceneHistory(typeof action === 'function' ? action(previous) : action, recipes));
    }, [setHistory]);
    const [connections] = useState<Connection[]>([]);
    const [documentSession] = useState(() => {
        const session = createGenerationDocumentSession();
        session.commit(TOOLBOX_DOCUMENT_ID, false);
        return session;
    });
    useEffect(() => {
        documentSession.activate();
        return () => documentSession.dispose();
    }, [documentSession]);
    const nodesMap = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
    const queries = useCanvasNodeQueryServices({ connections, nodesMap, dataVersion: 0 });
    const updateNode = useCallback((id: string, patch: Partial<CanvasNode>) => {
        setNodes((previous) => previous.map((node) => node.id === id ? mergeGenerationRunningNode(node, patch, false) : node));
    }, []);
    const { generate, runEditImage, generationRunner } = useDeferredGeneration({
        apiConfigs, globalApiKey, nodes, nodesMap, connections, setNodes, setHistory: setGenerationHistory, updateNode,
        getConnectedInputImages: queries.connections.getConnectedInputImages,
        getConnectedInputItems: queries.connections.getConnectedInputItems,
        getConnectedImageForInput: queries.connections.getConnectedImageForInput,
        generateId: () => crypto.randomUUID(), canvasBackground: false,
    }, documentSession);
    return <>{generationRunner}{host ? createPortal(<StudioToolboxPage screen={screen} setScreen={setScreen} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} />, host) : null}
        {convertStarted && <Suspense fallback={host && screen === 'file-convert' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开文件转换…')}</div>, host) : null}><FileConvertWorkspace host={view === 'toolbox' && screen === 'file-convert' ? host : null} onBack={() => setScreen('home')} setHistory={setHistory} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {commerceStarted && <Suspense fallback={host && screen === 'product-clone' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开电商创作…')}</div>, host) : null}><CommerceWorkspace host={view === 'toolbox' && screen === 'product-clone' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {listingOpened.map(tool => <Suspense key={tool} fallback={host && view === 'toolbox' && screen === tool ? createPortal(<div className="tb-home" role="status">{tUi('正在打开套图工具…')}</div>, host) : null}><ListingSuiteWorkspace tool={tool} host={view === 'toolbox' && screen === tool ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>)}
        {interiorStarted && <Suspense fallback={host && interiorId ? createPortal(<div className="tb-home" role="status">{tUi('正在打开设计工具…')}</div>, host) : null}><InteriorDesignWorkspace toolId={interiorId} host={view === 'toolbox' && interiorId ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onSelect={setScreen} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {screen === 'spine-lab' && <Suspense fallback={host ? createPortal(<div className="tb-home" role="status">{tUi('正在打开 Spine 动画实验室…')}</div>, host) : null}><SpineLabWorkspace host={view === 'toolbox' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {gifMergeStarted && <Suspense fallback={host && screen === 'gif-merge' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开 GIF 排序合并…')}</div>, host) : null}><GifMergeWorkspace host={view === 'toolbox' && screen === 'gif-merge' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {hd2dStarted && <Suspense fallback={host && screen === 'hd2d-optimize' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开 HD2D 模型优化…')}</div>, host) : null}><Hd2dOptimizeWorkspace host={view === 'toolbox' && screen === 'hd2d-optimize' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {spriteAdjustStarted && <Suspense fallback={host && screen === 'sprite-sheet-adjust' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开序列图调整…')}</div>, host) : null}><SpriteSheetAdjustWorkspace host={view === 'toolbox' && screen === 'sprite-sheet-adjust' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {tileAdjustStarted && <Suspense fallback={host && screen === 'tile-adjust' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开瓦片调整…')}</div>, host) : null}><TileAdjustWorkspace host={view === 'toolbox' && screen === 'tile-adjust' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {starterStarted && <Suspense fallback={host && screen === 'starter-character' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开基础像素角色…')}</div>, host) : null}><StarterCharacterWorkspace host={view === 'toolbox' && screen === 'starter-character' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {hd2dCharacterStarted && <Suspense fallback={host && screen === 'hd2d-character' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开标准 HD2D 角色…')}</div>, host) : null}><Hd2dCharacterWorkspace host={view === 'toolbox' && screen === 'hd2d-character' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {effectLibraryStarted && <Suspense fallback={host && screen === 'effect-library' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开特效序列…')}</div>, host) : null}><EffectLibraryWorkspace host={view === 'toolbox' && screen === 'effect-library' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {sequenceStarted && <Suspense fallback={host && screen === 'free-sequence' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开自由序列…')}</div>, host) : null}><FreeSequenceWorkspace host={view === 'toolbox' && screen === 'free-sequence' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {spriteHopStarted && <Suspense fallback={host && screen === 'sprite-hop' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开涂鸦精灵…')}</div>, host) : null}><SpriteHopWorkspace host={view === 'toolbox' && screen === 'sprite-hop' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {framesStarted && <Suspense fallback={host && screen === 'video-frames' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开视频转序列帧…')}</div>, host) : null}><VideoFramesWorkspace host={view === 'toolbox' && screen === 'video-frames' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {terrainStarted && <Suspense fallback={host && screen === 'terrain-editor' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开地形编辑…')}</div>, host) : null}><TerrainEditorWorkspace host={view === 'toolbox' && screen === 'terrain-editor' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {mapStarted && <Suspense fallback={host && screen === 'map-stitch' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开地图拼接…')}</div>, host) : null}><MapStitchWorkspace host={view === 'toolbox' && screen === 'map-stitch' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {composerStarted && <Suspense fallback={host && screen === 'layer-composer' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开图层合成…')}</div>, host) : null}><LayerComposerWorkspace host={view === 'toolbox' && screen === 'layer-composer' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {imageProcessStarted && <Suspense fallback={host && screen === 'image-process' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开图片处理…')}</div>, host) : null}><GameImageProcessWorkspace host={view === 'toolbox' && screen === 'image-process' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {pixelOptimizeStarted && <Suspense fallback={host && screen === 'pixel-optimize' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开像素优化…')}</div>, host) : null}><PixelOptimizeWorkspace host={view === 'toolbox' && screen === 'pixel-optimize' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {assetFlowStarted && <Suspense fallback={host && screen === 'asset-flow' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开斜视与散切…')}</div>, host) : null}><AssetFlowWorkspace host={view === 'toolbox' && screen === 'asset-flow' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {tweenStarted && <Suspense fallback={host && screen === 'frame-tween' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开光流补帧…')}</div>, host) : null}><FrameTweenWorkspace host={view === 'toolbox' && screen === 'frame-tween' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {partsStarted && <Suspense fallback={host && screen === 'character-parts' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开角色拆件…')}</div>, host) : null}><CharacterPartsWorkspace host={view === 'toolbox' && screen === 'character-parts' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} /></Suspense>}
        {screen === 'psd-workbench' && <Suspense fallback={host && view === 'toolbox' && createPortal(<div className="tb-home" role="status">{tUi('正在打开 PSD 图层工坊…')}</div>, host)}><PsdWorkbench key={projectId ?? ''} host={view === 'toolbox' ? host : null} projectId={projectId} run={runEditImage} setHistory={setHistory} onBack={() => setScreen('home')} /></Suspense>}
        {sketchStarted && <Suspense fallback={host && screen === 'sketch-ui-psd' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开 UI 草图精绘…')}</div>, host) : null}><SketchUiWorkspace isDark={isDark} onHistoryCleared={ids => { const removed = new Set(ids); if (removed.size) setHistoryFromStorage(rows => rows.filter(row => !removed.has(row.id))); }} host={view === 'toolbox' && screen === 'sketch-ui-psd' ? host : null} projectId={projectId} onBack={() => setScreen('home')} onOpenPsd={path => { setPsdTransfer({ path }); setScreen('psd-ui'); }} /></Suspense>}
        {psdStarted && <Suspense fallback={host && screen === 'psd-ui' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开 PSD 转 Unity UI…')}</div>, host) : null}><PsdUiWorkspace incoming={psdTransfer} host={view === 'toolbox' && screen === 'psd-ui' ? host : null} onBack={() => setScreen('home')} /></Suspense>}
        {mapBorderStarted && <Suspense fallback={host && screen === 'map-border-expand' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开地图延展重绘…')}</div>, host) : null}><MapBorderExpandWorkspace host={view === 'toolbox' && screen === 'map-border-expand' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {matteStarted && <Suspense fallback={host && screen === 'image-matte' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开抠图去背…')}</div>, host) : null}><ImageMatteWorkspace host={view === 'toolbox' && screen === 'image-matte' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {sceneStarted && <Suspense fallback={host && screen === 'scene-generation' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开场景生成…')}</div>, host) : null}><SceneGenerationWorkspace host={view === 'toolbox' && screen === 'scene-generation' ? host : null} apiConfigs={apiConfigs} nodes={nodes} setNodes={setNodes} generate={generate} history={history} setHistory={setHistory} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {directionsStarted && <Suspense fallback={host && screen === 'eight-directions' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开角色八方向…')}</div>, host) : null}><EightDirectionsWorkspace host={view === 'toolbox' && screen === 'eight-directions' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {pixelStarted && <Suspense fallback={host && screen === 'pixel-character' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开预设像素角色…')}</div>, host) : null}><PixelCharacterWorkspace host={view === 'toolbox' && screen === 'pixel-character' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {actionsStarted && <Suspense fallback={host && screen === 'character-actions' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开角色全动作…')}</div>, host) : null}><CharacterActionsWorkspace host={view === 'toolbox' && screen === 'character-actions' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {seeThroughStarted && <Suspense fallback={host && screen === 'see-through' ? createPortal(<div className="tb-home" role="status">正在打开角色分层…</div>, host) : null}><SeeThroughWorkspace host={view === 'toolbox' && screen === 'see-through' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {localEditStarted && <Suspense fallback={host && screen === 'local-edit' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开局部修改…')}</div>, host) : null}><LocalEditWorkspace host={view === 'toolbox' && screen === 'local-edit' ? host : null} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onSendToCanvas={onSendMediaToCanvas} onBack={() => setScreen('home')} /></Suspense>}
        {upscaleStarted && <Suspense fallback={host && screen === 'image-upscale' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开图像放大…')}</div>, host) : null}><ImageUpscaleWorkspace host={view === 'toolbox' && screen === 'image-upscale' ? host : null} history={history} setHistory={setHistory} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {alphaStarted && <Suspense fallback={host && screen === 'dual-alpha' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开黑白图抠图…')}</div>, host) : null}><DualAlphaWorkspace host={view === 'toolbox' && screen === 'dual-alpha' ? host : null} history={history} setHistory={setHistory} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {jimengStarted && <Suspense fallback={null}><JimengWorkbenchWorkspace host={view === 'toolbox' && screen === 'jimeng-workbench' ? host : null} setHistory={setHistory} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {downloadStarted && <Suspense fallback={host && screen === 'media-download' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开媒体下载…')}</div>, host) : null}><MediaDownloadWorkspace host={view === 'toolbox' && screen === 'media-download' ? host : null} setHistory={setHistory} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {washStarted && <Suspense fallback={host && screen === 'image-wash' ? createPortal(<div className="tb-home" role="status">{tUi('正在打开质感增强…')}</div>, host) : null}><ImageWashWorkspace host={view === 'toolbox' && screen === 'image-wash' ? host : null} apiConfigs={apiConfigs} history={history} setHistory={setHistory} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {repairStarted && <Suspense fallback={host && screen === 'cutout-repair' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开智能抠补…")}</div>, host) : null}><CutoutRepairWorkspace host={view === 'toolbox' && screen === 'cutout-repair' ? host : null} runEditImage={runEditImage} history={history} setHistory={setHistory} onSendToCanvas={onSendMediaToCanvas} onBack={() => setScreen('home')} /></Suspense>}
        {patternStarted && <Suspense fallback={host && view === 'toolbox' && patternId ? createPortal(<div className="tb-home" role="status">{tUi("正在打开图案工具…")}</div>, host) : null}><PatternWorkspace host={view === 'toolbox' && patternId ? host : null} toolId={patternId} onSelect={setScreen} onBack={() => setScreen('home')} setHistory={setHistory} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {tileStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'tile' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开图片平铺…")}</div>, host) : null}><TileWorkspace host={view === 'toolbox' && screen === 'tile' ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onSendToCanvas={onSendMediaToCanvas} onBack={() => setScreen('home')} /></Suspense>}
        {motionStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'motion' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开动作迁移…")}</div>, host) : null}><MotionWorkspace getCanvasNodes={getCanvasNodes} host={view === 'toolbox' && screen === 'motion' ? host : null} apiConfigs={apiConfigs} globalApiKey={globalApiKey} history={history} setHistory={setHistory} onBack={() => setScreen('home')} /></Suspense>}
        {layersStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'layers' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开图层拆分…")}</div>, host) : null}><LayerSplitWorkspace host={view === 'toolbox' && screen === 'layers' ? host : null} apiConfigs={apiConfigs} globalApiKey={globalApiKey} history={history} setHistory={setHistory} onBack={() => setScreen('home')} /></Suspense>}
        {imageExtractStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'image-extract' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开 3D 图层拆解…")}</div>, host) : null}><ImageExtractWorkspace host={view === 'toolbox' && screen === 'image-extract' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {svgEditorStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'svg-editor' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开 SVG 图层编辑器…")}</div>, host) : null}><SvgEditorWorkspace host={view === 'toolbox' && screen === 'svg-editor' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {parallaxStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'parallax-poster' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开 2.5D 视差海报…")}</div>, host) : null}><ParallaxPosterWorkspace host={view === 'toolbox' && screen === 'parallax-poster' ? host : null} apiConfigs={apiConfigs} nodes={nodes} setNodes={setNodes} generate={generate} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {blueprintStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'blueprint-editor' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开平面蓝图重绘…")}</div>, host) : null}><BlueprintEditorWorkspace host={view === 'toolbox' && screen === 'blueprint-editor' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {imageBrushStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'image-brush' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开贴图笔刷…")}</div>, host) : null}><ImageBrushWorkspace host={view === 'toolbox' && screen === 'image-brush' ? host : null} apiConfigs={apiConfigs} nodes={nodes} setNodes={setNodes} generate={generate} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {collageStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'collage-studio' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开纸艺拼贴…")}</div>, host) : null}><CollageStudioWorkspace host={view === 'toolbox' && screen === 'collage-studio' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {stickerMakerStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'sticker-maker' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开贴纸工坊…")}</div>, host) : null}><StickerMakerWorkspace host={view === 'toolbox' && screen === 'sticker-maker' ? host : null} apiConfigs={apiConfigs} nodes={nodes} setNodes={setNodes} generate={generate} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {formFillStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'form-fill' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开形态填充…")}</div>, host) : null}><FormFillWorkspace host={view === 'toolbox' && screen === 'form-fill' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {smartObjectStarted && <Suspense fallback={host && view === 'toolbox' && screen === 'smart-object-edit' ? createPortal(<div className="tb-home" role="status">{tUi("正在打开智能对象编辑…")}</div>, host) : null}><SmartObjectEditWorkspace host={view === 'toolbox' && screen === 'smart-object-edit' ? host : null} apiConfigs={apiConfigs} runEditImage={runEditImage} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onBack={() => setScreen('home')} onSendToCanvas={onSendMediaToCanvas} /></Suspense>}
        {scriptStarted && host && createPortal(<div className="sw-toolbox-host" hidden={view !== 'toolbox' || screen !== 'script'}><Suspense fallback={<div className="tb-home" role="status">{tUi("正在打开剧本创作…")}</div>}><ScriptWorkspace active={view === 'toolbox' && screen === 'script'} isDark={isDark} onClose={() => setScreen('home')} apiConfigs={scriptApiConfigs} globalApiKey={globalApiKey} onSendToCanvas={onSendScriptToCanvas} getCanvasNodes={getCanvasNodes} /></Suspense></div>, host)}
        {(['product', 'relight', 'instruct'] as const).filter(kind => falStarted.includes(kind)).map(kind => <Suspense key={kind} fallback={host && view === 'toolbox' && screen === kind ? createPortal(<div className="tb-home" role="status">{tUi("正在打开工作台…")}</div>, host) : null}><FalWorkspace kind={kind} host={view === 'toolbox' && screen === kind ? host : null} history={history} setHistory={setHistory} getCanvasNodes={getCanvasNodes} onSendToCanvas={onSendMediaToCanvas} onBack={() => setScreen('home')} /></Suspense>)}
    </>;
}
