import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { PlazaClient } from "@/components/works/PlazaClient";

export default async function Home() {
  const session = await getSession();
  if (session) redirect("/home");

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="flex h-14 items-center justify-between border-b border-ink-200 bg-white px-6">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-sm font-semibold text-white">
            漫
          </div>
          <span className="text-sm font-semibold text-ink-900">Anime AI</span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="rounded-lg border border-ink-200 px-4 py-1.5 text-sm text-ink-600 transition hover:bg-ink-50"
          >
            登录
          </Link>
          <Link
            href="/register"
            className="rounded-lg bg-brand px-4 py-1.5 text-sm font-medium text-white transition hover:bg-brand-600"
          >
            注册
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-6">
        <PlazaClient />
      </main>
    </div>
  );
}
