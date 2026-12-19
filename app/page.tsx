import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { PlazaClient } from "@/components/works/PlazaClient";
import { ParticleField } from "@/components/ParticleField";

export default async function Home() {
  const session = await getSession();
  if (session) redirect("/home");

  return (
    <div className="relative min-h-screen">
      <ParticleField />
      <header className="relative z-10 flex h-14 items-center justify-between border-b-2 border-ink-200 bg-white px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-base font-bold text-white shadow-soft">
            漫
          </div>
          <span className="font-display text-base font-semibold tracking-wide text-ink-900">
            Anime AI
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="btn-elastic rounded-lg border-2 border-ink-200 px-4 py-1.5 text-sm text-ink-600 transition hover:bg-ink-50"
          >
            登录
          </Link>
          <Link
            href="/register"
            className="btn-elastic rounded-lg bg-brand px-4 py-1.5 text-sm font-medium text-white shadow-soft transition hover:bg-brand-600"
          >
            注册
          </Link>
        </div>
      </header>
      <main className="relative z-10 mx-auto max-w-5xl p-6">
        <PlazaClient />
      </main>
    </div>
  );
}
