import Link from "next/link";

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-2xl border border-ink-200 bg-white p-6 shadow-soft">
        <h1 className="text-lg font-semibold text-ink-900">关于</h1>
        <p className="mt-1 text-sm text-ink-500">Anime AI · AI 漫剧制作系统</p>
      </div>

      <section className="rounded-2xl border border-ink-200 bg-white p-6 shadow-soft">
        <h2 className="text-base font-semibold text-ink-900">用户协议</h2>
        <div className="mt-3 space-y-2 text-sm text-ink-600">
          <p>本系统为商业多用户产品。用户对本人创作内容负责并拥有相应权利。</p>
          <p>用户须遵守模型厂商条款与适用法律，不得生成违法、侵权内容。</p>
          <p>使用本系统即视为同意本协议；平台保留对违规内容采取必要措施的权利。</p>
        </div>
      </section>

      <section className="rounded-2xl border border-ink-200 bg-white p-6 shadow-soft">
        <h2 className="text-base font-semibold text-ink-900">隐私政策</h2>
        <div className="mt-3 space-y-2 text-sm text-ink-600">
          <p>仅收集运行所需的最小数据（登录凭证、生成记录、余额、公开作品）。</p>
          <p>不向第三方出售个人信息。</p>
          <p>API key 仅存于服务端 <code className="rounded bg-ink-100 px-1">.env</code>，不进入前端。</p>
        </div>
      </section>

      <section className="rounded-2xl border border-ink-200 bg-white p-6 shadow-soft">
        <h2 className="text-base font-semibold text-ink-900">退款规则</h2>
        <div className="mt-3 space-y-2 text-sm text-ink-600">
          <p>充值余额不可提现。</p>
          <p>生成失败不扣费、自动返还。</p>
          <p>已成功生成的产物不支持退款。</p>
        </div>
      </section>

      <Link href="/profile" className="inline-block text-sm text-brand hover:underline">
        ← 返回个人中心
      </Link>
    </div>
  );
}
