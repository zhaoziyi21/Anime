"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  applyNodeChanges,
  applyEdgeChanges,
  useReactFlow,
  useViewport,
  type NodeChange,
  type EdgeChange,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  ShoppingBag,
  Download,
  Share2,
  Undo2,
  Redo2,
  Save,
  Trash2,
  Lock,
  LockOpen,
  GripVertical,
  Box,
  FolderOpen,
  Library,
  Type,
  Image as ImageIcon,
  Video,
  AudioLines,
  Scissors,
  Clapperboard,
} from "lucide-react";
import { NodeView } from "./NodeView";
import { EdgeView } from "./EdgeView";
import type { CanvasRFNode, CanvasRFEdge, NodeResult } from "@/lib/canvasTypes";
import { NODE_TYPE_LABELS, type NodeType } from "@/lib/nodeTypes";
import { NODE_INPUTS, OUTPUT_PORT_ID, isConnectable, defaultTargetPort } from "@/lib/nodePorts";
import type { RefItem } from "@/lib/nodeGenerate";
import type { ScriptRef } from "@/lib/storyboard";
import { randomUUID } from "@/lib/uuid";
import { NodeEditorPanel } from "./NodeEditorPanel";
import { ScriptNodePanel } from "./ScriptNodePanel";
import { EditorNodePanel } from "./EditorNodePanel";
import { AssetsPanel } from "./AssetsPanel";
import { LibraryPanel } from "./LibraryPanel";
import { PublishDialog } from "@/components/works/PublishDialog";

const nodeTypes = { base: NodeView };
const edgeTypes = { base: EdgeView };

// 统一输入口允许多来源；编辑器多口也不限制单一来源（对白/BGM/音效可多条）
const EXCLUSIVE_PORTS = new Set<string>();

const CONNECTION_SNAP_RADIUS = 1_000_000;
const DOCK_SNAP_THRESHOLD = 24;

// 新增 source→target 边是否会成环：判断 target 能否沿现有边到达 source
function wouldCreateCycle(source: string, target: string, edges: CanvasRFEdge[]): boolean {
  const stack = [target];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === source) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const e of edges) if (e.source === cur) stack.push(e.target);
  }
  return false;
}

// 节点按类型自动编号：取当前画布同类节点 label 中「类型名+数字」的最大值 + 1
function nextNodeLabel(type: NodeType, nodes: CanvasRFNode[]): string {
  const base = NODE_TYPE_LABELS[type];
  const re = new RegExp(`^${base}(\\d+)$`);
  let max = 0;
  for (const n of nodes) {
    if (n.data.type !== type) continue;
    const m = re.exec(String(n.data.label ?? ""));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${base}${max + 1}`;
}

type PanelKey = "nodes" | "assets" | "library";
type ProjectCanvas = { id: string; name: string };

const DOCK_TABS: {
  key: PanelKey;
  label: string;
  icon: typeof Box;
}[] = [
  {
    key: "nodes",
    label: "节点",
    icon: Box,
  },
  {
    key: "assets",
    label: "资产",
    icon: FolderOpen,
  },
  {
    key: "library",
    label: "素材库",
    icon: Library,
  },
];

const NODE_PANEL_ITEMS: {
  type: NodeType;
  description: string;
  icon: typeof Type;
}[] = [
  { type: "TEXT", description: "提示词、文案与剧本", icon: Type },
  { type: "IMAGE", description: "生成或引用图片", icon: ImageIcon },
  { type: "VIDEO", description: "生成或引用视频", icon: Video },
  { type: "AUDIO", description: "配音、音效与背景音", icon: AudioLines },
  { type: "EDITOR", description: "多轨时间线剪辑", icon: Scissors },
  { type: "SCRIPT", description: "剧本生成结构化分镜", icon: Clapperboard },
];

export function CanvasEditor({ canvasId }: { canvasId: string }) {
  const router = useRouter();
  const { screenToFlowPosition, fitView, deleteElements } = useReactFlow();
  const viewport = useViewport();

  const [nodes, setNodes] = useState<CanvasRFNode[]>([]);
  const [edges, setEdges] = useState<CanvasRFEdge[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [canvasName, setCanvasName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [projectCanvases, setProjectCanvases] = useState<ProjectCanvas[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelKey>("nodes");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savePulse, setSavePulse] = useState(false);
  const [shakeDel, setShakeDel] = useState(false);
  const [locked, setLocked] = useState(false);
  const [dockPos, setDockPos] = useState<{ left: number; top: number } | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const canvasAreaRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const dockDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    moved: boolean;
  } | null>(null);
  const suppressDockClickRef = useRef(false);

  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  const selectedIdRef = useRef(selectedId);
  const undoStack = useRef<{ nodes: CanvasRFNode[]; edges: CanvasRFEdge[] }[]>([]);
  const redoStack = useRef<{ nodes: CanvasRFNode[]; edges: CanvasRFEdge[] }[]>([]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const deleteSnapshotRef = useRef<{ nodes: CanvasRFNode[]; edges: CanvasRFEdge[] } | null>(
    null,
  );

  const setNodesAndRef = useCallback((next: CanvasRFNode[]) => {
    nodesRef.current = next;
    setNodes(next);
  }, []);
  const setEdgesAndRef = useCallback((next: CanvasRFEdge[]) => {
    edgesRef.current = next;
    setEdges(next);
  }, []);

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    setSaving(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void saveNow();
    }, 800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId]);

  const saveNow = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const body = JSON.stringify({
      nodes: nodesRef.current.map((n) => ({
        id: n.id,
        type: (n.data.type ?? "TEXT") as NodeType,
        position: { x: n.position.x, y: n.position.y },
        data: n.data,
      })),
      edges: edgesRef.current.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        data: e.data ?? {},
      })),
    });
    try {
      const res = await fetch(`/api/canvases/${canvasId}/state`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      dirtyRef.current = false;
      setSaveError(false);
    } catch {
      // 保存失败：保持 dirty，等待下一次 scheduleSave 或 beforeunload 重试
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }, [canvasId]);

  const commit = useCallback(
    (n: CanvasRFNode[], e: CanvasRFEdge[]) => {
      undoStack.current.push({ nodes: n, edges: e });
      if (undoStack.current.length > 60) undoStack.current.shift();
      redoStack.current = [];
      scheduleSave();
    },
    [scheduleSave],
  );

  // 初始加载
  useEffect(() => {
    fetch(`/api/canvases/${canvasId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.canvas) return;
        setCanvasName(d.canvas.name);
        setProjectId(d.canvas.projectId);
        setNodesAndRef(
          d.nodes.map((n: any) => ({
            id: n.id,
            type: "base",
            position: n.position,
            data: { type: n.type, ...n.data },
          })),
        );
        setEdgesAndRef(
          d.edges.map((e: any) => {
            const targetType = d.nodes.find((n: any) => n.id === e.target)?.type ?? "TEXT";
            let targetPort: string | undefined = e.data?.targetPort;
            // 旧数据兼容：剪辑器「audio」输入口已拆分为 voice/sfx/bgm，旧连线 audio → bgm
            if (targetType === "EDITOR" && targetPort === "audio") targetPort = "bgm";
            const fallbackPort = NODE_INPUTS[targetType as keyof typeof NODE_INPUTS]?.[0]?.id;
            return {
              id: e.id,
              source: e.source,
              target: e.target,
              type: "base",
              sourceHandle: e.data?.sourcePort ?? OUTPUT_PORT_ID,
              targetHandle: targetPort ?? fallbackPort,
              data: { ...(e.data ?? {}), ...(targetPort ? { targetPort } : {}) },
            };
          }),
        );
        setLoaded(true);
      });
  }, [canvasId, setNodesAndRef, setEdgesAndRef]);

  useEffect(() => {
    if (projectId) {
      fetch(`/api/projects/${projectId}`)
        .then((r) => r.json())
        .then((d) => {
          setProjectCanvases(d.project?.canvases ?? []);
        })
        .catch(() => {});
    }
  }, [projectId]);

  // 离开/隐藏页面前保存（pagehide + visibilitychange 比 beforeunload 更可靠）
  useEffect(() => {
    const flush = () => {
      if (dirtyRef.current) void saveNow();
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("visibilitychange", onVis);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("beforeunload", flush);
    };
  }, [saveNow]);

  // 选中节点变化同步到 ref（供画布级轮询器读取最新选中）
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // 画布级 job 轮询：面板关闭后仍在运行的任务，结果统一写回对应节点
  useEffect(() => {
    if (!loaded) return;
    const timer = setInterval(() => {
      const generating = nodesRef.current.filter(
        (n) => typeof n.data.activeJobId === "string" && (n.data.activeJobId as string).length > 0,
      );
      for (const n of generating) {
        if (n.id === selectedIdRef.current) continue; // 选中节点由面板自己写回，避免重复
        const jobId = n.data.activeJobId as string;
        fetch(`/api/jobs/${jobId}`)
          .then((r) => r.json())
          .then((d) => {
            const job = d.job;
            if (!job) return;
            const node = nodesRef.current.find((x) => x.id === n.id);
            if (!node) return;
            if (job.status === "SUCCESS") {
              // 生成任务产物是 assetId/text；导出任务产物是 mp4AssetId（成片）
              const assetId =
                (job.result?.assetId as string | undefined) ??
                (job.result?.mp4AssetId as string | undefined);
              const text = job.result?.text as string | undefined;
              const results = (node.data.results as NodeResult[] | undefined) ?? [];
              const item: NodeResult = {
                id: randomUUID(),
                ...(assetId ? { assetId } : {}),
                ...(text ? { text } : {}),
                createdAt: Date.now(),
              };
              updateNodeData(n.id, {
                ...(assetId || text ? { results: [...results, item] } : { results }),
                ...(assetId ? { resultAssetId: assetId } : {}),
                ...(text ? { resultText: text } : {}),
                activeJobId: null,
                activeJobProgress: null,
                activeJobStatus: "",
              });
            } else if (job.status === "FAILED" || job.status === "CANCELLED") {
              updateNodeData(n.id, {
                activeJobId: null,
                activeJobProgress: null,
                activeJobStatus: "",
              });
            } else {
              // 运行中/排队：静默写回进度（不推撤销栈、不触发保存），
              // 供节点卡片在面板关闭后继续展示进度条
              const progress = typeof job.progress === "number" ? job.progress : null;
              const next = nodesRef.current.map((x) =>
                x.id === n.id
                  ? {
                      ...x,
                      data: { ...x.data, activeJobProgress: progress, activeJobStatus: job.status },
                    }
                  : x,
              );
              setNodesAndRef(next);
            }
          })
          .catch(() => {});
      }
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  function onNodesChange(changes: NodeChange<CanvasRFNode>[]) {
    const next = applyNodeChanges(changes, nodesRef.current);
    setNodesAndRef(next);
    // 删除节点由 onDelete 统一提交（React Flow 会同时下发连线删除，
    // 保证节点与连线在一次撤销里一并恢复）。
    const structural = changes.some((c) => c.type === "add" || c.type === "replace");
    if (structural) commit(next, edgesRef.current);
  }

  function onEdgesChange(changes: EdgeChange<CanvasRFEdge>[]) {
    const next = applyEdgeChanges(changes, edgesRef.current);
    setEdgesAndRef(next);
    // 删除连线同样由 onDelete 统一提交，避免撤销栈重复记录。
  }

  const isValidConnection = useCallback((conn: Connection | CanvasRFEdge) => {
    const sourceNode = nodesRef.current.find((n) => n.id === conn.source);
    const targetNode = nodesRef.current.find((n) => n.id === conn.target);
    if (!sourceNode || !targetNode) return false;
    if (conn.source === conn.target) return false;
    const targetPort = conn.targetHandle ?? "";
    return isConnectable(sourceNode.data.type, targetNode.data.type, targetPort);
  }, []);

  function onConnect(conn: Connection) {
    const sourceNode = nodesRef.current.find((n) => n.id === conn.source);
    const targetNode = nodesRef.current.find((n) => n.id === conn.target);
    if (!sourceNode || !targetNode) return;
    if (conn.source === conn.target) return; // 自环
    const sourcePort = conn.sourceHandle ?? OUTPUT_PORT_ID;
    const targetPort = conn.targetHandle ?? "";
    // 类型不匹配：拒绝连线
    if (!isConnectable(sourceNode.data.type, targetNode.data.type, targetPort)) return;
    // 重复边：同一源→同一目标→同一输入口只保留一条
    const dup = edgesRef.current.some(
      (e) => e.source === conn.source && e.target === conn.target && e.data?.targetPort === targetPort,
    );
    if (dup) return;
    // 独占口（首帧/尾帧/音色）只允许单一来源
    if (EXCLUSIVE_PORTS.has(targetPort)) {
      const occupied = edgesRef.current.some(
        (e) => e.target === conn.target && e.data?.targetPort === targetPort,
      );
      if (occupied) return;
    }
    // 多节点环检测：成环则拒绝
    if (wouldCreateCycle(conn.source, conn.target, edgesRef.current)) return;

    const edge: CanvasRFEdge = {
      id: randomUUID(),
      source: conn.source,
      target: conn.target,
      sourceHandle: sourcePort,
      targetHandle: targetPort || undefined,
      type: "base",
      data: { sourcePort, targetPort },
    };
    const next = [...edgesRef.current, edge];
    setEdgesAndRef(next);
    commit(nodesRef.current, next);
    autoMentionTarget(conn.target, conn.source);
  }

  function onReconnect(oldEdge: CanvasRFEdge, conn: Connection) {
    const sourceNode = nodesRef.current.find((n) => n.id === conn.source);
    const targetNode = nodesRef.current.find((n) => n.id === conn.target);
    if (!sourceNode || !targetNode) return;
    if (conn.source === conn.target) return;
    const sourcePort = conn.sourceHandle ?? oldEdge.data?.sourcePort ?? OUTPUT_PORT_ID;
    const targetPort = conn.targetHandle ?? "";
    if (!isConnectable(sourceNode.data.type, targetNode.data.type, targetPort)) return;
    if (EXCLUSIVE_PORTS.has(targetPort)) {
      const occupied = edgesRef.current.some(
        (e) => e.id !== oldEdge.id && e.target === conn.target && e.data?.targetPort === targetPort,
      );
      if (occupied) return;
    }
    if (wouldCreateCycle(conn.source, conn.target, edgesRef.current.filter((e) => e.id !== oldEdge.id))) return;
    const next = edgesRef.current.map((e) =>
      e.id === oldEdge.id
        ? { ...e, source: conn.source, target: conn.target, sourceHandle: sourcePort, targetHandle: targetPort || undefined, data: { ...(e.data ?? {}), sourcePort, targetPort } }
        : e,
    );
    setEdgesAndRef(next);
    commit(nodesRef.current, next);
  }

  function onNodeDragStart() {
    // 拖动节点时隐藏编辑面板（需求 1）；锁定后保持打开，方便拖节点进剪辑器
    if (!locked) setSelectedId(null);
  }

  // 拖拽节点结束后：若拖到了剪辑器节点上，自动按类型连线（视频/图片→video，音频→voice，分镜→shots）
  function onNodeDragStop(_event: MouseEvent | TouchEvent, node: CanvasRFNode) {
    autoConnectToEditor(node);
    commit(nodesRef.current, edgesRef.current);
  }

  function autoConnectToEditor(node: CanvasRFNode) {
    const editor = nodesRef.current.find((n) => n.data.type === "EDITOR" && n.id !== node.id);
    if (!editor) return;
    const targetPort = defaultTargetPort(node.data.type, "EDITOR");
    if (!targetPort) return; // 文本等没有可连到剪辑器的输入口
    if (
      edgesRef.current.some(
        (e) => e.source === node.id && e.target === editor.id && e.data?.targetPort === targetPort,
      )
    )
      return;
    const w = node.measured?.width ?? 180;
    const h = node.measured?.height ?? 160;
    const ew = editor.measured?.width ?? 180;
    const eh = editor.measured?.height ?? 160;
    const ix = Math.max(node.position.x, editor.position.x);
    const iy = Math.max(node.position.y, editor.position.y);
    const iw = Math.min(node.position.x + w, editor.position.x + ew) - ix;
    const ih = Math.min(node.position.y + h, editor.position.y + eh) - iy;
    if (iw <= 0 || ih <= 0) return;
    // 重叠面积需达到被拖节点面积的 30%，避免仅擦边就误连线
    if (iw * ih < w * h * 0.3) return;
    const edge: CanvasRFEdge = {
      id: randomUUID(),
      source: node.id,
      target: editor.id,
      sourceHandle: OUTPUT_PORT_ID,
      targetHandle: targetPort,
      type: "base",
      data: { sourcePort: OUTPUT_PORT_ID, targetPort },
    };
    setEdgesAndRef([...edgesRef.current, edge]);
  }

  function onNodeClick(_e: React.MouseEvent, node: CanvasRFNode) {
    // 仅「点击」（非拖动）打开编辑面板
    setSelectedId(node.id);
    setSelectedEdgeId(null);
  }

  function onSelectionChange({ nodes: sel, edges: selEdges }: { nodes: CanvasRFNode[]; edges: CanvasRFEdge[] }) {
    // 单选打开面板改由 onNodeClick 触发，避免拖动/框选误弹；此处仅清空。
    if (sel.length !== 1) setSelectedId(null);
    setSelectedEdgeId(selEdges.length === 1 ? selEdges[0].id : null);
  }

  function addNode(type: NodeType, pos?: { x: number; y: number }, extra?: object) {
    const id = randomUUID();
    // 无指定位置：生成在屏幕（可视视口）中心 + 少量随机偏移，避免重叠。
    let position = pos;
    if (!position) {
      const c = screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
      position = {
        x: c.x + (Math.random() - 0.5) * 120,
        y: c.y + (Math.random() - 0.5) * 120,
      };
    }
    const node: CanvasRFNode = {
      id,
      type: "base",
      position,
      data: { type, label: nextNodeLabel(type, nodesRef.current), ...extra },
    };
    const next = [...nodesRef.current, node];
    setNodesAndRef(next);
    commit(next, edgesRef.current);
    setSelectedId(id);
  }

  // @ 引用节点：自动连一条带类型默认口的实线
  function connectNodeRef(sourceId: string) {
    const sourceNode = nodesRef.current.find((n) => n.id === sourceId);
    const targetNode = nodesRef.current.find((n) => n.id === selectedId);
    if (!sourceNode || !targetNode) return;
    const targetPort = defaultTargetPort(sourceNode.data.type, targetNode.data.type);
    if (!targetPort) return;
    if (
      edgesRef.current.some(
        (e) => e.source === sourceId && e.target === targetNode.id && e.data?.targetPort === targetPort,
      )
    )
      return;
    const edge: CanvasRFEdge = {
      id: randomUUID(),
      source: sourceId,
      target: targetNode.id,
      sourceHandle: OUTPUT_PORT_ID,
      targetHandle: targetPort,
      type: "base",
      data: { sourcePort: OUTPUT_PORT_ID, targetPort },
    };
    const next = [...edgesRef.current, edge];
    setEdgesAndRef(next);
    commit(nodesRef.current, next);
  }

  // 连线后自动在目标提示词里 @ 源节点（生成类节点；允许重复）
  function autoMentionTarget(targetId: string, sourceId: string) {
    const target = nodesRef.current.find((n) => n.id === targetId);
    const source = nodesRef.current.find((n) => n.id === sourceId);
    if (!target || !source) return;
    const t = target.data.type as NodeType;
    if (!["TEXT", "IMAGE", "VIDEO", "AUDIO", "SCRIPT"].includes(t)) return;
    const field = t === "SCRIPT" ? "scriptText" : "prompt";
    const name = (source.data.label as string) || NODE_TYPE_LABELS[source.data.type];
    const prompt = (target.data[field] as string) ?? "";
    const sep = prompt && !/[ \n]$/.test(prompt) ? " " : "";
    const nextPrompt = `${prompt}${sep}@${name}`;
    const refs = (target.data.refs as RefItem[] | undefined) ?? [];
    const nextRefs = refs.some((r) => r.id === sourceId)
      ? refs
      : [...refs, { id: sourceId, name, kind: source.data.type, type: "node" as const }];
    updateNodeData(targetId, { [field]: nextPrompt, refs: nextRefs });
  }

  // 断开连线后，从目标提示词里移除该源节点的所有 @（不额外推撤销，交由 onDelete 统一处理）
  function removeMentionFromTarget(targetId: string, sourceId: string) {
    const target = nodesRef.current.find((n) => n.id === targetId);
    if (!target) return;
    const t = target.data.type as NodeType;
    if (!["TEXT", "IMAGE", "VIDEO", "AUDIO", "SCRIPT"].includes(t)) return;
    const field = t === "SCRIPT" ? "scriptText" : "prompt";
    const refs = (target.data.refs as RefItem[] | undefined) ?? [];
    const entry = refs.find((r) => r.id === sourceId);
    if (!entry) return;
    const prompt = (target.data[field] as string) ?? "";
    const nextPrompt = prompt.split(`@${entry.name}`).join("");
    const nextRefs = refs.filter((r) => r.id !== sourceId);
    const next = nodesRef.current.map((n) =>
      n.id === targetId ? { ...n, data: { ...n.data, [field]: nextPrompt, refs: nextRefs } } : n,
    );
    setNodesAndRef(next);
  }

  // 脚本节点生成分镜后：每个镜头自动新建「图片→视频→音频」节点链并连线，脚本节点也连编辑器 shots。
  // refs：剧本里 @引用 的示例图（节点/资产），每个镜头全部带上（一致性）；并记录「镜号→子节点 id」映射供回写结果。
  // 每次调用都会先删除上一次生成的子节点再重建，保证画布上的镜头链数量始终与最新分镜一致。
  function spawnShotChains(
    shots: {
      index: number;
      prompt: string;
      duration: number;
      linesText: string;
      imageAssetId?: string;
      videoAssetId?: string;
      audioAssetId?: string;
    }[],
    refs: ScriptRef[] = [],
  ) {
    const scriptNode = nodesRef.current.find((n) => n.id === selectedId);
    if (!scriptNode) return;
    const editor = nodesRef.current.find((n) => n.data.type === "EDITOR");

    // 清理上一次生成留下的子节点（数量变化时不再残留旧镜头链）
    const oldMap = (scriptNode.data.shotNodeMap as
      | Record<string, { imageId?: string; videoId?: string; audioId?: string }>
      | undefined) ?? {};
    const oldIds = new Set<string>();
    for (const entry of Object.values(oldMap)) {
      if (entry.imageId) oldIds.add(entry.imageId);
      if (entry.videoId) oldIds.add(entry.videoId);
      if (entry.audioId) oldIds.add(entry.audioId);
    }
    const baseNodes = nodesRef.current.filter((n) => !oldIds.has(n.id));
    const baseEdges = edgesRef.current.filter((e) => !oldIds.has(e.source) && !oldIds.has(e.target));

    const newNodes: CanvasRFNode[] = [];
    const newEdges: CanvasRFEdge[] = [];
    const baseX = scriptNode.position.x + 240;
    const baseY = scriptNode.position.y;

    const addEdge = (source: string, target: string, targetPort: string) => {
      newEdges.push({
        id: randomUUID(),
        source,
        target,
        sourceHandle: OUTPUT_PORT_ID,
        targetHandle: targetPort,
        type: "base",
        data: { sourcePort: OUTPUT_PORT_ID, targetPort },
      });
    };

    // 物化 @素材（资产库里的图，尚未在画布上）为图片节点，并统一成「节点引用」供连线/refs 使用
    const materialized: { id: string; name: string; kind: string; assetId: string }[] = [];
    let assetCol = 0;
    for (const r of refs) {
      if (r.type === "node") {
        materialized.push({ id: r.id, name: r.name, kind: r.kind, assetId: r.assetId });
        continue;
      }
      // asset 引用：新建一个图片节点放进画布
      const nid = randomUUID();
      newNodes.push({
        id: nid,
        type: "base",
        position: { x: scriptNode.position.x - 260, y: scriptNode.position.y + assetCol * 140 },
        data: { type: "IMAGE" as NodeType, label: r.name, assetId: r.assetId },
      });
      assetCol += 1;
      materialized.push({ id: nid, name: r.name, kind: r.kind, assetId: r.assetId });
    }

    const refItems: RefItem[] = materialized.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      type: "node" as const,
    }));

    // 重建时把已生成的资产结果带上，避免重新生成分镜后丢失既有产物
    const withResult = <T extends Record<string, unknown>>(
      data: T,
      assetId?: string,
    ): T | (T & { resultAssetId: string; results: NodeResult[] }) => {
      if (!assetId) return data;
      const item: NodeResult = { id: randomUUID(), assetId, createdAt: Date.now() };
      return { ...data, resultAssetId: assetId, results: [item] };
    };

    const shotNodeMap: Record<string, { imageId?: string; videoId?: string; audioId?: string }> = {};

    let col = 0;
    for (const shot of shots) {
      const x = baseX + col * 260;
      col += 1;
      const imgId = randomUUID();
      const imgLabel = `镜头${shot.index}·图`;
      newNodes.push({
        id: imgId,
        type: "base",
        position: { x, y: baseY },
        data: withResult(
          {
            type: "IMAGE" as NodeType,
            label: imgLabel,
            prompt: shot.prompt,
            ...(refItems.length ? { refs: refItems } : {}),
          },
          shot.imageAssetId,
        ),
      });
      // @引用 的示例图节点 → 本镜头图片节点：画实线保持一致
      for (const r of materialized) {
        addEdge(r.id, imgId, "input");
      }
      const vidId = randomUUID();
      const vidLabel = `镜头${shot.index}·视频`;
      newNodes.push({
        id: vidId,
        type: "base",
        position: { x, y: baseY + 160 },
        data: withResult(
          {
            type: "VIDEO" as NodeType,
            label: vidLabel,
            prompt: `首帧：@${imgLabel} ${shot.prompt}`.trim(),
            refs: [{ id: imgId, name: imgLabel, kind: "IMAGE", type: "node" }, ...refItems],
            videoDur: Math.max(5, Math.min(shot.duration, 10)),
          },
          shot.videoAssetId,
        ),
      });
      addEdge(imgId, vidId, "input");
      if (editor) addEdge(vidId, editor.id, "video");
      const entry: { imageId: string; videoId: string; audioId?: string } = { imageId: imgId, videoId: vidId };
      if (shot.linesText) {
        const audId = randomUUID();
        const audLabel = `镜头${shot.index}·配音`;
        newNodes.push({
          id: audId,
          type: "base",
          position: { x, y: baseY + 320 },
          data: withResult(
            { type: "AUDIO" as NodeType, label: audLabel, prompt: shot.linesText, audioMode: "tts" },
            shot.audioAssetId,
          ),
        });
        if (editor) addEdge(audId, editor.id, "voice");
        entry.audioId = audId;
      }
      shotNodeMap[String(shot.index)] = entry;
    }

    if (editor) {
      const already = baseEdges.some(
        (e) => e.source === scriptNode.id && e.target === editor.id && e.data?.targetPort === "shots",
      );
      if (!already) addEdge(scriptNode.id, editor.id, "shots");
    }

    const nextNodes = [
      ...baseNodes.map((n) =>
        n.id === scriptNode.id ? { ...n, data: { ...n.data, shotNodeMap } } : n,
      ),
      ...newNodes,
    ];
    const nextEdges = [...baseEdges, ...newEdges];
    setNodesAndRef(nextNodes);
    setEdgesAndRef(nextEdges);
    commit(nextNodes, nextEdges);
  }

  function updateNodeData(id: string, patch: Record<string, unknown>) {
    const next = nodesRef.current.map((n) =>
      n.id === id ? { ...n, data: { ...n.data, ...patch } } : n,
    );
    setNodesAndRef(next);
    commit(next, edgesRef.current);
  }

  // 更新节点数据但不推入画布撤销栈（供面板内撤销自管理历史）
  function updateNodeDataNoUndo(id: string, patch: Record<string, unknown>) {
    const next = nodesRef.current.map((n) =>
      n.id === id ? { ...n, data: { ...n.data, ...patch } } : n,
    );
    setNodesAndRef(next);
    scheduleSave();
  }

  // 把脚本节点里逐镜生成的结果回写到对应子节点（resultAssetId + 结果历史）
  function syncChildResult(childId: string, assetId: string) {
    const next = nodesRef.current.map((n) => {
      if (n.id !== childId) return n;
      const results = (n.data.results as NodeResult[] | undefined) ?? [];
      const item: NodeResult = { id: randomUUID(), assetId, createdAt: Date.now() };
      return { ...n, data: { ...n.data, resultAssetId: assetId, results: [...results, item] } };
    });
    setNodesAndRef(next);
    scheduleSave();
  }

  // 删除统一走 deleteElements：会一并清理相关连线，并触发 onDelete 记录一次撤销。
  function deleteNode(id: string) {
    void deleteElements({ nodes: [{ id }] });
  }

  function deleteEdge(id: string) {
    void deleteElements({ edges: [{ id }] });
  }

  function deleteSelected() {
    if (selectedId) deleteNode(selectedId);
    else if (selectedEdgeId) deleteEdge(selectedEdgeId);
  }

  async function onBeforeDelete({ nodes: deletingNodes }: { nodes: CanvasRFNode[]; edges: CanvasRFEdge[] }) {
    // 生成中删除确认 + 取消排队任务（键盘 Delete 与程序化删除都会走到这里）
    const generating = deletingNodes.filter(
      (n) => typeof n.data.activeJobId === "string" && n.data.activeJobId.length > 0,
    );
    if (generating.length) {
      const ok = window.confirm(
        `所选节点中有 ${generating.length} 个正在生成。\n删除将取消其「排队中」的任务；已开始运行的任务无法取消，仍会继续执行并扣费。\n确定删除？`,
      );
      if (!ok) return false;
      await Promise.all(
        generating.map((n) =>
          fetch(`/api/jobs/${n.data.activeJobId as string}`, { method: "POST" }).catch(() => {}),
        ),
      );
    }
    // 在删除前快照，供 onDelete 生成单次撤销记录（节点与连线一起恢复）。
    deleteSnapshotRef.current = {
      nodes: nodesRef.current,
      edges: edgesRef.current,
    };
    return true;
  }

  function onDelete({
    nodes: deletedNodes,
    edges: deletedEdges,
  }: {
    nodes: CanvasRFNode[];
    edges: CanvasRFEdge[];
  }) {
    // 断开连线时，从目标提示词移除该源节点的所有 @
    const deletedNodeIds = new Set(deletedNodes.map((n) => n.id));
    for (const e of deletedEdges) {
      if (deletedNodeIds.has(e.target)) continue;
      removeMentionFromTarget(e.target, e.source);
    }
    const snapshot = deleteSnapshotRef.current;
    deleteSnapshotRef.current = null;
    if (snapshot) {
      undoStack.current.push(snapshot);
      if (undoStack.current.length > 60) undoStack.current.shift();
      redoStack.current = [];
    }
    if (deletedNodes.some((n) => n.id === selectedId)) setSelectedId(null);
    if (deletedEdges.some((e) => e.id === selectedEdgeId)) setSelectedEdgeId(null);
    scheduleSave();
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    const raw = e.dataTransfer.getData("application/anime-asset");
    if (!raw) return;
    const asset = JSON.parse(raw) as { id: string; name: string; kind: string };
    const kindToType: Record<string, NodeType> = {
      IMAGE: "IMAGE",
      VIDEO: "VIDEO",
      AUDIO: "AUDIO",
      TEXT: "TEXT",
    };
    const type = kindToType[asset.kind] ?? "TEXT";
    const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addNode(type, pos, { assetId: asset.id, label: asset.name });
  }

  function undo() {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push({ nodes: nodesRef.current, edges: edgesRef.current });
    setNodesAndRef(prev.nodes);
    setEdgesAndRef(prev.edges);
    scheduleSave();
  }
  function redo() {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push({ nodes: nodesRef.current, edges: edgesRef.current });
    setNodesAndRef(next.nodes);
    setEdgesAndRef(next.edges);
    scheduleSave();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && e.shiftKey) {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveNow();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        void fitView();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveNow, fitView]);

  async function renameCanvas(name: string) {
    if (!name.trim()) return;
    setCanvasName(name);
    await fetch(`/api/canvases/${canvasId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => {});
  }

  async function addCanvas() {
    const res = await fetch(`/api/projects/${projectId}/canvases`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: `画布 ${projectCanvases.length + 1}` }),
    });
    if (res.ok) {
      const d = await res.json();
      router.push(`/canvas/${d.canvas.id}`);
    }
  }

  const clampDockPosition = useCallback((left: number, top: number) => {
    const area = canvasAreaRef.current;
    const dock = dockRef.current;
    if (!area || !dock) return { left, top };
    const margin = 8;
    const maxLeft = Math.max(margin, area.clientWidth - dock.offsetWidth - margin);
    const maxTop = Math.max(margin, area.clientHeight - dock.offsetHeight - margin);
    return {
      left: Math.min(Math.max(margin, left), maxLeft),
      top: Math.min(Math.max(margin, top), maxTop),
    };
  }, []);

  const snapDockPosition = useCallback((left: number, top: number) => {
    const area = canvasAreaRef.current;
    const dock = dockRef.current;
    if (!area || !dock) return { left, top };
    const margin = 8;
    const maxLeft = Math.max(margin, area.clientWidth - dock.offsetWidth - margin);
    const maxTop = Math.max(margin, area.clientHeight - dock.offsetHeight - margin);
    let nextLeft = left;
    let nextTop = top;
    if (nextLeft - margin <= DOCK_SNAP_THRESHOLD) nextLeft = margin;
    else if (maxLeft - nextLeft <= DOCK_SNAP_THRESHOLD) nextLeft = maxLeft;
    if (nextTop - margin <= DOCK_SNAP_THRESHOLD) nextTop = margin;
    else if (maxTop - nextTop <= DOCK_SNAP_THRESHOLD) nextTop = maxTop;
    return {
      left: Math.min(Math.max(margin, nextLeft), maxLeft),
      top: Math.min(Math.max(margin, nextTop), maxTop),
    };
  }, []);

  function onDockPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (dockDragRef.current) return;
    const dock = dockRef.current;
    const area = canvasAreaRef.current;
    if (!dock || !area) return;

    const dockRect = dock.getBoundingClientRect();
    const areaRect = area.getBoundingClientRect();
    const drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: dockRect.left - areaRect.left,
      originTop: dockRect.top - areaRect.top,
      moved: false,
    };
    dockDragRef.current = drag;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== drag.pointerId) return;
      const dx = ev.clientX - drag.startX;
      const dy = ev.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      ev.preventDefault();
      setDockPos(snapDockPosition(drag.originLeft + dx, drag.originTop + dy));
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== drag.pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      dockDragRef.current = null;
      if (drag.moved) {
        suppressDockClickRef.current = true;
        window.setTimeout(() => {
          suppressDockClickRef.current = false;
        }, 80);
      }
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function setDockCollapsedAndAnchor(next: boolean) {
    const dock = dockRef.current;
    const area = canvasAreaRef.current;
    if (!dockPos || !dock || !area) {
      setDockCollapsed(next);
      return;
    }
    const areaRect = area.getBoundingClientRect();
    const keepBottom = dock.getBoundingClientRect().bottom - areaRect.top;
    setDockCollapsed(next);
    requestAnimationFrame(() => {
      const d = dockRef.current;
      const a = canvasAreaRef.current;
      if (!d || !a) return;
      const aRect = a.getBoundingClientRect();
      const newBottom = d.getBoundingClientRect().bottom - aRect.top;
      setDockPos((p) => (p ? snapDockPosition(p.left, p.top + (keepBottom - newBottom)) : p));
    });
  }

  function toggleDockCollapsed() {
    setDockCollapsedAndAnchor(!dockCollapsed);
  }

  function selectDockTab(next: PanelKey) {
    if (suppressDockClickRef.current) return;
    setPanel(next);
    if (dockCollapsed) setDockCollapsedAndAnchor(false);
  }

  function addAssetToCanvas(asset: { id: string; name: string; kind: string }) {
    const type: NodeType =
      asset.kind === "IMAGE"
        ? "IMAGE"
        : asset.kind === "VIDEO"
          ? "VIDEO"
          : asset.kind === "AUDIO"
            ? "AUDIO"
            : "TEXT";
    addNode(type, undefined, { assetId: asset.id, label: asset.name });
  }

  useEffect(() => {
    if (!dockPos) return;
    const clamped = clampDockPosition(dockPos.left, dockPos.top);
    if (clamped.left !== dockPos.left || clamped.top !== dockPos.top) {
      setDockPos(clamped);
    }
  }, [panel, dockPos, clampDockPosition]);

  useEffect(() => {
    const onResize = () => {
      setDockPos((prev) => {
        if (!prev) return prev;
        const clamped = clampDockPosition(prev.left, prev.top);
        return clamped.left === prev.left && clamped.top === prev.top ? prev : clamped;
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampDockPosition]);

  const selectedNode = selectedId ? nodes.find((n) => n.id === selectedId) : null;

  // 生成节点面板锚定在节点正下方（脚本/剪辑器仍底部停靠）
  const nodePanelPos = (() => {
    if (!selectedNode) return null;
    const t = selectedNode.data.type;
    if (t === "SCRIPT" || t === "EDITOR") return null;
    if (typeof window === "undefined") return null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const nx = selectedNode.position.x * viewport.zoom + viewport.x;
    const ny = selectedNode.position.y * viewport.zoom + viewport.y;
    const panelW = 600;
    const nodeW = 200;
    const nodeH = 140;
    const panelH = 560;
    const gap = 12;
    let left = nx + nodeW / 2 - panelW / 2;
    left = Math.max(gap, Math.min(left, vw - panelW - gap));
    let top = ny + nodeH + gap;
    if (top + panelH > vh - gap) {
      top = ny - panelH - gap;
      if (top < gap) top = gap;
    }
    return { left, top };
  })();

  return (
    <div className="flex h-screen w-screen flex-col bg-ink-50">
      {/* 顶栏 */}
      <div className="flex h-12 items-center justify-between border-b border-ink-200 bg-white px-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => router.push("/projects")}
            className="rounded px-2 py-1 text-sm text-ink-500 hover:bg-ink-50"
            title="返回项目"
          >
            项目
          </button>
          <input
            value={canvasName}
            onChange={(e) => setCanvasName(e.target.value)}
            onBlur={(e) => renameCanvas(e.target.value)}
            className="w-40 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-ink-800 outline-none hover:border-ink-200 focus:border-brand"
          />
          <div className="relative group">
            <button className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-500 hover:bg-ink-50">
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <div className="absolute left-0 top-full z-20 hidden w-44 rounded-lg border border-ink-200 bg-white p-1 shadow-soft group-hover:block">
              {projectCanvases.map((c) => (
                <button
                  key={c.id}
                  onClick={() => router.push(`/canvas/${c.id}`)}
                  className={`block w-full rounded px-3 py-1.5 text-left text-sm ${
                    c.id === canvasId ? "bg-brand-50 text-brand-600" : "text-ink-600 hover:bg-ink-50"
                  }`}
                >
                  {c.name}
                </button>
              ))}
              <button
                onClick={addCanvas}
                className="flex w-full items-center gap-1.5 rounded px-3 py-1.5 text-left text-sm text-ink-500 hover:bg-ink-50"
              >
                <Plus className="h-3.5 w-3.5" /> 新建画布
              </button>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-xs ${saveError ? "text-red-600" : "text-ink-400"}`}>
            {saving ? "保存中…" : saveError ? "保存失败" : "已保存"}
          </span>
          <button onClick={undo} className="rounded p-1.5 text-ink-500 hover:bg-ink-50" title="撤销 Ctrl+Z">
            <Undo2 className="h-4 w-4" />
          </button>
          <button onClick={redo} className="rounded p-1.5 text-ink-500 hover:bg-ink-50" title="重做 Ctrl+Shift+Z">
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              void saveNow();
              setSavePulse(true);
              window.setTimeout(() => setSavePulse(false), 1200);
            }}
            className={`rounded p-1.5 transition ${
              savePulse ? "bg-emerald-50 text-emerald-600" : "text-ink-500 hover:bg-ink-50"
            }`}
            title="保存 Ctrl+S"
          >
            {savePulse ? <Check className="h-4 w-4 animate-pop" /> : <Save className="h-4 w-4" />}
          </button>
          <button
            onClick={() => setLocked((v) => !v)}
            className={`rounded p-1.5 transition ${
              locked ? "bg-brand-50 text-brand-600" : "text-ink-500 hover:bg-ink-50"
            }`}
            title={locked ? "剪辑器已锁定：拖节点不关闭面板" : "锁定剪辑器：拖节点时保持面板打开"}
          >
            {locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
          </button>
          <button
            onClick={() => {
              if (shakeDel) return;
              setShakeDel(true);
              window.setTimeout(() => setShakeDel(false), 200);
              deleteSelected();
            }}
            disabled={!selectedId && !selectedEdgeId}
            className={`rounded p-1.5 disabled:cursor-not-allowed disabled:opacity-40 ${
              shakeDel ? "animate-shake text-red-500" : "text-ink-500 hover:bg-red-50 hover:text-red-600"
            }`}
            title="删除所选节点或连线（Delete）"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <span className="mx-1 h-5 w-px bg-ink-200" />
          <button className="rounded p-1.5 text-ink-500 hover:bg-ink-50" title="超市">
            <ShoppingBag className="h-4 w-4" />
          </button>
          <button className="rounded p-1.5 text-ink-500 hover:bg-ink-50" title="下载">
            <Download className="h-4 w-4" />
          </button>
          <button
            onClick={() => setPublishing(true)}
            className="rounded p-1.5 text-ink-500 hover:bg-ink-50"
            title="发布"
          >
            <Share2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 画布区 */}
      <div
        ref={canvasAreaRef}
        className="relative flex-1"
        onDrop={onDrop}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
      >
        {loaded && (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            onReconnect={onReconnect}
            onNodeClick={onNodeClick}
            onNodeDragStart={onNodeDragStart}
            onNodeDragStop={onNodeDragStop}
            onSelectionChange={onSelectionChange}
            onBeforeDelete={onBeforeDelete}
            onDelete={onDelete}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            proOptions={{ hideAttribution: true }}
            minZoom={0.2}
            maxZoom={2}
            connectionRadius={CONNECTION_SNAP_RADIUS}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} color="#4a443d" />
            <Controls />
          </ReactFlow>
        )}

        {/* 节点输入框 */}
        {selectedNode && selectedNode.data.type === "SCRIPT" ? (
          <ScriptNodePanel
            key={selectedNode.id}
            node={selectedNode}
            nodes={nodes}
            onClose={() => setSelectedId(null)}
            onChange={(patch) => updateNodeData(selectedNode.id, patch)}
            onSyncChildResult={syncChildResult}
            onSpawnChains={spawnShotChains}
            onDelete={() => deleteNode(selectedNode.id)}
          />
        ) : selectedNode && selectedNode.data.type === "EDITOR" ? (
          <EditorNodePanel
            key={selectedNode.id}
            node={selectedNode}
            nodes={nodes}
            edges={edges}
            onClose={() => {
              setSelectedId(null);
              if (dirtyRef.current) void saveNow();
            }}
            onChange={(patch) => updateNodeData(selectedNode.id, patch)}
            onChangeNoUndo={(patch) => updateNodeDataNoUndo(selectedNode.id, patch)}
            saving={saving}
            saveError={saveError}
            onDelete={() => deleteNode(selectedNode.id)}
          />
        ) : selectedNode ? (
          <NodeEditorPanel
            key={selectedNode.id}
            node={selectedNode}
            nodes={nodes}
            edges={edges}
            position={nodePanelPos ?? undefined}
            onClose={() => setSelectedId(null)}
            onChange={(patch) => updateNodeData(selectedNode.id, patch)}
            onUpdateNode={updateNodeData}
            onConnectRef={connectNodeRef}
            onSpawn={(type, data, pos) => addNode(type, pos, data)}
            onDelete={() => deleteNode(selectedNode.id)}
          />
        ) : null}

        <div
          ref={dockRef}
          className="absolute flex flex-col items-center gap-2"
          onDragOver={(e) => e.stopPropagation()}
          onDrop={(e) => e.stopPropagation()}
          style={
            dockPos
              ? { left: dockPos.left, top: dockPos.top }
              : { left: "50%", bottom: 12, transform: "translateX(-50%)" }
          }
        >
          {!dockCollapsed && (
            <div className="w-[min(880px,calc(100vw-24px))] overflow-hidden rounded-2xl border-2 border-ink-200 bg-white shadow-soft-lg">
              <div className="min-h-[260px] max-h-[min(58vh,520px)] overflow-y-auto p-4">
                {panel === "nodes" ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {NODE_PANEL_ITEMS.map(({ type, description, icon: Icon }) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => addNode(type)}
                        className="group flex min-h-[112px] flex-col items-start justify-between gap-2 rounded-xl border border-ink-200 bg-ink-100 p-4 text-left transition hover:border-brand hover:shadow-soft"
                      >
                        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-ink-50 text-ink-400 transition group-hover:text-brand">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span>
                          <span className="block text-sm font-semibold text-ink-700">
                            {NODE_TYPE_LABELS[type]}
                          </span>
                          <span className="mt-1 block text-xs text-ink-400">{description}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : panel === "assets" ? (
                  <AssetsPanel onAdd={addAssetToCanvas} />
                ) : (
                  <LibraryPanel onAdd={addAssetToCanvas} />
                )}
              </div>
            </div>
          )}

          <div
            ref={tabBarRef}
            onPointerDown={onDockPointerDown}
            className="flex cursor-grab touch-none select-none items-center gap-1 rounded-xl border-2 border-ink-200 bg-white p-1.5 shadow-soft active:cursor-grabbing"
          >
            <span className="flex h-9 w-8 shrink-0 items-center justify-center text-ink-400">
              <GripVertical className="h-5 w-5" />
            </span>
            {DOCK_TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => selectDockTab(tab.key)}
                  aria-pressed={panel === tab.key}
                  className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-base font-medium transition sm:px-6 ${
                    panel === tab.key
                      ? "bg-brand text-white"
                      : "text-ink-600 hover:bg-ink-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={toggleDockCollapsed}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-100"
              title={dockCollapsed ? "展开" : "收起"}
            >
              {dockCollapsed ? (
                <ChevronUp className="h-5 w-5" />
              ) : (
                <ChevronDown className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {publishing && (
        <PublishDialog
          canvasId={canvasId}
          defaultTitle={canvasName}
          onClose={() => setPublishing(false)}
          onPublished={() => setPublishing(false)}
        />
      )}
    </div>
  );
}
