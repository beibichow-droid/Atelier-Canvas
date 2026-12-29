import { Download, FileText, FolderTree, LayoutGrid, MessageSquare, MessageSquarePlus, Quote, Trash2, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import SendToCanvasModal from '../../components/modals/SendToCanvasModal';
import { getStudioView } from '../../app/studioShell/studioShellStore';
import { copyLocalSkillPath, deleteLocalSkillPath, readLocalSkillText, revealLocalSkillPath } from '../../utils/localSkillWorkspace';
import { getProjectPrivacy, privateProjectName } from '../../utils/projectPrivacy';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { toastError, toastInfo, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useWorkspaceColumns } from './useWorkspaceColumns';
import { useWorkspaceDiskFiles } from './useWorkspaceDiskFiles';
import { useWorkspaceDocumentSource } from './useWorkspaceDocumentSource';
import { WorkspaceBoard } from './WorkspaceBoard';
import type { BoardFrame } from './workspaceBoardLayout';
import { loadGenerationInfo, planBoardSend, type BoardSendPlan, type GenerationRecordInfo } from './workspaceBoardSend';
import { buildAssetGroups, type AssetGroup } from './workspaceAssetGroups';
import { useWorkspaceBoardOffsets } from './useWorkspaceBoardOffsets';
import { touchWorkspaceProject } from './workspaceProjects';
import { canvasNodeAttachment } from './workspaceChatReference';
import { WorkspaceConfirmDialog } from './WorkspaceConfirmDialog';
import { ROOT_GROUP, diskGroupTitle, joinWorkspacePath, linkCanvasCopies, toDiskFile, workspaceCanvasPath } from './workspaceDiskFiles';
import { historyIdsOnDisk, hydrateWorkspaceResources, workspaceResourceView } from './workspaceResourceSync';
import { removeHarnessImagesInFolder, useHarnessImages } from '../../app/studioShell/studioHarnessImages';
import { isUpscalableNode } from './workspaceCanvasTools';
import { editedRelPath, importCanvasNodeImage } from './workspaceImageOps';
import { WorkspaceFileMenu, WorkspaceMenu, type WorkspaceFileAction, type WorkspaceMenuItem } from './WorkspaceFileMenu';
import { loadWorkspaceMedia } from './useWorkspaceMediaUrl';
import { WorkspaceDocumentPreview } from './WorkspaceDocumentPreview';
import { WorkspaceFileCatalog } from './WorkspaceFileCatalog';
import { WorkspaceGenerationBar } from './WorkspaceGenerationPanel';
import { WorkspaceDoodleEditor } from './WorkspaceDoodleEditor';
import { WorkspaceImageTools } from './WorkspaceImageTools';
import { WorkspaceLightbox } from './WorkspaceLightbox';
import type { WorkspaceFile } from './workspaceFiles';
import { bumpWorkspaceFiles, createWorkspaceThread, getWorkspaceHarness, useWorkspaceHarness } from './workspaceHarnessStore';
import { sendWorkspaceMessage } from './workspaceHarnessRunner';
import { readComposerPending, writeComposerFiles, writeComposerReferences, type ComposerReference } from './workspaceComposerMemory';
import { WorkspaceHarnessChatPanel } from './WorkspaceHarnessChatPanel';
import { readWorkspaceMode, saveWorkspaceMode, WorkspaceModeSwitch, type WorkspaceMode } from './WorkspaceModeSwitch';
import { WorkspaceNavigator } from './WorkspaceNavigator';
import { WorkspaceResourcePreview } from './WorkspaceResourcePreview';
import { WorkspaceTooltip } from './WorkspaceTooltip';
import { WorkspaceProjectSwitcher } from './WorkspaceProjectSwitcher';
import type { ProjectWorkspaceProps } from './workspaceTypes';
import type { WorkspaceVideoImport } from './workspaceVideoPrompt';
import { workspaceVideoChatDocuments } from './workspaceVideoPromptMatching';
import './projectWorkspace.css';

const MAX_REFERENCES = 8;
const KIND_LABEL: Record<WorkspaceFile['kind'], string> = { document: '文档', image: '图片', video: '视频', audio: '音频' };

function projectFileReference(file: WorkspaceFile): ComposerReference {
    return { id: file.id, name: file.name, kind: KIND_LABEL[file.kind], hint: file.relPath ?? file.name };
}

/** Agent 回复里的路径可能是绝对路径或带反斜杠，统一成工作区相对路径。 */
function toRelPath(path: string, rootPath: string | null): string {
    const normalized = path.replace(/\\/g, '/');
    const root = rootPath?.replace(/\\/g, '/').replace(/\/+$/, '');
    if (root && normalized.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return normalized.slice(root.length + 1);
    return normalized.replace(/^\.\//, '');
}

/** 剪贴板只收 PNG；JPEG / WebP 先转一次。 */
async function toPng(blob: Blob): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    bitmap.close();
    return new Promise((resolve, reject) => canvas.toBlob(out => (out ? resolve(out) : reject(new Error('图片转换失败'))), 'image/png'));
}

/**
 * 项目工作台：左（导航栏 + 项目文件）/ 中（预览）/ 右（独立对话）。
 * 画布模式下左中两栏合成一块总览画板。只做编排，各栏状态留在各自组件里。
 */
export default function ProjectWorkspace({ canvas, isDark }: ProjectWorkspaceProps) {
    useUiLanguage();
    const harness = useWorkspaceHarness();
    const rootPath = harness.rootPath;
    const [transfer, setTransfer] = useState<NonNullable<React.ComponentProps<typeof SendToCanvasModal>['workspace']> | null>(null);
    const revision = harness.filesRevision;
    const activeThreadId = harness.index.activeId;
    const chatBusy = !!(activeThreadId && harness.threads[activeThreadId]?.sending);
    const { root, startDrag, reset } = useWorkspaceColumns();
    const disk = useWorkspaceDiskFiles(rootPath, revision);
    const harnessImages = useHarnessImages();
    const resourceIds = useMemo(() => historyIdsOnDisk(disk.files).join('|'), [disk.files]);
    useEffect(() => {
        if (!rootPath || !resourceIds) return;
        void hydrateWorkspaceResources(resourceIds.split('|'), rootPath);
    }, [rootPath, resourceIds]);
    // 工作台只列自己的文件，不再把画布节点混进来；画布节点只用来标记「已在画布上」。
    // 成图和对话读同一条生成记录：文件夹只挂 id，地址不另存一份。
    const resourceView = useMemo(() => workspaceResourceView(harnessImages, rootPath), [harnessImages, rootPath]);
    const files = useMemo(() => {
        const hidden = new Set(resourceView.hiddenPaths);
        const diskFiles = disk.files.filter(file => !file.relPath || !hidden.has(file.relPath));
        return linkCanvasCopies([...diskFiles, ...resourceView.files], [], canvas.nodes, rootPath);
    }, [disk.files, resourceView, canvas.nodes, rootPath]);
    const fileById = useMemo(() => new Map(files.map(file => [file.id, file])), [files]);
    const nodeById = useMemo(() => new Map(canvas.nodes.map(node => [node.id, node])), [canvas.nodes]);
    // 生成记录用于创作台归类，并随图片保留提示词和模型。
    const [generationInfo, setGenerationInfo] = useState<{ rootPath: string; records: Map<string, GenerationRecordInfo> }>();
    const records = generationInfo?.rootPath === rootPath ? generationInfo.records : undefined;
    useEffect(() => {
        if (!rootPath) { setGenerationInfo(undefined); return; }
        let cancelled = false;
        void loadGenerationInfo(rootPath, [...disk.files, ...resourceView.files]).then(records => { if (!cancelled) setGenerationInfo({ rootPath, records }); }).catch(() => {});
        return () => { cancelled = true; };
    }, [rootPath, disk.files, resourceView.files]);
    const assetGroups = useMemo(() => buildAssetGroups(files, file => records?.get(file.id)), [files, records]);
    const board = useWorkspaceBoardOffsets(harness.projectKey);
    const [frameMenu, setFrameMenu] = useState<{ frame: BoardFrame | null; frames: readonly BoardFrame[]; x: number; y: number } | null>(null);
    const closeFrameMenu = useCallback(() => setFrameMenu(null), []);
    const [deletingGroup, setDeletingGroup] = useState<BoardFrame | null>(null);
    const [folderMenu, setFolderMenu] = useState<{ group: AssetGroup; x: number; y: number } | null>(null);
    const [deletingFolder, setDeletingFolder] = useState<AssetGroup | null>(null);
    // 文件或对话有变化时刷新项目的「最后编辑于」。
    useEffect(() => { if (harness.projectKey && (revision || harness.index.updatedAt)) touchWorkspaceProject(harness.projectKey); }, [harness.projectKey, revision, harness.index.updatedAt]);

    const [mode, setModeState] = useState<WorkspaceMode>(readWorkspaceMode);
    const setMode = (next: WorkspaceMode) => { setModeState(next); saveWorkspaceMode(next); };
    const [navigatorOpen, setNavigatorOpen] = useState(false);
    const [navigatorPinned, setNavigatorPinned] = useState(false);
    const [chatCollapsed, setChatCollapsed] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [pendingSelect, setPendingSelect] = useState<string | null | undefined>(undefined);
    const [pendingPath, setPendingPath] = useState<string | null>(null);
    const pendingKey = activeThreadId || rootPath || 'desk';
    const [references, setReferences] = useState<ComposerReference[]>(() => readComposerPending(pendingKey).references);
    const chatReferences = useMemo(() => references.map(reference => {
        const file = fileById.get(reference.id);
        return file?.kind === 'image' || file?.kind === 'audio' ? { ...reference, media: file } : reference;
    }), [references, fileById]);
    const [attachments, setAttachments] = useState<ChatPanelAttachmentFile[]>(() => readComposerPending(pendingKey).files);
    const referencesRef = useRef(references);
    const attachmentsRef = useRef(attachments);
    referencesRef.current = references;
    attachmentsRef.current = attachments;
    useEffect(() => {
        const saved = readComposerPending(pendingKey);
        setReferences(saved.references);
        setAttachments(saved.files);
        return () => {
            writeComposerReferences(pendingKey, referencesRef.current);
            writeComposerFiles(pendingKey, attachmentsRef.current);
        };
    }, [pendingKey]);
    const documentGuard = useRef({ dirty: false, discard: () => {} });
    const shell = useRef<HTMLDivElement>(null);
    const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
    const closeMenu = useCallback(() => setMenu(null), []);
    const [deleting, setDeleting] = useState<WorkspaceFile | null>(null);
    const [seed, setSeed] = useState<{ id: number; text: string } | null>(null);
    const [lightbox, setLightbox] = useState<{ id: string; anchor: HTMLElement | null } | null>(null);
    const openLightbox = useCallback((id: string, anchor: HTMLElement | null) => setLightbox({ id, anchor }), []);
    const closeLightbox = useCallback(() => setLightbox(null), []);
    const lightboxFile = lightbox ? fileById.get(lightbox.id) : undefined;
    /** 预览里的改图、重新生成、图片工具都交给当前工作台对话，结果照常存进 outputs。 */
    const askChat = useCallback((instruction: string) => {
        if (!activeThreadId) return;
        setChatCollapsed(false);
        void sendWorkspaceMessage(activeThreadId, instruction, []);
    }, [activeThreadId]);
    const openCreated = useCallback((relPath: string) => { setPendingPath(relPath); }, []);
    // 涂鸦只编辑工作区文件；画布节点先复制进工作区再打开。
    const [doodleFile, setDoodleFile] = useState<WorkspaceFile | null>(null);
    const closeDoodle = useCallback(() => setDoodleFile(null), []);

    const selected = selectedId ? fileById.get(selectedId) : undefined;
    const selectedNode = selected?.source === 'canvas' ? nodeById.get(selected.id) : undefined;
    // 文件被删掉（节点删除、Agent 删文件）时预览随之关闭，而不是停在旧内容上。
    useEffect(() => { if (selectedId && !selected && !disk.loading) setSelectedId(null); }, [selectedId, selected, disk.loading]);

    const doc = useWorkspaceDocumentSource(selected, selectedNode, rootPath, canvas.updateNode, revision, bumpWorkspaceFiles);

    /** 有未保存草稿时，切换文件和关闭走同一道确认。 */
    const requestSelect = useCallback((next: string | null) => {
        if (next === selectedId) return;
        if (documentGuard.current.dirty) setPendingSelect(next);
        else setSelectedId(next);
    }, [selectedId]);

    // 对话里点到的文件：列表里有就直接打开，没有就刷新一次目录再找（Agent 刚写的文件可能还没列出）。
    const openPath = useCallback((path: string) => {
        const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
        if (/^[a-zA-Z]:\//.test(normalized) || normalized.startsWith('/')) {
            void revealLocalSkillPath(normalized).catch(() => toastError(tUi('找不到这个文件')));
            return;
        }
        const rel = toRelPath(normalized, rootPath);
        if (fileById.has(`disk:${rel}`)) { requestSelect(`disk:${rel}`); return; }
        setPendingPath(rel);
        disk.refresh();
    }, [rootPath, fileById, requestSelect, disk]);
    useEffect(() => {
        if (!pendingPath || disk.loading) return;
        const id = `disk:${pendingPath}`;
        if (fileById.has(id)) requestSelect(id);
        else if (rootPath) void revealLocalSkillPath(joinWorkspacePath(rootPath, pendingPath)).catch(() => toastError(tUi('找不到这个文件')));
        setPendingPath(null);
    }, [pendingPath, disk.loading, fileById, requestSelect, rootPath]);

    const quote = async (file: WorkspaceFile) => {
        const count = references.length + attachments.filter(item => item._canvasNodeId).length;
        if (file.source === 'disk') {
            if (references.some(ref => ref.id === file.id)) { toastInfo(tUi('已在对话引用中')); return; }
            if (count >= MAX_REFERENCES) { toastError(tUi('最多引用 {0} 个文件', MAX_REFERENCES)); return; }
            setReferences(current => current.some(ref => ref.id === file.id) ? current : [...current, projectFileReference(file)]);
            setChatCollapsed(false);
            return;
        }
        const node = nodeById.get(file.id);
        if (!node) return;
        if (attachments.some(item => item._canvasNodeId === node.id)) { toastInfo(tUi('已在对话引用中')); return; }
        if (count >= MAX_REFERENCES) { toastError(tUi('最多引用 {0} 个文件', MAX_REFERENCES)); return; }
        const attachment = await canvasNodeAttachment(node, file.name).catch(() => null);
        if (!attachment) { toastError(tUi('该文件暂时无法引用')); return; }
        setAttachments(current => (current.some(item => item._canvasNodeId === node.id) ? current : [...current, attachment]));
        if (chatCollapsed) setChatCollapsed(false);
    };

    /** 一次引用多个工作区文件（资产组「添加到对话」）。 */
    const quoteMany = (list: readonly WorkspaceFile[]) => {
        const room = MAX_REFERENCES - references.length - attachments.filter(item => item._canvasNodeId).length;
        const fresh = list.filter(file => file.source === 'disk' && !references.some(ref => ref.id === file.id));
        if (!fresh.length) { toastInfo(tUi('已在对话引用中')); return; }
        if (fresh.length > room) toastInfo(tUi('最多引用 {0} 个文件，已添加前 {1} 个', MAX_REFERENCES, Math.max(0, room)));
        setReferences(current => [...current, ...fresh.filter(file => !current.some(ref => ref.id === file.id)).slice(0, Math.max(0, room)).map(projectFileReference)]);
        setChatCollapsed(false);
    };
    const downloadAll = async (list: readonly WorkspaceFile[]) => {
        const media = list.filter(file => file.kind !== 'document');
        if (!media.length) { toastInfo(tUi('没有可下载的素材')); return; }
        for (const file of media) await runFileAction('download', file);
    };
    type FrameAction = 'quote' | 'new-thread' | 'send' | 'download' | 'arrange' | 'delete';
    const frameMenuSections = (frame: BoardFrame | null): WorkspaceMenuItem<FrameAction>[][] => {
        const list = frame ? frame.items.map(item => item.file) : files;
        const hasImages = list.some(file => file.kind === 'image' && file.source === 'disk');
        return [
            frame ? [
                { id: 'quote', label: '添加到对话', icon: Quote },
                { id: 'new-thread', label: '由此开启新会话', icon: MessageSquarePlus },
            ] : [],
            [
                { id: 'send', label: frame ? '发送到画布' : '全部发送到画布', icon: LayoutGrid, disabled: !hasImages || !rootPath },
                { id: 'download', label: '下载所有素材', icon: Download, disabled: !list.some(file => file.kind !== 'document') },
                { id: 'arrange', label: '自动整理', icon: Wand2, disabled: !Object.keys(board.offsets).length },
            ],
            frame ? [{ id: 'delete', label: '删除', icon: Trash2, danger: true }] : [],
        ];
    };
    const runFrameAction = (action: FrameAction, frame: BoardFrame | null, frames: readonly BoardFrame[]) => {
        const list = frame ? frame.items.map(item => item.file) : files;
        switch (action) {
            case 'quote': quoteMany(list); break;
            case 'new-thread': createWorkspaceThread(); setReferences([]); quoteMany(list); break;
            case 'send': void sendBoard(frame ? [frame] : frames, !frame); break;
            case 'download': void downloadAll(list); break;
            case 'arrange': board.reset(); break;
            case 'delete': setDeletingGroup(frame); break;
        }
    };

    const reveal = (file: WorkspaceFile) => {
        if (!rootPath || !file.relPath) return;
        void revealLocalSkillPath(joinWorkspacePath(rootPath, file.relPath)).catch(error => toastError(error instanceof Error ? error.message : String(error)));
    };
    const revealRoot = rootPath ? () => { void revealLocalSkillPath(rootPath).catch(() => toastError(tUi('无法打开文件夹'))); } : undefined;
    /** 右键菜单的动作：对话相关走工作台对话，文件操作走工作区目录，画布相关走画布端口。 */
    const runFileAction = async (action: WorkspaceFileAction, file: WorkspaceFile) => {
        const fail = (error: unknown) => toastError(error instanceof Error ? error.message : String(error));
        switch (action) {
            case 'quote': await quote(file); break;
            case 'new-thread': createWorkspaceThread(); setChatCollapsed(false); await quote(file); break;
            case 'reference':
                await quote(file);
                setChatCollapsed(false);
                setSeed({ id: Date.now(), text: tUi('以这张图为参考，生成：') });
                break;
            case 'delete': setDeleting(file); break;
            case 'duplicate':
                if (!rootPath || !file.relPath) return;
                try {
                    const result = await copyLocalSkillPath(rootPath, file.relPath, editedRelPath(file.relPath, 'copy'));
                    disk.refresh();
                    toastSuccess(tUi('已创建副本：{0}', result.toRel || file.name));
                } catch (error) { fail(error); }
                break;
            case 'download': {
                try {
                    const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
                    const loaded = file.source === 'disk' && rootPath ? await loadWorkspaceMedia(file, rootPath, 'full') : { url: file.mediaUrl, objectUrl: '' };
                    const result = await downloadLightboxToUserFolder(loaded.url, file.name, file.kind === 'video' ? 'video' : file.kind === 'audio' ? 'audio' : 'image');
                    if (loaded.objectUrl) URL.revokeObjectURL(loaded.objectUrl);
                    if (result.ok) toastSuccess(result.hint || tUi('已下载')); else toastError(result.error);
                } catch (error) { fail(error); }
                break;
            }
            case 'clipboard':
                try {
                    if (file.kind === 'image') {
                        const { copyImageBlobToClipboard } = await import('../../utils/copyImageToClipboard');
                        const loaded = file.source === 'disk' && rootPath ? await loadWorkspaceMedia(file, rootPath, 'full') : { url: file.mediaUrl, objectUrl: '' };
                        const blob = await (await fetch(loaded.url)).blob();
                        if (loaded.objectUrl) URL.revokeObjectURL(loaded.objectUrl);
                        await copyImageBlobToClipboard(blob.type === 'image/png' ? blob : await toPng(blob), 'image/png');
                    } else if (file.kind === 'document' && file.source === 'disk' && rootPath && file.relPath) {
                        await copyTextToClipboard((await readLocalSkillText(rootPath, file.relPath, { full: true, coding: true })).content);
                    } else {
                        await copyTextToClipboard(file.relPath || file.name);
                    }
                    toastSuccess(tUi('已复制到剪贴板'));
                } catch (error) { fail(error); }
                break;
            case 'send': sendFile(file); break;
            case 'locate': canvas.locateNode(file.canvasNodeId || file.id); break;
            case 'reveal': reveal(file); break;
        }
    };
    const chooseCanvas = (plan: (root: string, video?: WorkspaceVideoImport) => Promise<BoardSendPlan>, withVideoPrompt = false) => {
        if (!rootPath) return;
        setTransfer({
            currentCanvas: { id: canvas.projectId || '', name: canvas.projectName || tUi('未命名画布'), nodeCount: canvas.nodes.length, updatedAt: 0 },
            videoPrompt: withVideoPrompt ? {
                rootPath,
                model: harness.index.settings,
                chatDocuments: workspaceVideoChatDocuments(activeThreadId ? harness.threads[activeThreadId]?.messages || [] : []),
                files: files.map(file => records?.has(file.id) ? { ...file, generation: records.get(file.id) } : file),
            } : undefined,
            send: async (target, video) => {
                const isCurrent = () => getStudioView() === 'workspace' && getWorkspaceHarness().projectKey === harness.projectKey && getWorkspaceHarness().rootPath === rootPath;
                const result = await canvas.sendToCanvas(target, rootPath, await plan(rootPath, video), isCurrent);
                const name = privateProjectName(target.name, getProjectPrivacy(), '未命名画布');
                if (!result.saved) { toastInfo(tUi('内容已加入「{0}」，画布尚未保存，请在画布中重试保存', name)); return; }
                if (video?.skipped?.length) toastInfo(tUi('有 {0} 份 Markdown 未能导入：{1}', video.skipped.length, video.skipped.join('、')));
                return video
                    ? tUi('已发送到「{0}」，新增 {1} 个素材节点、{2} 个视频节点、{3} 条参考连线', name, result.created - result.videosCreated, result.videosCreated, result.linked)
                    : tUi('已发送到「{0}」，新增 {1} 个节点', name, result.created);
            },
        });
    };
    const sendBoard = (frames: readonly BoardFrame[], withVideoPrompt = true) => {
        const batch = frames.flatMap(frame => frame.items.map(item => item.file));
        if (!batch.some(file => file.source === 'disk' && file.kind === 'image' && file.relPath)) {
            toastInfo(tUi('画板上没有可发送的工作区图片'));
            return;
        }
        chooseCanvas(async (root, video) => {
            const refs = new Set(video?.clips.flatMap(clip => clip.imagePaths));
            const sending = [...batch, ...files.filter(file => refs.has(workspaceCanvasPath(file)))];
            return planBoardSend(sending, await loadGenerationInfo(root, sending), video);
        }, withVideoPrompt);
    };
    const sendFile = (file: WorkspaceFile, content?: string) => {
        if (!file.relPath) return;
        chooseCanvas(async root => {
            let markdown: string | undefined;
            if (file.kind === 'document') {
                markdown = (content ?? (await readLocalSkillText(root, file.relPath!, { full: true, coding: true })).content).trim();
                if (!markdown) throw new Error(tUi('文档为空'));
            }
            const record = (await loadGenerationInfo(root, [file])).get(file.id);
            return { items: [{ file, relPath: workspaceCanvasPath(file), markdown, prompt: record?.prompt, model: record?.model }] };
        });
    };

    /** 选中图片在工作区里的路径：工作区文件直接用，画布图片节点先复制一份到 inputs/canvas/。 */
    const imageNode = selected?.source === 'canvas' && isUpscalableNode(selectedNode) ? selectedNode : undefined;
    const imageTarget = selected?.kind === 'image' && rootPath && (selected.source === 'disk' ? selected.relPath : imageNode) ? selected : undefined;
    const resolveImagePath = async (): Promise<string> => {
        if (!imageTarget || !rootPath) throw new Error('工作区目录尚未就绪');
        if (imageTarget.source === 'disk') return imageTarget.relPath!;
        return importCanvasNodeImage(rootPath, imageNode!, imageTarget.name);
    };
    const openDoodle = () => {
        if (!imageTarget) return;
        if (imageTarget.source === 'disk') { setDoodleFile(imageTarget); return; }
        void resolveImagePath().then(relPath => setDoodleFile(toDiskFile(relPath)), error => toastError(error instanceof Error ? error.message : String(error)));
    };
    // 画布生成节点自带提示词和参数，没有工作区记录文件时用它们。
    const nodeRecord = imageNode?.type === 'gen-image' && imageNode.prompt ? {
        prompt: String(imageNode.prompt), model: String(imageNode.settings?.model || '') || undefined,
        ratio: String(imageNode.settings?.ratio || '') || undefined, resolution: String(imageNode.settings?.resolution || '') || undefined,
    } : null;

    const preview = selected ? (
        selected.kind === 'document' ? (
            <WorkspaceDocumentPreview key={selected.id} file={selected} source={doc.source} loadError={doc.error} dirtyRef={documentGuard}
                onClose={() => setSelectedId(null)} onQuote={() => void quote(selected)}
                onLocate={selected.source === 'canvas' ? () => canvas.locateNode(selected.id) : undefined}
                onReveal={selected.source === 'disk' ? () => reveal(selected) : undefined}
                onSendToCanvas={selected.source === 'disk' ? content => sendFile(selected, content) : undefined} />
        ) : (
            <WorkspaceResourcePreview key={selected.id} file={selected} node={selectedNode} rootPath={rootPath} revision={revision}
                onClose={() => setSelectedId(null)} onQuote={() => void quote(selected)}
                onLocate={selected.source === 'canvas' ? () => canvas.locateNode(selected.id) : selected.canvasNodeId ? () => canvas.locateNode(selected.canvasNodeId!) : undefined}
                onReveal={selected.source === 'disk' ? () => reveal(selected) : undefined}
                onSendToCanvas={selected.source === 'disk' && selected.kind === 'image' ? () => sendFile(selected) : undefined}
                onOpenLightbox={anchor => openLightbox(selected.id, anchor)}
                tools={imageTarget && rootPath ? <WorkspaceImageTools onDoodle={openDoodle} /> : undefined}
                footer={imageTarget ? (
                    <WorkspaceGenerationBar rootPath={rootPath} metaRelPath={imageTarget.metaRelPath} resolveRelPath={resolveImagePath}
                        fallbackRecord={nodeRecord} busy={chatBusy} onSend={askChat} />
                ) : undefined} />
        )
    ) : null;

    const navigatorShown = navigatorOpen || navigatorPinned;
    const closeNavigator = useCallback(() => setNavigatorOpen(false), []);

    return (
        <div ref={shell} className="pw-root" data-theme={isDark ? 'dark' : 'light'} data-testid="project-workspace" data-mode={mode}
            onContextMenu={event => {
                const target = (event.target as Element | null)?.closest('[data-pw-file-id]');
                const id = target?.getAttribute('data-pw-file-id');
                if (!id || !fileById.has(id)) {
                    // 输入框、文档编辑区保留系统菜单（粘贴、拼写）；其余地方不弹浏览器菜单。
                    if (!(event.target as Element | null)?.closest('input, textarea, [contenteditable="true"]')) event.preventDefault();
                    return;
                }
                event.preventDefault();
                if (id !== selectedId) requestSelect(id);
                setMenu({ id, x: event.clientX, y: event.clientY });
            }}>
            <header className="pw-topbar">
                <button type="button" className={`pw-icon-btn${navigatorShown ? ' is-active' : ''}`} data-pw-navigator-toggle aria-label={tUi('导航栏')}
                    aria-expanded={navigatorShown} onClick={() => (navigatorPinned ? setNavigatorPinned(false) : setNavigatorOpen(value => !value))}>
                    <FolderTree size={15} />
                </button>
                <WorkspaceProjectSwitcher />
                <WorkspaceModeSwitch value={mode} onChange={setMode} />
                <span className="pw-pane-head__spacer" />
                {chatCollapsed ? (
                    <button type="button" className="pw-topbar__chat" onClick={() => setChatCollapsed(false)}>
                        <MessageSquare size={14} aria-hidden />{tUi('打开对话')}
                    </button>
                ) : null}
            </header>
            <div ref={root} className={`pw-main${chatCollapsed ? ' is-chat-collapsed' : ''}${navigatorPinned ? ' has-navigator' : ''}`}>
                {navigatorShown ? (
                    <WorkspaceNavigator files={files} selectedId={selectedId} pinned={navigatorPinned}
                        onPin={pinned => { setNavigatorPinned(pinned); setNavigatorOpen(false); }} onSelect={requestSelect} onClose={closeNavigator} />
                ) : null}
                {mode === 'canvas' ? (
                    <div className="pw-board-area">
                        <WorkspaceBoard files={files} groups={assetGroups} offsets={board.offsets} onMoveFrame={board.move} onArrange={board.reset}
                            onFrameMenu={(frame, frames, point) => setFrameMenu({ frame, frames, x: point.x, y: point.y })} rootPath={rootPath} revision={revision} selectedId={selectedId} onSelect={requestSelect} onOpen={openLightbox}
                            onSendToCanvas={rootPath ? sendBoard : undefined} />
                        {preview ? <div className="pw-board-drawer">{preview}</div> : null}
                    </div>
                ) : (
                    <>
                        <WorkspaceFileCatalog files={files} groups={assetGroups} layout={mode} rootPath={rootPath} revision={revision} selectedId={selectedId}
                            loading={disk.loading} onSelect={requestSelect} onOpen={openLightbox} onRefresh={disk.refresh} onReveal={revealRoot}
                            onFolderMenu={(group, point) => { if (group.source === 'disk' && group.title !== ROOT_GROUP) setFolderMenu({ group, ...point }); }} />
                        <button type="button" className="pw-resizer is-catalog" aria-label={tUi('拖动调整文件栏宽度')} onPointerDown={startDrag('catalog')} onDoubleClick={reset} />
                        <div className="pw-center">
                            {preview ?? (
                                <div className="pw-placeholder">
                                    <FileText size={28} aria-hidden />
                                    <p>{tUi('从左侧选择文档或素材查看')}</p>
                                    <small>{tUi('工作区文件和画布节点都能在这里预览、编辑，并引用到右侧对话')}</small>
                                </div>
                            )}
                        </div>
                    </>
                )}
                {chatCollapsed ? null : (
                    <>
                        <button type="button" className="pw-resizer is-chat" aria-label={tUi('拖动调整对话栏宽度')} onPointerDown={startDrag('chat')} onDoubleClick={reset} />
                        <WorkspaceHarnessChatPanel isDark={isDark} references={chatReferences} files={attachments}
                            onFiles={setAttachments}
                            onRemoveReference={id => setReferences(current => current.filter(ref => ref.id !== id))}
                            onReferencesSent={() => setReferences([])} onOpenPath={openPath} onCollapse={() => setChatCollapsed(true)} seed={seed} />
                    </>
                )}
            </div>
            <WorkspaceTooltip rootRef={shell} />
            {transfer && <SendToCanvasModal isDark={isDark} workspace={transfer} sourceId={transfer.currentCanvas.id || null}
                onClose={() => setTransfer(null)} onSuccess={message => toastSuccess(message)} />}
            {menu && fileById.get(menu.id) ? <WorkspaceFileMenu file={fileById.get(menu.id)!} x={menu.x} y={menu.y} onClose={closeMenu} onAction={(action, file) => void runFileAction(action, file)} /> : null}
            {frameMenu ? (
                <WorkspaceMenu label={frameMenu.frame?.title || tUi('画板')} sections={frameMenuSections(frameMenu.frame)} x={frameMenu.x} y={frameMenu.y}
                    onClose={closeFrameMenu} onSelect={id => runFrameAction(id, frameMenu.frame, frameMenu.frames)} />
            ) : null}
            {folderMenu ? (
                <WorkspaceMenu label={diskGroupTitle(folderMenu.group.title)} sections={[
                    [{ id: 'quote', label: '添加到对话', icon: Quote }],
                    [{ id: 'delete', label: '删除文件夹内容', icon: Trash2, danger: true }],
                ]} x={folderMenu.x} y={folderMenu.y} onClose={() => setFolderMenu(null)} onSelect={id => {
                    const group = folderMenu.group;
                    if (id === 'quote') quoteMany(group.files);
                    if (id === 'delete') setDeletingFolder(group);
                }} />
            ) : null}
            {deletingFolder ? (
                <WorkspaceConfirmDialog title={tUi('删除这个文件夹里的内容？')}
                    description={tUi('「{0}」里的文件会从工作区目录删除，不能恢复。画布上已放置的节点不受影响。', diskGroupTitle(deletingFolder.title))}
                    confirmText={tUi('删除')} onCancel={() => setDeletingFolder(null)}
                    onConfirm={() => {
                        const target = deletingFolder;
                        setDeletingFolder(null);
                        if (!rootPath) return;
                        if (selected && target.files.some(file => file.id === selected.id)) setSelectedId(null);
                        void deleteLocalSkillPath(rootPath, target.title, 'workspace', true).catch(error => {
                            const message = error instanceof Error ? error.message : String(error);
                            if (!message.startsWith('找不到')) throw error;
                        }).then(() => {
                            removeHarnessImagesInFolder(rootPath, target.title);
                            disk.refresh();
                            toastSuccess(tUi('已删除'));
                        }, error => toastError(error instanceof Error ? error.message : String(error)));
                    }} />
            ) : null}
            {deletingGroup ? (
                <WorkspaceConfirmDialog title={tUi('删除这个分组里的文件？')}
                    description={tUi('「{0}」里的 {1} 个文件会从工作区目录删除，不能恢复。画布上已放置的节点不受影响。', tUi(deletingGroup.title), deletingGroup.items.length)}
                    confirmText={tUi('删除')} onCancel={() => setDeletingGroup(null)}
                    onConfirm={() => {
                        const target = deletingGroup;
                        setDeletingGroup(null);
                        if (!rootPath) return;
                        const paths = target.items.map(item => item.file).filter(file => file.source === 'disk' && file.relPath).map(file => file.relPath!);
                        void Promise.allSettled(paths.map(path => deleteLocalSkillPath(rootPath, path))).then(results => {
                            disk.refresh();
                            const failed = results.filter(result => result.status === 'rejected').length;
                            if (failed) toastError(tUi('{0} 个文件删除失败', failed)); else toastSuccess(tUi('已删除'));
                        });
                    }} />
            ) : null}
            {deleting ? (
                <WorkspaceConfirmDialog title={tUi('删除这个文件？')} description={tUi('「{0}」会从工作区目录删除，不能恢复。画布上已放置的节点不受影响。', deleting.name)} confirmText={tUi('删除')}
                    onCancel={() => setDeleting(null)}
                    onConfirm={() => {
                        const target = deleting;
                        setDeleting(null);
                        if (!rootPath || !target.relPath) return;
                        void deleteLocalSkillPath(rootPath, target.relPath).then(() => {
                            if (selectedId === target.id) setSelectedId(null);
                            disk.refresh();
                            toastSuccess(tUi('已删除'));
                        }, error => toastError(error instanceof Error ? error.message : String(error)));
                    }} />
            ) : null}
            {doodleFile && rootPath ? <WorkspaceDoodleEditor key={doodleFile.id} file={doodleFile} rootPath={rootPath} busy={chatBusy} onSend={askChat} onClose={closeDoodle} /> : null}
            {lightboxFile ? <WorkspaceLightbox key={lightboxFile.id} file={lightboxFile} rootPath={rootPath} anchor={lightbox?.anchor ?? null} onClose={closeLightbox} /> : null}
            {disk.error ? <p className="pw-inline-error pw-root__error" role="alert">{disk.error}</p> : null}
            {pendingSelect !== undefined ? (
                <WorkspaceConfirmDialog title={tUi('放弃未保存的修改？')} description={tUi('切换文件会丢弃当前文档的草稿。')} confirmText={tUi('放弃并切换')}
                    onCancel={() => setPendingSelect(undefined)}
                    onConfirm={() => { documentGuard.current.discard(); setSelectedId(pendingSelect); setPendingSelect(undefined); }} />
            ) : null}
        </div>
    );
}
