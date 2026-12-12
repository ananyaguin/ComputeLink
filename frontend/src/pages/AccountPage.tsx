import { useState } from "react";
import { api } from "../api";
import { clearAccount, loadAccount, type Account } from "../storage";
import { Button, Mark } from "../ui";
import { AccountForm } from "./AccountForm";

export function AccountPage() {
  const [account, setAccount] = useState<Account | null>(() => loadAccount());
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-10">
      <div className="mb-6 flex items-center gap-3">
        <Mark />
        <div>
          <h1 className="text-xl font-semibold">ComputeLink</h1>
          <p className="text-xs text-muted">Owner and contributor accounts</p>
        </div>
      </div>
      <div className="rounded-2xl border border-line bg-card p-5">
        {account ? (
          <div className="space-y-3">
            <p className="text-sm">Signed in as {account.email}</p>
            <Button
              type="button"
              onClick={() => {
                void api.logout(account.token).finally(() => {
                  clearAccount();
                  setAccount(null);
                });
              }}
            >
              Log out
            </Button>
          </div>
        ) : (
          <AccountForm onReady={() => window.location.assign("/")} />
        )}
      </div>
    </main>
  );
}
