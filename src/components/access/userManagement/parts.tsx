/** Access Control page pieces: the sign-in domain form, the status line, and the people filter buttons. */
import {
  REMOVED_USER_FILTER,
  SUPER_ADMIN_USER_FILTER,
  type UserSquadFilter,
} from "@/lib/access/userManagementScope";
import type { StatusMessage } from "./helpers";

/** Super-admin form for the allowed sign-in email domain. */
export function SignInDomainForm({
  signInDomain,
  setSignInDomain,
  signInDomainLocked,
  busy,
  busyKey,
  saveSignInDomain,
}: {
  signInDomain: string;
  setSignInDomain: (value: string) => void;
  signInDomainLocked: boolean;
  busy: boolean;
  busyKey: string | null;
  saveSignInDomain: () => Promise<void>;
}) {
  return (
    <form
      className="squad-panel flex w-1/2 min-w-[9rem] flex-col gap-1 px-3 py-2"
      onSubmit={(event) => {
        event.preventDefault();
        void saveSignInDomain();
      }}
    >
      <label className="min-w-0 space-y-0.5">
        <span className="text-sm font-medium text-slate-800">Allowed sign-in domain</span>
        <span className="flex items-center gap-2">
          <input
            className="field-input min-w-0 flex-1 px-2 py-1 text-[13px]"
            placeholder="example.com"
            value={signInDomain}
            onChange={(event) => setSignInDomain(event.target.value)}
            disabled={busy}
          />
          <button type="submit" className="btn-primary shrink-0 px-3 py-1.5 text-xs" disabled={busy}>
            {busyKey === "sign-in-domain" ? "Saving…" : "Save domain"}
          </button>
        </span>
      </label>
      {signInDomainLocked ? (
        <p className="text-[11px] text-slate-500">
          The server environment sets the domain used at sign-in. This value is kept for when that is unset.
        </p>
      ) : null}
    </form>
  );
}

/** Success, error or info line shown above the panels. */
export function StatusBanner({ statusMessage }: { statusMessage: StatusMessage }) {
  return (
    <div
      className={`w-full rounded-xl border px-3 py-2 text-sm font-medium ${
        statusMessage.tone === "success"
          ? "border-emerald-300 bg-emerald-50 text-emerald-900"
          : statusMessage.tone === "error"
            ? "border-rose-300 bg-rose-50 text-rose-900"
            : "border-slate-300 bg-slate-50 text-slate-800"
      }`}
      role="status"
    >
      {statusMessage.text}
    </div>
  );
}

/** Filter buttons above the people list: all squads, super admins, open squad, and removed. */
export function UserFilterButtons({
  userSquadFilter,
  setUserSquadFilter,
  canManageUsers,
  activeSquadId,
  removedCount,
}: {
  userSquadFilter: UserSquadFilter;
  setUserSquadFilter: (filter: UserSquadFilter) => void;
  canManageUsers: boolean;
  activeSquadId: string | null;
  removedCount: number;
}) {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
      <button
        type="button"
        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
          userSquadFilter === "all" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
        }`}
        onClick={() => setUserSquadFilter("all")}
      >
        All squads
      </button>
      {canManageUsers ? (
        <button
          type="button"
          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            userSquadFilter === SUPER_ADMIN_USER_FILTER
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
          onClick={() => setUserSquadFilter(SUPER_ADMIN_USER_FILTER)}
        >
          Super admins
        </button>
      ) : null}
      {activeSquadId ? (
        <button
          type="button"
          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            userSquadFilter === activeSquadId
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
          onClick={() => setUserSquadFilter(activeSquadId)}
        >
          Open squad
        </button>
      ) : null}
      <button
        type="button"
        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
          userSquadFilter === REMOVED_USER_FILTER
            ? "bg-rose-700 text-white"
            : "text-rose-800 hover:bg-rose-50"
        }`}
        onClick={() => setUserSquadFilter(REMOVED_USER_FILTER)}
      >
        Removed{removedCount > 0 ? ` (${removedCount})` : ""}
      </button>
    </div>
  );
}
