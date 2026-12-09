import { Suspense } from "react";
import LoginForm from "./LoginForm";

export const metadata = { title: "Staff sign in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper p-4 sm:p-6">
      <div className="w-full max-w-sm rounded-panel border border-line bg-card p-6 sm:p-8">
        <h1 className="font-display text-2xl text-ink">Staff sign in</h1>
        <p className="mb-6 mt-1 text-sm text-muted">
          Cashiers start at the POS. Managers and admins start in the back office. Cashiers can open the back office for the modules their role allows.
        </p>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
