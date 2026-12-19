"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  FolderOpen,
  Pencil,
  Trash2,
  X,
  Copy,
  Image as ImageIcon,
  RotateCcw,
  Archive,
} from "lucide-react";

type Project = {
  id: string;
  name: string;
  description: string;
  coverAssetId: string | null;
  deletedAt: string | null;
  updatedAt: string;
  canvases: { id: string; name: string; updatedAt: string }[];
};

type Asset = { id: string; name: string };

export function ProjectsClient() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [trashMode, setTrashMode] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [renaming, setRenaming] = useState<Project | null>(null);
  const [coverFor, setCoverFor] = useState<Project | null>(null);
  const [coverAssets, setCoverAssets] = useState<Asset[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [folderFilter, setFolderFilter] = useState("");
  const [folders, setFolders] = useState<{ id: string; name: string; _count: { projects: number } }[]>([]);
  const [newFolder, setNewFolder] = useState("");
  const [moveTo, setMoveTo] = useState("");

  const load = useCallback(
    async (trashed: boolean) => {
      setLoading(true);
      const params = new URLSearchParams();
      if (trashed) params.set("trashed", "1");
      else if (folderFilter) params.set("folderId", folderFilter);
      const qs = params.toString();
      const res = await fetch(`/api/projects${qs ? `?${qs}` : ""}`);
      if (res.ok) setProjects((await res.json()).projects);
      setLoading(false);
    },
    [folderFilter],
  );

  const loadFolders = useCallback(async () => {
    const res = await fetch("/api/folders");
    if (res.ok) setFolders((await res.json()).folders);
  }, []);

  useEffect(() => {
    load(trashMode);
  }, [load, trashMode]);

  useEffect(() => {
    loadFolders();
  }, [loadFolders]);

  async function create() {
    if (!newName.trim()) return;
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), description: newDesc.trim() }),
    });
    if (res.ok) {
      setCreating(false);
      setNewName("");
      setNewDesc("");
      const d = await res.json();
      router.push(`/canvas/${d.project.canvases[0].id}`);
    }
  }

  async function doDelete(id: string) {
    if (!confirm("删除该项目？将移入回收站（保留 7 天）。")) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" });
    await load(trashMode);
  }

  async function doRestore(id: string) {
    await fetch(`/api/projects/${id}/restore`, { method: "POST" });
    await load(trashMode);
  }

  async function doPermanent(id: string) {
    if (!confirm("彻底删除？画布内所有内容将无法恢复。")) return;
    await fetch(`/api/projects/${id}/permanent`, { method: "DELETE" });
    await load(trashMode);
  }

  async function doCopy(id: string) {
    const res = await fetch(`/api/projects/${id}/copy`, { method: "POST" });
    if (res.ok) await load(trashMode);
  }

  async function emptyTrash() {
    if (!confirm("清空回收站？所有已删除项目将被彻底删除。")) return;
    await fetch("/api/projects/trash", { method: "DELETE" });
    await load(trashMode);
  }

  async function doRename(id: string, name: string) {
    if (!name.trim()) return;
    await fetch(`/api/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim() }),
    });
    setRenaming(null);
    await load(trashMode);
  }

  function toggleSelect(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function selectAll() {
    setSelected((s) =>
      s.size === projects.length && projects.length > 0
        ? new Set()
        : new Set(projects.map((p) => p.id)),
    );
  }

  async function batchDelete() {
    if (!selected.size) return;
    if (!confirm(`删除所选 ${selected.size} 个项目？将移入回收站（保留 7 天）。`)) return;
    await fetch("/api/projects/batch", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [...selected] }),
    });
    setSelected(new Set());
    await load(trashMode);
  }

  async function createFolder() {
    if (!newFolder.trim()) return;
    await fetch("/api/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newFolder.trim() }),
    });
    setNewFolder("");
    await loadFolders();
  }

  async function deleteFolder(id: string) {
    if (!confirm("删除该文件夹？文件夹内的项目将变为未分组。")) return;
    await fetch(`/api/folders/${id}`, { method: "DELETE" });
    if (folderFilter === id) setFolderFilter("");
    await loadFolders();
  }

  async function moveSelected(folderId: string) {
    const target = folderId === "__none__" ? null : folderId;
    for (const id of selected) {
      await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderId: target }),
      });
    }
    setSelected(new Set());
    setMoveTo("");
    await load(trashMode);
    await loadFolders();
  }

  async function openCover(p: Project) {
    setCoverFor(p);
    const res = await fetch("/api/assets?kind=IMAGE");
    if (res.ok) setCoverAssets((await res.json()).assets ?? []);
  }

  async function setCover(assetId: string | null) {
    if (!coverFor) return;
    await fetch(`/api/projects/${coverFor.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ coverAssetId: assetId }),
    });
    setCoverFor(null);
    await load(trashMode);
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-ink-900">
          {trashMode ? "回收站" : "我的项目"}
        </h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTrashMode((v) => !v)}
            className="flex items-center gap-2 rounded-lg border border-ink-200 px-4 py-2 text-sm text-ink-600 transition hover:bg-ink-50"
          >
            <Archive className="h-4 w-4" />
            {trashMode ? "返回项目" : "回收站"}
          </button>
          {trashMode && projects.length > 0 && (
            <button
              onClick={emptyTrash}
              className="flex items-center gap-2 rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600 transition hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" /> 一键清空
            </button>
          )}
          {!trashMode && (
            <>
              {projects.length > 0 && (
                <button
                  onClick={selectAll}
                  className="rounded-lg border border-ink-200 px-4 py-2 text-sm text-ink-600 transition hover:bg-ink-50"
                >
                  {selected.size === projects.length ? "取消全选" : "全选"}
                </button>
              )}
              {selected.size > 0 && (
                <button
                  onClick={batchDelete}
                  className="flex items-center gap-2 rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600 transition hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" /> 删除所选({selected.size})
                </button>
              )}
              {selected.size > 0 && (
                <div className="flex items-center gap-1">
                  <select
                    value={moveTo}
                    onChange={(e) => setMoveTo(e.target.value)}
                    className="rounded-lg border border-ink-200 px-2 py-2 text-sm text-ink-600"
                  >
                    <option value="">移动到文件夹…</option>
                    <option value="__none__">未分组</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => moveTo && moveSelected(moveTo)}
                    disabled={!moveTo}
                    className="rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-600 hover:bg-ink-50 disabled:opacity-50"
                  >
                    移动
                  </button>
                </div>
              )}
              <button
                onClick={() => setCreating(true)}
                className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
              >
                <Plus className="h-4 w-4" />
                创建项目
              </button>
            </>
          )}
        </div>
      </div>

      {!trashMode && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setFolderFilter("")}
            className={`rounded-full px-3 py-1 text-xs transition ${
              folderFilter === "" ? "bg-brand text-white" : "bg-ink-100 text-ink-600 hover:bg-ink-200"
            }`}
          >
            全部
          </button>
          <button
            onClick={() => setFolderFilter("none")}
            className={`rounded-full px-3 py-1 text-xs transition ${
              folderFilter === "none" ? "bg-brand text-white" : "bg-ink-100 text-ink-600 hover:bg-ink-200"
            }`}
          >
            未分组
          </button>
          {folders.map((f) => (
            <span key={f.id} className="flex items-center gap-0.5">
              <button
                onClick={() => setFolderFilter(f.id)}
                className={`rounded-full px-3 py-1 text-xs transition ${
                  folderFilter === f.id ? "bg-brand text-white" : "bg-ink-100 text-ink-600 hover:bg-ink-200"
                }`}
              >
                {f.name} ({f._count.projects})
              </button>
              <button
                onClick={() => deleteFolder(f.id)}
                className="rounded px-0.5 text-ink-300 hover:text-red-500"
                title="删除文件夹"
              >
                ×
              </button>
            </span>
          ))}
          <div className="ml-2 flex items-center gap-1">
            <input
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createFolder()}
              placeholder="新建文件夹"
              className="w-28 rounded-lg border border-ink-200 px-2 py-1.5 text-xs outline-none focus:border-brand"
            />
            <button
              onClick={createFolder}
              className="rounded-lg border border-ink-200 px-2 py-1.5 text-xs text-ink-600 hover:bg-ink-50"
            >
              新建
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center text-sm text-ink-400">加载中…</div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink-200 bg-white py-20 text-center">
          <p className="font-display text-2xl text-brand/40">
            {trashMode ? "清空啦！" : "开镜！"}
          </p>
          <p className="mt-2 text-sm text-ink-400">
            {trashMode ? "回收站为空" : "还没有项目"}
          </p>
          <p className="mt-1 text-xs text-ink-300">
            {trashMode ? "删除的项目将在此保留 7 天" : "点击右上角「创建项目」开始创作"}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {projects.map((p) => (
            <div
              key={p.id}
              className="group cursor-pointer overflow-hidden rounded-xl border border-ink-200 bg-white shadow-soft transition hover:border-brand"
              onClick={() => !trashMode && p.canvases[0] && router.push(`/canvas/${p.canvases[0].id}`)}
            >
              <div className="relative flex aspect-video items-center justify-center bg-gradient-to-br from-brand-50 to-ink-50">
                {!trashMode && (
                  <input
                    type="checkbox"
                    checked={selected.has(p.id)}
                    onChange={() => toggleSelect(p.id)}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-2 top-2 h-4 w-4 cursor-pointer"
                  />
                )}
                {p.coverAssetId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/files/${p.coverAssetId}`}
                    alt={p.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <FolderOpen className="h-8 w-8 text-brand-300" />
                )}
              </div>
              <div className="p-3">
                <div className="flex items-center justify-between">
                  <span className="truncate text-sm font-medium text-ink-800">{p.name}</span>
                  <div className="flex gap-1 opacity-0 transition group-hover:opacity-100">
                    {trashMode ? (
                      <>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            doRestore(p.id);
                          }}
                          className="rounded p-1 hover:bg-ink-50"
                          title="恢复"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-ink-500" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            doPermanent(p.id);
                          }}
                          className="rounded p-1 hover:bg-red-50 hover:text-red-600"
                          title="彻底删除"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-ink-500" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenaming(p);
                          }}
                          className="rounded p-1 hover:bg-ink-50"
                          title="重命名"
                        >
                          <Pencil className="h-3.5 w-3.5 text-ink-500" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openCover(p);
                          }}
                          className="rounded p-1 hover:bg-ink-50"
                          title="修改封面"
                        >
                          <ImageIcon className="h-3.5 w-3.5 text-ink-500" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            doCopy(p.id);
                          }}
                          className="rounded p-1 hover:bg-ink-50"
                          title="创建副本"
                        >
                          <Copy className="h-3.5 w-3.5 text-ink-500" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            doDelete(p.id);
                          }}
                          className="rounded p-1 hover:bg-red-50 hover:text-red-600"
                          title="删除"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-ink-500" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="mt-0.5 text-xs text-ink-400">
                  {trashMode && p.deletedAt
                    ? `删除于 ${new Date(p.deletedAt).toLocaleDateString()}`
                    : `${p.canvases.length} 个画布 · ${new Date(p.updatedAt).toLocaleDateString()}`}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {creating && (
        <Modal title="创建项目" onClose={() => setCreating(false)}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="项目名称"
            autoFocus
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          />
          <textarea
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="项目描述（可选）"
            rows={3}
            className="mt-3 w-full resize-none rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          />
          <button
            onClick={create}
            className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600"
          >
            创建并进入画布
          </button>
        </Modal>
      )}

      {renaming && (
        <Modal title="重命名项目" onClose={() => setRenaming(null)}>
          <input
            value={renaming.name}
            onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
            autoFocus
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          />
          <button
            onClick={() => doRename(renaming.id, renaming.name)}
            className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600"
          >
            保存
          </button>
        </Modal>
      )}

      {coverFor && (
        <Modal title={`修改封面 · ${coverFor.name}`} onClose={() => setCoverFor(null)}>
          <div className="grid max-h-72 grid-cols-4 gap-2 overflow-y-auto">
            <button
              onClick={() => setCover(null)}
              className="flex aspect-video items-center justify-center rounded-lg border border-ink-200 text-xs text-ink-500 hover:border-brand"
            >
              无封面
            </button>
            {coverAssets.map((a) => (
              <button
                key={a.id}
                onClick={() => setCover(a.id)}
                className="overflow-hidden rounded-lg border border-ink-200 hover:border-brand"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/files/${a.id}`} alt={a.name} className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink-900">{title}</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
