"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { createClient } from "@/lib/supabase/client";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") === "not-admin" ? "That account is not an admin." : null,
  );

  // Admin accounts are made from a normal app account, never from this page (see README).
  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (error) setError(error.message);
    else {
      router.replace("/applications");
      router.refresh();
    }
  }

  return (
    <form
      onSubmit={signIn}
      className="mx-auto mt-24 flex w-full max-w-sm flex-col gap-4 rounded-xl border border-neutral-200 bg-white p-6"
    >
      <h1 className="text-2xl font-bold">Scoopr Admin</h1>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Email
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-md border border-neutral-300 px-3 py-2 text-base"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Password
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-md border border-neutral-300 px-3 py-2 text-base"
        />
      </label>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <button
        disabled={busy}
        className="rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        Sign in
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
