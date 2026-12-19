import { RegisterForm } from "@/components/auth/RegisterForm";
import { ParticleField } from "@/components/ParticleField";

export default function RegisterPage() {
  return (
    <div className="relative flex min-h-screen">
      <ParticleField />

      <div className="relative z-10 hidden w-1/2 flex-col justify-center overflow-hidden p-12 lg:flex">
        <div className="halftone-bg pointer-events-none absolute inset-0" />
        <div className="relative">
          <h1 className="font-display text-5xl font-bold leading-tight text-ink-900">
            开始你的
            <br />
            <span className="text-brand">第一格分镜</span>
          </h1>
          <p className="mt-5 max-w-md text-sm text-ink-400">
            注册账号即可创建项目、编排画布、逐镜生成并发布作品。
          </p>
          <div className="mt-10 font-display text-7xl text-brand/30">カッ！</div>
        </div>
      </div>

      <div className="relative z-10 flex flex-1 items-center justify-center p-6">
        <RegisterForm />
      </div>
    </div>
  );
}
