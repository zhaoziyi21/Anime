"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Pencil, X } from "lucide-react";

type CardType = "ROLE" | "SCENE" | "ITEM" | "STYLE" | "VOICE" | "SET";

type SimpleCard = { id: string; name: string; type: CardType; images: { asset: { id: string } }[] };
type Member = { role: string; member: SimpleCard };
type SetCard = {
  id: string;
  name: string;
  setMembers: Member[];
};

const ROLE_LABEL: Record<string, string> = {
  role: "角色",
  item: "物品",
  voice: "音色",
  style: "风格",
  narration: "旁白音色",
};

export function SetCardsClient() {
  const [cards, setCards] = useState<SetCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SetCard | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/cards?type=SET");
    if (res.ok) setCards((await res.json()).cards);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function doDelete(id: string) {
    if (!confirm("删除该设定卡？只删组合，不删成员卡。")) return;
    const res = await fetch(`/api/cards/${id}`, { method: "DELETE" });
    if (res.ok) await load();
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <p className="text-sm text-ink-500">设定卡 · {cards.length} 张</p>
        <button
          onClick={() => setCreating(true)}
          className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
        >
          <Plus className="h-4 w-4" />
          添加设定卡
        </button>
      </div>

      {loading ? (
        <div className="py-20 text-center text-sm text-ink-400">加载中…</div>
      ) : cards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white py-20 text-center">
          <p className="text-sm text-ink-400">暂无设定卡</p>
          <p className="mt-1 text-xs text-ink-300">
            勾选角色卡 / 物品卡 / 音色 / 风格卡组合，一次导入画布
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => {
            const cover = c.setMembers.find((m) => m.role === "role")?.member.images[0];
            return (
              <div
                key={c.id}
                className="group flex items-center gap-3 rounded-xl border border-ink-200 bg-white p-3 shadow-soft"
              >
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink-50">
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/${cover.asset.id}`}
                      alt={c.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-lg text-ink-300">组</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-ink-800">
                    {c.name}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-1 text-[10px] text-ink-400">
                    {Object.entries(
                      c.setMembers.reduce<Record<string, number>>((acc, m) => {
                        acc[m.role] = (acc[m.role] ?? 0) + 1;
                        return acc;
                      }, {}),
                    ).map(([role, n]) => (
                      <span key={role} className="rounded bg-ink-100 px-1.5 py-0.5">
                        {ROLE_LABEL[role]}×{n}
                      </span>
                    ))}
                  </div>
                </div>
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
            );
          })}
        </div>
      )}

      {(creating || editing) && (
        <SetCardModal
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

function SetCardModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: SetCard | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [roleIds, setRoleIds] = useState<string[]>(
    initial?.setMembers.filter((m) => m.role === "role").map((m) => m.member.id) ?? [],
  );
  const [itemIds, setItemIds] = useState<string[]>(
    initial?.setMembers.filter((m) => m.role === "item").map((m) => m.member.id) ?? [],
  );
  const [voiceId, setVoiceId] = useState<string>(
    initial?.setMembers.find((m) => m.role === "voice")?.member.id ?? "",
  );
  const [narrationId, setNarrationId] = useState<string>(
    initial?.setMembers.find((m) => m.role === "narration")?.member.id ?? "",
  );
  const [styleId, setStyleId] = useState<string>(
    initial?.setMembers.find((m) => m.role === "style")?.member.id ?? "",
  );

  const [pool, setPool] = useState<Record<string, SimpleCard[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all(
      ["ROLE", "ITEM", "VOICE", "STYLE"].map(async (t) => {
        const res = await fetch(`/api/cards?type=${t}`);
        const d = await res.json();
        return [t, d.cards ?? []] as const;
      }),
    ).then((entries) => {
      setPool(Object.fromEntries(entries));
    });
  }, []);

  function toggle(setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) {
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const members = [
        ...roleIds.map((id) => ({ memberId: id, role: "role" })),
        ...itemIds.map((id) => ({ memberId: id, role: "item" })),
        ...(voiceId ? [{ memberId: voiceId, role: "voice" }] : []),
        ...(narrationId ? [{ memberId: narrationId, role: "narration" }] : []),
        ...(styleId ? [{ memberId: styleId, role: "style" }] : []),
      ];
      const payload = { name: name.trim() || "未命名设定卡", data: {}, members };
      const res = initial
        ? await fetch(`/api/cards/${initial.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/cards", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...payload, type: "SET" }),
          });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "保存失败");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  const roleCards = pool.ROLE ?? [];
  const itemCards = pool.ITEM ?? [];
  const voiceCards = pool.VOICE ?? [];
  const styleCards = pool.STYLE ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink-900">
            {initial ? "编辑" : "添加"}设定卡
          </h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div>
          <div className="mb-1.5 text-sm font-medium text-ink-700">名称</div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="为空时自动命名"
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          />
        </div>

        <MultiSection
          title="角色卡（多选）"
          cards={roleCards}
          selected={roleIds}
          onToggle={(id) => toggle(setRoleIds, id)}
        />
        <MultiSection
          title="物品卡（多选）"
          cards={itemCards}
          selected={itemIds}
          onToggle={(id) => toggle(setItemIds, id)}
        />
        <SingleSection
          title="音色"
          cards={voiceCards}
          value={voiceId}
          onChange={setVoiceId}
        />
        <SingleSection
          title="旁白音色（可选）"
          cards={voiceCards}
          value={narrationId}
          onChange={setNarrationId}
        />
        <SingleSection
          title="风格卡（可选，0~1）"
          cards={styleCards}
          value={styleId}
          onChange={setStyleId}
        />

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

function MultiSection({
  title,
  cards,
  selected,
  onToggle,
}: {
  title: string;
  cards: SimpleCard[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div className="mt-4">
      <div className="mb-1.5 text-sm font-medium text-ink-700">
        {title} <span className="text-ink-400">({selected.length} 已选)</span>
      </div>
      {cards.length === 0 ? (
        <div className="rounded-lg border border-dashed border-ink-200 px-3 py-2 text-xs text-ink-400">
          暂无
        </div>
      ) : (
        <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
          {cards.map((c) => (
            <button
              key={c.id}
              onClick={() => onToggle(c.id)}
              className={`rounded-full px-2.5 py-1 text-xs transition ${
                selected.includes(c.id)
                  ? "bg-brand text-white"
                  : "bg-ink-100 text-ink-600 hover:bg-ink-200"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SingleSection({
  title,
  cards,
  value,
  onChange,
}: {
  title: string;
  cards: SimpleCard[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="mt-4">
      <div className="mb-1.5 text-sm font-medium text-ink-700">{title}</div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
      >
        <option value="">（不选择）</option>
        {cards.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
