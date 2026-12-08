import { Suspense } from "react";
import LoginForm from "./LoginForm";

export const metadata = { title: "Staff login" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-lg">
        <h1 className="text-xl font-bold">Staff sign in</h1>
        <p className="mb-6 text-sm text-slate-500">Cashiers go to the POS. Managers and admins go to the back office.</p>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
