import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";
import { ParticleField } from "@/components/ParticleField";

export default function LoginPage() {
  return (
    <div className="relative flex min-h-screen">
      <ParticleField />

      {/* 左品牌区 */}
      <div className="relative z-10 hidden w-1/2 flex-col justify-center overflow-hidden p-12 lg:flex">
        <div className="halftone-bg pointer-events-none absolute inset-0" />
        <div className="relative">
          <h1 className="font-display text-5xl font-bold leading-tight text-ink-900">
            把灵感做成
            <br />
            <span className="text-brand">一部漫剧</span>
          </h1>
          <p className="mt-5 max-w-md text-sm text-ink-400">
            Anime AI · AI 漫剧制作系统：脚本 → 分镜 → 逐镜生成 → ffmpeg 导出成片。
          </p>
          <div className="mt-10 font-display text-7xl text-brand/30">ドン！</div>
        </div>
      </div>

      {/* 右表单区 */}
      <div className="relative z-10 flex flex-1 items-center justify-center p-6">
        <Suspense fallback={<div className="text-sm text-ink-400">加载中…</div>}>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
