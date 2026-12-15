"use client";

import { useEffect, useState } from "react";
import { Image as ImageIcon, Video, AudioLines, FileText } from "lucide-react";

type Asset = { id: string; name: string; kind: "IMAGE" | "VIDEO" | "AUDIO" | "TEXT" };

const KIND_ICON = {
  IMAGE: ImageIcon,
  VIDEO: Video,
  AUDIO: AudioLines,
  TEXT: FileText,
};

export function AssetsPanel({
  onAdd,
}: {
  onAdd: (asset: { id: string; name: string; kind: string }) => void;
}) {
  const [assets, setAssets] = useState<Asset[]>([]);

  useEffect(() => {
    fetch("/api/assets")
      .then((r) => r.json())
      .then((d) => setAssets(d.assets ?? []));
  }, []);

  if (assets.length === 0) {
    return (
      <div className="py-6 text-center text-xs text-ink-400">
        暂无散素材，先到「资产」页上传
      </div>
    );
  }

  return (
    <div className="grid max-h-56 grid-cols-4 gap-2 overflow-y-auto">
      {assets.map((a) => {
        const Icon = KIND_ICON[a.kind];
        return (
          <button
            key={a.id}
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData(
                "application/anime-asset",
                JSON.stringify({ id: a.id, name: a.name, kind: a.kind }),
              )
            }
            onClick={() => onAdd({ id: a.id, name: a.name, kind: a.kind })}
            className="flex flex-col items-center gap-1 rounded-lg border border-ink-200 p-2 text-center transition hover:border-brand"
            title="拖拽到画布或点击添加"
          >
            {a.kind === "IMAGE" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${a.id}`}
                alt={a.name}
                className="h-12 w-12 rounded object-cover"
              />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded bg-ink-50">
                <Icon className="h-5 w-5 text-ink-400" />
              </span>
            )}
            <span className="w-full truncate text-[10px] text-ink-500">{a.name}</span>
          </button>
        );
      })}
    </div>
  );
}
