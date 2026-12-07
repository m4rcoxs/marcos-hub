import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { hideSplash } from "../lib/splash";

export function Login() {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: api.login,
    onSuccess: () => qc.invalidateQueries(),
  });
  useEffect(hideSplash, []);

  return (
    <div className="grid min-h-dvh place-items-center px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (password) login.mutate(password);
        }}
        className="w-full max-w-xs text-center"
      >
        <img src="/icons/icon-192.png" alt="" className="mx-auto mb-5 size-20 rounded-[22px] shadow-lg shadow-black/10" />
        <h1 className="text-[28px] font-bold tracking-tight text-ink">Marcos HUB</h1>
        <p className="mb-6 mt-1 text-[15px] text-muted">Introduce tu contraseña para entrar.</p>

        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Contraseña"
          aria-label="Contraseña"
          className="w-full rounded-xl bg-surface px-4 py-3 text-[17px] text-ink outline-none ring-1 ring-line transition placeholder:text-muted focus:ring-2 focus:ring-accent"
        />
        {login.isError && <p className="mt-2 text-[13px] text-danger">{(login.error as Error).message}</p>}

        <button
          type="submit"
          disabled={!password || login.isPending}
          className="mt-4 w-full rounded-xl bg-accent py-3 text-[17px] font-semibold text-white transition active:opacity-70 disabled:opacity-40"
        >
          {login.isPending ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </div>
  );
}
