import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Suspense fallback={<div className="text-sm text-ink-400">加载中…</div>}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
