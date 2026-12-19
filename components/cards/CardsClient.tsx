"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Trash2,
  Pencil,
  X,
  Upload,
  ImagePlus,
  Mic,
} from "lucide-react";
import { CARD_TYPE_LABELS, defaultData } from "@/lib/cards";

type CardType = "ROLE" | "SCENE" | "ITEM" | "STYLE" | "VOICE" | "SET";

type CardImage = {
  order: number;
  asset: { id: string; name: string; kind: string };
};
type Card = {
  id: string;
  type: CardType;
  name: string;
  data: Record<string, any>;
  images: CardImage[];
};

type Media = { assetId: string; name: string; kind: string };

export function CardsClient({ type }: { type: CardType }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Card | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/cards?type=${type}`);
    if (res.ok) {
      const data = await res.json();
      setCards(data.cards);
    }
    setLoading(false);
  }, [type]);

  useEffect(() => {
    load();
  }, [load]);

  async function doDelete(id: string) {
    if (!confirm("删除该卡？")) return;
    const res = await fetch(`/api/cards/${id}`, { method: "DELETE" });
    if (res.ok) await load();
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <p className="text-sm text-ink-500">
          {CARD_TYPE_LABELS[type]} · {cards.length} 张
        </p>
        <button
          onClick={() => setCreating(true)}
          className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
        >
          <Plus className="h-4 w-4" />
          新建{CARD_TYPE_LABELS[type]}
        </button>
      </div>

      {loading ? (
        <div className="py-20 text-center text-sm text-ink-400">加载中…</div>
      ) : cards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink-200 bg-white py-20 text-center">
          <p className="font-display text-2xl text-brand/40">空空如也！</p>
          <p className="mt-2 text-sm text-ink-400">暂无{CARD_TYPE_LABELS[type]}</p>
          <p className="mt-1 text-xs text-ink-300">
            空卡可保存，但需填好内容后才能在画布使用
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {cards.map((c) => (
            <div
              key={c.id}
              className="group overflow-hidden rounded-xl border border-ink-200 bg-white shadow-soft"
            >
              <div className="flex aspect-square items-center justify-center bg-ink-50">
                {c.images[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/files/${c.images[0].asset.id}`}
                    alt={c.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-3xl text-ink-300">
                    {CARD_TYPE_LABELS[c.type].slice(0, 1)}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between p-3">
                <span className="truncate text-sm font-medium text-ink-800">
                  {c.name}
                </span>
                <div className="flex gap-1 opacity-0 transition group-hover:opacity-100">
                  <button
                    onClick={() => setEditing(c)}
                    className="rounded p-1 hover:bg-ink-50"
                    title="编辑"
                  >
                    <Pencil className="h-3.5 w-3.5 text-ink-500" />
                  </button>
                  <button
                    onClick={() => doDelete(c.id)}
                    className="rounded p-1 hover:bg-red-50 hover:text-red-600"
                    title="删除"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-ink-500" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {(creating || editing) && (
        <CardFormModal
          type={type}
          initial={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function CardFormModal({
  type,
  initial,
  onClose,
  onSaved,
}: {
  type: CardType;
  initial: Card | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [data, setData] = useState<Record<string, any>>(
    initial?.data ?? defaultData(type),
  );
  const [images, setImages] = useState<Media[]>(
    initial?.images.map((i) => ({
      assetId: i.asset.id,
      name: i.asset.name,
      kind: i.asset.kind,
    })) ?? [],
  );
  const [voiceCards, setVoiceCards] = useState<Card[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (type === "ROLE") {
      fetch("/api/cards?type=VOICE")
        .then((r) => r.json())
        .then((d) => setVoiceCards(d.cards ?? []));
    }
  }, [type]);

  async function uploadFiles(files: File[]): Promise<Media[]> {
    const out: Media[] = [];
    for (const file of files) {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/cards/media", { method: "POST", body: fd });
      if (!res.ok) throw new Error("媒体上传失败");
      out.push(await res.json());
    }
    return out;
  }

  async function onPickImages(files: File[]) {
    try {
      const media = await uploadFiles(files);
      setImages((prev) => [...prev, ...media].slice(0, 5));
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败");
    }
  }

  async function onPickRecording(file: File) {
    try {
      const [media] = await uploadFiles([file]);
      setData((d) => ({ ...d, recordingAssetId: media.assetId }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败");
    }
  }

  function set(key: string, value: any) {
    setData((d) => ({ ...d, [key]: value }));
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const payload = {
        name: name.trim() || "未命名",
        data,
        imageAssetIds: images.map((i) => i.assetId),
      };
      const res = initial
        ? await fetch(`/api/cards/${initial.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/cards", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...payload, type }),
          });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "保存失败");
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink-900">
            {initial ? "编辑" : "新建"}
            {CARD_TYPE_LABELS[type]}
          </h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <Field label="名称">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="为空时自动命名"
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          />
        </Field>

        {type !== "VOICE" && type !== "SET" && (
          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-sm font-medium text-ink-700">
                参考图（{images.length}/5，首张为主参考图）
              </span>
              <label className="flex cursor-pointer items-center gap-1 text-xs text-brand hover:underline">
                <ImagePlus className="h-3.5 w-3.5" /> 上传
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) =>
                    e.target.files &&
                    onPickImages(Array.from(e.target.files).slice(0, 5))
                  }
                />
              </label>
            </div>
            <div className="flex gap-2">
              {images.map((img, i) => (
                <div key={i} className="relative h-16 w-16 overflow-hidden rounded-lg border border-ink-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/files/${img.assetId}`}
                    className="h-full w-full object-cover"
                    alt={img.name}
                  />
                  <button
                    onClick={() =>
                      setImages((prev) => prev.filter((_, j) => j !== i))
                    }
                    className="absolute right-0 top-0 rounded-bl bg-black/50 p-0.5 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {type === "ROLE" && (
          <>
            <Field label="角色设定">
              <TextArea
                value={data.characterSetting ?? ""}
                onChange={(v) => set("characterSetting", v)}
                placeholder="外貌、性格、背景…"
              />
            </Field>
            <Field label="台词语气">
              <TextArea
                value={data.dialogueTone ?? ""}
                onChange={(v) => set("dialogueTone", v)}
                placeholder="说话风格，用于对白与 TTS 情绪"
              />
            </Field>
            <Field label="音色">
              <select
                value={data.voiceId ?? ""}
                onChange={(e) => set("voiceId", e.target.value || null)}
                className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
              >
                <option value="">（不指定）</option>
                {voiceCards.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="自定义提示词（固定生成约束）">
              <TextArea
                value={data.customPrompt ?? ""}
                onChange={(v) => set("customPrompt", v)}
                placeholder="该角色的固定生成约束"
              />
            </Field>
          </>
        )}

        {type === "SCENE" && (
          <>
            <Field label="场景描述（这是什么地方）">
              <TextArea
                value={data.sceneDescription ?? ""}
                onChange={(v) => set("sceneDescription", v)}
              />
            </Field>
            <Field label="场景细节（可入画固定元素）">
              <TextArea
                value={data.sceneDetails ?? ""}
                onChange={(v) => set("sceneDetails", v)}
                placeholder="门 / 窗 / 招牌 / 陈设…"
              />
            </Field>
            <Field label="场景类型">
              <input
                value={data.sceneType ?? ""}
                onChange={(e) => set("sceneType", e.target.value)}
                placeholder="室内 / 室外 / 虚构 / 回忆…"
                className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
              />
            </Field>
          </>
        )}

        {type === "ITEM" && (
          <Field label="描述">
            <TextArea
              value={data.description ?? ""}
              onChange={(v) => set("description", v)}
              placeholder="物品外观、用途…"
            />
          </Field>
        )}

        {type === "STYLE" && (
          <>
            <Field label="风格描述（整体画风）">
              <TextArea
                value={data.styleDescription ?? ""}
                onChange={(v) => set("styleDescription", v)}
                placeholder="线条、上色、质感、参考作品…"
              />
            </Field>
            <Field label="自定义提示词（可选）">
              <TextArea
                value={data.customPrompt ?? ""}
                onChange={(v) => set("customPrompt", v)}
              />
            </Field>
          </>
        )}

        {type === "VOICE" && (
          <>
            <Field label="音色描述">
              <TextArea
                value={data.voiceDescription ?? ""}
                onChange={(v) => set("voiceDescription", v)}
                placeholder="年龄、性别、音质、情绪…"
              />
            </Field>
            <Field label="录音（可选，用于音色复刻）">
              <div className="flex items-center gap-3">
                {data.recordingAssetId ? (
                  <span className="flex items-center gap-1.5 text-sm text-ink-600">
                    <Mic className="h-4 w-4 text-brand" />
                    {data.recordingAssetId.slice(0, 8)}…
                    <button
                      onClick={() => set("recordingAssetId", null)}
                      className="text-xs text-red-500 hover:underline"
                    >
                      移除
                    </button>
                  </span>
                ) : (
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink-200 px-3 py-1.5 text-sm text-ink-600 hover:bg-ink-50">
                    <Upload className="h-4 w-4" /> 上传录音
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) =>
                        e.target.files && onPickRecording(e.target.files[0])
                      }
                    />
                  </label>
                )}
              </div>
            </Field>
            <Field label="提示词（可选，生成音色）">
              <TextArea
                value={data.prompt ?? ""}
                onChange={(v) => set("prompt", v)}
                placeholder="无录音时，可让 AI 按提示词生成音色"
              />
            </Field>
          </>
        )}

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
            {error}
          </div>
        )}

        <div className="mt-5 flex gap-2">
          <button
            onClick={save}
            disabled={busy}
            className="flex-1 rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
          >
            {busy ? "保存中…" : "保存"}
          </button>
          <button
            onClick={onClose}
            className="rounded-lg border border-ink-200 px-4 py-2.5 text-sm text-ink-600 hover:bg-ink-50"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-4">
      <div className="mb-1.5 text-sm font-medium text-ink-700">{label}</div>
      {children}
    </div>
  );
}

function TextArea({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={3}
      className="w-full resize-y rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
    />
  );
}
