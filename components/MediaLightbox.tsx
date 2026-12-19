"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

export type MediaPreviewItem = {
  kind: "IMAGE" | "VIDEO" | "AUDIO" | "TEXT";
  assetId?: string;
  src?: string;
  text?: string;
  title?: string;
};

// 通用大图/播放预览灯箱：图片原图、视频全屏播放、音频大播放器、文本展开。
// 注意：若渲染在带 transform 的容器（如 React Flow 节点）内，请用 createPortal 挂到 body，
// 否则 fixed 定位会被 transform 祖先劫持。
export function MediaLightbox({
  item,
  onClose,
}: {
  item: MediaPreviewItem;
  onClose: () => void;
}) {
  const src = item.src ?? (item.assetId ? `/api/files/${item.assetId}` : undefined);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[90vh] max-w-[92vw] items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute -top-10 right-0 flex items-center gap-1 text-white/80 transition hover:text-white"
          title="关闭"
        >
          <span className="text-sm">关闭</span>
          <X className="h-6 w-6" />
        </button>
        {item.title && (
          <div className="absolute -top-10 left-0 max-w-[60vw] truncate text-sm text-white/90">
            {item.title}
          </div>
        )}
        {item.kind === "IMAGE" && src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={item.title ?? ""}
            className="max-h-[85vh] max-w-[85vw] rounded-lg object-contain"
          />
        )}
        {item.kind === "VIDEO" && src && (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            src={src}
            controls
            autoPlay
            className="max-h-[85vh] max-w-[85vw] rounded-lg"
          />
        )}
        {item.kind === "AUDIO" && src && (
          <div className="rounded-2xl bg-white p-6 shadow-soft">
            <div className="mb-3 truncate text-center text-sm font-medium text-ink-700">
              {item.title || "音频"}
            </div>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <audio
              src={src}
              controls
              autoPlay
              className="w-[420px] max-w-[80vw]"
            />
          </div>
        )}
        {item.kind === "TEXT" && (
          <div className="max-h-[85vh] w-[560px] max-w-[85vw] overflow-y-auto rounded-2xl bg-white p-6 shadow-soft">
            <pre className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-700">
              {item.text ?? ""}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
