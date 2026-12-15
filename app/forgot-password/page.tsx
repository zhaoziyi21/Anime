import Link from "next/link";

export default function ForgotPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-ink-200 bg-white p-8 shadow-soft text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-lg font-semibold text-white">
          漫
        </div>
        <h1 className="text-xl font-semibold text-ink-900">找回密码</h1>
        <p className="mt-4 text-sm text-ink-600">
          本系统未配置邮件服务，暂不支持邮箱自助找回。
          <br />
          请<a href="mailto:admin@example.com" className="text-brand hover:underline">联系管理员</a>在后台手动重置密码。
        </p>
        <Link
          href="/login"
          className="mt-6 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
        >
          返回登录
        </Link>
      </div>
    </div>
  );
}
