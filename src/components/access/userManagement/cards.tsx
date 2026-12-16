/** Access Control cards: a squad with its people when expanded, and one person in the people list. */
import type { Dispatch, SetStateAction } from "react";
import { PersonTitleTag } from "@/components/common/PersonTitleTag";
import { CAPACITY_LEVEL_LABELS, CAPACITY_LEVELS, type CapacityLevel } from "@/lib/capacity/activities";
import { titleLeftOutOfCapacity } from "@/lib/capacity/capacity";
import type { Squad } from "@/lib/access/registry";
import { getSquadIcon } from "@/lib/ui/squadIcon";
import { personLabel, type AccessUserRow, type UserManagementPayload } from "./helpers";

/** One squad card: name, EM and PM, Edit and Hide; click to list its people. */
export function SquadCard({
  squad,
  registry,
  expandedSquadId,
  setExpandedSquadId,
  usersForSquad,
  activeSquadId,
  visibleSquadIds,
  canManageUsers,
  busy,
  setEditSquad,
  toggleSquadHidden,
  openEditPerson,
}: {
  squad: Squad;
  registry: UserManagementPayload;
  expandedSquadId: string | null;
  setExpandedSquadId: Dispatch<SetStateAction<string | null>>;
  usersForSquad: (squadId: string) => AccessUserRow[];
  activeSquadId: string | null;
  visibleSquadIds: string[];
  canManageUsers: boolean;
  busy: boolean;
  setEditSquad: (squad: Squad) => void;
  toggleSquadHidden: (squad: Squad) => Promise<void>;
  openEditPerson: (user: AccessUserRow) => void;
}) {
  const expanded = expandedSquadId === squad.id;
  const squadUsers = expanded ? usersForSquad(squad.id) : [];
  return (
    <article
      id={`user-mgmt-squad-${squad.id}`}
      className={`user-mgmt-squad-card cursor-pointer ${
        expanded
          ? "border-violet-400 ring-2 ring-violet-200"
          : squad.id === activeSquadId
            ? "border-blue-400 ring-2 ring-blue-300"
            : squad.hidden
              ? "border-slate-400 bg-slate-100"
              : "border-slate-200"
      }`}
      onClick={() => setExpandedSquadId((current) => (current === squad.id ? null : squad.id))}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-[11px]"
            aria-hidden
          >
            {getSquadIcon(
              squad.id,
              visibleSquadIds.length ? visibleSquadIds : registry.squads.map((item) => item.id),
              Object.fromEntries(registry.squads.map((item) => [item.id, item.icon ?? null])),
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight text-slate-900">
              {squad.name}
              {squad.id === activeSquadId ? (
                <span className="ml-1.5 rounded bg-blue-600 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-white">
                  Open
                </span>
              ) : null}
              {squad.hidden ? (
                <span className="ml-1.5 rounded bg-slate-700 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-white">
                  Hidden
                </span>
              ) : null}
            </p>
            <p
              className="truncate text-[10px] leading-tight text-slate-500"
              title={`EM ${squad.emEmail || "—"} · PM ${squad.pmEmails.join(", ") || "—"}`}
            >
              EM {squad.emEmail || "—"} · PM{" "}
              {squad.pmEmails.length > 0 ? squad.pmEmails.join(", ") : "—"}
            </p>
          </div>
        </div>
        {canManageUsers ? (
          <div className="flex shrink-0 items-center gap-1" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="btn-secondary px-2 py-1 text-[11px]"
              disabled={busy}
              onClick={() => setEditSquad(squad)}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn-secondary px-2 py-1 text-[11px]"
              disabled={busy}
              onClick={() => void toggleSquadHidden(squad)}
            >
              {squad.hidden ? "Restore" : "Hide"}
            </button>
          </div>
        ) : null}
      </div>
      {expanded ? (
        <div className="user-mgmt-squad-card-users" onClick={(event) => event.stopPropagation()}>
          {squadUsers.length === 0 ? (
            <p className="px-1 py-1 text-[11px] text-slate-500">No people on this squad.</p>
          ) : (
            squadUsers.map((user) => {
              const removed = Boolean(user.deletedAt);
              return (
                <div
                  key={user.email}
                  className={`user-mgmt-squad-user-row ${removed ? "border-rose-200 bg-rose-50/70" : ""}`}
                >
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex min-w-0 items-center gap-1 truncate text-[12px] font-semibold text-slate-900">
                        <PersonTitleTag title={user.title} />
                        <span className="min-w-0 truncate">{personLabel(user)}</span>
                        {user.role === "super_admin" ? (
                          <span className="shrink-0 rounded bg-violet-600 px-1 py-px text-[9px] font-bold uppercase text-white">
                            Super admin
                          </span>
                        ) : null}
                        {removed ? (
                          <span className="shrink-0 rounded bg-rose-600 px-1 py-px text-[9px] font-bold uppercase text-white">
                            Removed
                          </span>
                        ) : null}
                        {user.noHome && !removed ? (
                          <span className="shrink-0 rounded bg-slate-600 px-1 py-px text-[9px] font-bold uppercase text-white">
                            No home
                          </span>
                        ) : null}
                      </p>
                      <p className="truncate text-[10px] text-slate-500">{user.email}</p>
                    </div>
                    {canManageUsers ? (
                      <button
                        type="button"
                        className="btn-secondary shrink-0 px-2 py-1 text-[11px]"
                        disabled={busy}
                        onClick={() => openEditPerson(user)}
                      >
                        {removed ? "Restore" : "Edit"}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </article>
  );
}

/**
 * A person's capacity level next to their title: a picker for whoever may set it, otherwise a label.
 * Product managers and senior EMs are not part of squad capacity and show nothing.
 */
function LevelControl({
  user,
  canEditLevel,
  busy,
  saveLevel,
}: {
  user: AccessUserRow;
  canEditLevel: boolean;
  busy: boolean;
  saveLevel: (user: AccessUserRow, level: CapacityLevel | null) => Promise<void>;
}) {
  if (user.deletedAt || titleLeftOutOfCapacity(user.title)) return null;
  const level = user.level ?? null;
  if (canEditLevel) {
    return (
      <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-700">
        <span className="font-medium">Level</span>
        <select
          className={`field-input py-0.5 text-[12px] ${level ? "" : "border-amber-400 bg-amber-50 text-amber-800"}`}
          aria-label={`Level of ${personLabel(user)}`}
          disabled={busy}
          value={level ?? ""}
          onChange={(event) => void saveLevel(user, (event.target.value || null) as CapacityLevel | null)}
        >
          <option value="">Needs a level</option>
          {CAPACITY_LEVELS.map((value) => (
            <option key={value} value={value}>
              {CAPACITY_LEVEL_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return level ? (
    <span className="rounded bg-slate-100 px-1.5 py-px text-[11px] font-medium text-slate-700">
      {CAPACITY_LEVEL_LABELS[level]}
    </span>
  ) : (
    <span
      className="rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-800"
      title="Not counted on the Capacity page until a level is set"
    >
      Needs a level
    </span>
  );
}

/** One person card: title, level, email, home and followed squads, Sprint Planner access, Edit and Remove. */
export function UserCard({
  user,
  followSquadsByEmail,
  squadNameById,
  canManageUsers,
  canEditLevel,
  busy,
  busyKey,
  savePlannerAccess,
  saveLevel,
  openEditPerson,
  removePerson,
}: {
  user: AccessUserRow;
  followSquadsByEmail: Map<string, string[]>;
  squadNameById: Map<string, string>;
  canManageUsers: boolean;
  /** Super admin, or the EM of this person's home squad. */
  canEditLevel: boolean;
  busy: boolean;
  busyKey: string | null;
  savePlannerAccess: (user: AccessUserRow, plannerAccess: boolean) => Promise<void>;
  saveLevel: (user: AccessUserRow, level: CapacityLevel | null) => Promise<void>;
  openEditPerson: (user: AccessUserRow) => void;
  removePerson: (user: AccessUserRow) => Promise<void>;
}) {
  const removed = Boolean(user.deletedAt);
  const follows = (followSquadsByEmail.get(user.email.trim().toLowerCase()) ?? []).map(
    (squadId) => squadNameById.get(squadId) ?? squadId,
  );
  return (
    <article
      id={`user-mgmt-user-${user.email}`}
      className={`user-mgmt-user-card ${removed ? "border-rose-200 bg-rose-50/50" : "border-slate-200"}`}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex min-w-0 items-center gap-1.5 truncate text-[13px] font-semibold leading-tight text-slate-900">
            <PersonTitleTag title={user.title} />
            <span className="min-w-0 truncate">{personLabel(user)}</span>
          </p>
          <p className="truncate text-[11px] text-slate-500">{user.email}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {user.role === "super_admin" ? (
            <span className="rounded bg-violet-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
              Super admin
            </span>
          ) : null}
          {removed ? (
            <span className="rounded bg-rose-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
              Removed
            </span>
          ) : null}
          {user.noHome && !removed ? (
            <span className="rounded bg-slate-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
              No home
            </span>
          ) : null}
        </div>
      </div>
      <p className="mt-1 flex min-w-0 flex-wrap items-center gap-1 text-[11px] text-slate-600">
        <span>
          {user.noHome
            ? "No home"
            : (user.homeSquadId ?? user.squadId)
              ? squadNameById.get(user.homeSquadId ?? user.squadId ?? "") ??
                (user.homeSquadId ?? user.squadId)
              : "No home squad"}
        </span>
        {follows.length > 0 ? (
          <>
            <span aria-hidden="true">·</span>
            <span>Follows {follows.join(", ")}</span>
          </>
        ) : null}
      </p>
      <div className="mt-1.5">
        <LevelControl user={user} canEditLevel={canEditLevel} busy={busy} saveLevel={saveLevel} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-[12px] font-medium text-slate-800">
          <input
            type="checkbox"
            className="h-3.5 w-3.5 rounded border-slate-300"
            checked={user.plannerAccess !== false}
            disabled={!canManageUsers || removed || busy}
            onChange={(event) => void savePlannerAccess(user, event.target.checked)}
          />
          Sprint Planner access
        </label>
        {canManageUsers ? (
          <div className="flex gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={busy} onClick={() => openEditPerson(user)}>
              {removed ? "Restore" : "Edit"}
            </button>
            {removed ? null : (
              <button
                type="button"
                className="btn-danger px-3 py-1.5 text-xs"
                disabled={busy}
                onClick={() => void removePerson(user)}
              >
                {busyKey === `user-remove-${user.email.trim().toLowerCase()}` ? "Removing…" : "Remove"}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </article>
  );
}
