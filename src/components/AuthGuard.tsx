"use client";

import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";

/**
 * Login do dono/cozinha (Supabase Auth e-mail + senha).
 * Sem sessão, admin e KDS mostram só esta tela. O primeiro usuário que
 * entrar reivindica a loja como dono (RPC claim_store); depois disso,
 * quem não é membro não acessa.
 * No modo demo local (sem Supabase), libera direto.
 */
export default function AuthGuard({
  storeSlug,
  area,
  children,
}: {
  storeSlug: string;
  area: string;
  children: ReactNode;
}) {
  const [state, setState] = useState<"loading" | "login" | "denied" | "ok">(
    supabase ? "loading" : "ok"
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function verifyMembership() {
    if (!supabase) return setState("ok");
    const { data } = await supabase.rpc("claim_store", { p_slug: storeSlug });
    if (data?.claimed || data?.member) setState("ok");
    else setState("denied");
  }

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) await verifyMembership();
      else setState("login");
    });
    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session) await verifyMembership();
      else setState("login");
    });
    return () => listener.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeSlug]);

  async function submit() {
    if (!supabase || busy) return;
    if (!email.includes("@") || password.length < 6) {
      setError("Digite um e-mail válido e uma senha com pelo menos 6 caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setNotice(
            "Conta criada! Confirme o e-mail que enviamos e depois faça login aqui."
          );
          setMode("login");
          return;
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) throw signInError;
      }
      await verifyMembership();
    } catch {
      setError(
        mode === "signup"
          ? "Não consegui criar a conta. O e-mail já pode estar cadastrado — tente entrar."
          : "E-mail ou senha incorretos. Confira e tente de novo."
      );
    } finally {
      setBusy(false);
    }
  }

  if (state === "ok") return <>{children}</>;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-ink px-4 py-10 text-white">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-panel p-8">
        <div className="text-center">
          <span className="inline-flex h-16 w-16 items-center justify-center rounded-3xl bg-brand text-4xl">
            🔐
          </span>
          <h1 className="mt-4 text-3xl font-black">{area}</h1>
          <p className="mt-1 font-bold text-slate-400">
            Acesso restrito ao dono e à equipe da loja
          </p>
        </div>

        {state === "loading" && (
          <p className="mt-8 animate-pulse text-center font-bold text-slate-300">
            Conferindo sua sessão...
          </p>
        )}

        {state === "denied" && (
          <div className="mt-8 text-center">
            <p className="rounded-2xl bg-red-500/15 px-4 py-3 font-bold text-red-300">
              Sua conta não é membro desta loja. Peça o acesso ao proprietário.
            </p>
            <button
              type="button"
              onClick={() => supabase?.auth.signOut()}
              className="mt-4 min-h-12 rounded-2xl border border-white/20 px-6 font-black active:scale-[0.98]"
            >
              Sair e trocar de conta
            </button>
          </div>
        )}

        {state === "login" && (
          <div className="mt-8 space-y-4">
            {notice && (
              <p className="rounded-2xl bg-emerald-500/15 px-4 py-3 font-bold text-emerald-300">
                {notice}
              </p>
            )}
            {error && (
              <p className="rounded-2xl bg-red-500/15 px-4 py-3 font-bold text-red-300">
                {error}
              </p>
            )}
            <label className="block">
              <span className="mb-1 block font-black">E-mail</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="dono@seutrailer.com.br"
                className="min-h-14 w-full rounded-2xl border border-white/15 bg-ink px-4 text-lg font-bold outline-none focus:border-brand"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-black">Senha</span>
              <input
                type="password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && submit()}
                placeholder="••••••••"
                className="min-h-14 w-full rounded-2xl border border-white/15 bg-ink px-4 text-lg font-bold outline-none focus:border-brand"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={submit}
              className="min-h-16 w-full rounded-2xl bg-brand text-xl font-black text-neutral-950 active:scale-[0.98] disabled:opacity-60"
            >
              {busy
                ? "Aguarde..."
                : mode === "signup"
                  ? "Criar conta do dono"
                  : "Entrar"}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "signup" : "login");
                setError("");
              }}
              className="min-h-12 w-full rounded-2xl border border-white/20 font-black active:scale-[0.98]"
            >
              {mode === "login"
                ? "Primeiro acesso? Criar conta do dono"
                : "Já tenho conta — entrar"}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
