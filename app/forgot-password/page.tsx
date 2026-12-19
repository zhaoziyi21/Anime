import Link from "next/link";
import { ParticleField } from "@/components/ParticleField";

export default function ForgotPasswordPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center p-6">
      <ParticleField />
      <div className="relative z-10 w-full max-w-sm rounded-2xl border-2 border-ink-200 bg-white p-8 text-center shadow-soft">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-lg font-semibold text-white shadow-soft">
          漫
        </div>
        <h1 className="font-display text-xl font-semibold text-ink-900">找回密码</h1>
        <p className="mt-4 text-sm text-ink-500">
          本系统未配置邮件服务，暂不支持邮箱自助找回。
          <br />
          请
          <a href="mailto:admin@example.com" className="text-brand hover:underline">
            联系管理员
          </a>
          在后台手动重置密码。
        </p>
        <Link
          href="/login"
          className="btn-elastic mt-6 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-soft transition hover:bg-brand-600"
        >
          返回登录
        </Link>
      </div>
    </div>
  );
}
