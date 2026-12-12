import { useState } from "react";
import { api } from "../api";
import { saveAccount, type Account } from "../storage";
import { Button, Field, inputClass } from "../ui";

export function AccountForm({ onReady }: { onReady: (account: Account) => void }) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setError("");
        const normalized = email.trim().toLowerCase();
        if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) {
          setError("enter a valid email address");
          return;
        }
        if (mode === "register" && (password.length < 8 || password.length > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
          setError("use at least 8 characters with a letter and a digit");
          return;
        }
        if (mode === "register" && !displayName.trim()) {
          setError("Enter a name.");
          return;
        }
        setPending(true);
        const action =
          mode === "register" ? api.register(normalized, password, displayName) : api.login(normalized, password);
        void action
          .then((result) => {
            const account: Account = {
              id: result.user.id,
              email: result.user.email,
              displayName: result.user.display_name,
              token: result.token,
            };
            saveAccount(account);
            onReady(account);
          })
          .catch((caught: unknown) => {
            setError(caught instanceof Error ? caught.message : "Could not sign in.");
          })
          .finally(() => setPending(false));
      }}
    >
      <div className="flex gap-2 text-sm">
        <button type="button" className={`rounded-lg px-2 py-1 ${mode === "register" ? "bg-elevated text-text" : "text-muted"}`} onClick={() => setMode("register")}>
          Register
        </button>
        <button type="button" className={`rounded-lg px-2 py-1 ${mode === "login" ? "bg-elevated text-text" : "text-muted"}`} onClick={() => setMode("login")}>
          Log in
        </button>
      </div>
      {mode === "register" ? (
        <Field label="Name">
          <input className={inputClass} value={displayName} maxLength={40} onChange={(event) => setDisplayName(event.target.value)} />
        </Field>
      ) : null}
      <Field label="Email">
        <input className={inputClass} type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
      </Field>
      <Field label="Password" hint="At least 8 characters, with a letter and a digit.">
        <input className={inputClass} type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Please wait…" : mode === "register" ? "Create account" : "Log in"}
      </Button>
    </form>
  );
}
