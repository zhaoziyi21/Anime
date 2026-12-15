"use client";

import { useEffect, useState } from "react";
import {
  Download,
  Plus,
  Image as ImageIcon,
  Video,
  AudioLines,
} from "lucide-react";

type Template = {
  name: string;
  path: string;
  url: string;
  kind: "image" | "video" | "audio";
};

export function LibraryPanel({
  onAdd,
}: {
  onAdd: (asset: { id: string; name: string; kind: string }) => void;
}) {
  const [templates, setTemplates] = useState<Template[]>([]);

  useEffect(() => {
    fetch("/api/templates")
      .then((r) => r.json())
      .then((d) => setTemplates(d.templates ?? []));
  }, []);

  async function importToCanvas(t: Template) {
    const res = await fetch("/api/templates/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: t.path }),
    });
    if (res.ok) {
      const d = await res.json();
      onAdd({ id: d.asset.id, name: d.asset.name, kind: d.asset.kind });
    }
  }

  if (templates.length === 0) {
    return (
      <div className="py-6 text-center text-xs text-ink-400">
        官方素材库为空，开发者将模板放入 public/templates 后即可引用/下载
      </div>
    );
  }

  return (
    <div className="grid max-h-56 grid-cols-4 gap-2 overflow-y-auto">
      {templates.map((t) => {
        const Icon = t.kind === "image" ? ImageIcon : t.kind === "video" ? Video : AudioLines;
        return (
          <div
            key={t.path}
            className="flex flex-col items-center gap-1 rounded-lg border border-ink-200 p-2 text-center"
          >
            {t.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.url} alt={t.name} className="h-12 w-12 rounded object-cover" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded bg-ink-50">
                <Icon className="h-5 w-5 text-ink-400" />
              </span>
            )}
            <span className="w-full truncate text-[10px] text-ink-500">{t.name}</span>
            <div className="flex gap-1">
              <button
                onClick={() => importToCanvas(t)}
                className="rounded p-1 hover:bg-ink-50"
                title="引用到画布"
              >
                <Plus className="h-3 w-3 text-ink-500" />
              </button>
              <a
                href={t.url}
                download
                className="rounded p-1 hover:bg-ink-50"
                title="下载"
              >
                <Download className="h-3 w-3 text-ink-500" />
              </a>
            </div>
          </div>
        );
      })}
    </div>
  );
}
