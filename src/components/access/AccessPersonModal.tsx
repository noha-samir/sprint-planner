"use client";

/**
 * Access Control: the Add / Edit person dialog (super admin). Names missing required fields on Save and checks
 * the Jira name before saving.
 */

import { useState } from "react";
import { PERSON_TITLES, titleHasNoHomeSquad, type PersonTitle } from "@/lib/access/personTitle";
import type { Resource } from "@/lib/scheduler/types";
import type { BoardVersionChanges } from "@/lib/planner/boardVersionRule";
import { usePlannerStore } from "@/store/usePlannerStore";
import { joinWithAnd, missingPersonFields } from "@/components/access/userManagement/helpers";

export type AccessPersonDraft = {
  email: string;
  jiraDisplayName: string;
  title: PersonTitle | "";
  homeSquadId: string;
  followSquadIds: string[];
  /** Borrow-only: no home squad (any title). SEM uses follow-ups instead. */
  noHome: boolean;
  superAdmin: boolean;
  plannerAccess: boolean;
};

export type AccessPersonResult = {
  email: string;
  displayName: string;
  homeSquadId: string | null;
  resource: Resource | null;
};

type JiraCandidate = { accountId: string; displayName: string };

type Props = {
  open: boolean;
  /** Existing person being edited. */
  editing: boolean;
  initial: AccessPersonDraft;
  squads: Array<{ id: string; name: string }>;
  /** Squad used to reach Jira. */
  credentialSquadId: string | null;
  onClose: () => void;
  onSaved: (result: AccessPersonResult) => void;
};

/**
 * Super admin form to add or edit one Access person. Jira name is verified on save.
 * When Jira finds several people with that name, the admin picks one and saves again.
 */
export function AccessPersonModal({ open, editing, initial, squads, credentialSquadId, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState<AccessPersonDraft>(initial);
  const [originalEmail, setOriginalEmail] = useState(initial.email.trim().toLowerCase());
  const [candidates, setCandidates] = useState<JiraCandidate[]>([]);
  const [accountId, setAccountId] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reset the form each time the modal opens or gets another person (during render, not in an effect).
  const [shownFor, setShownFor] = useState<{ open: boolean; initial: AccessPersonDraft } | null>(null);
  if (shownFor?.open !== open || shownFor.initial !== initial) {
    setShownFor({ open, initial });
    if (open) {
      setDraft(initial);
      setOriginalEmail(initial.email.trim().toLowerCase());
      setCandidates([]);
      setAccountId("");
      setStatus(null);
      setError(null);
    }
  }

  if (!open) return null;

  const patch = (next: Partial<AccessPersonDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setCandidates([]);
    setAccountId("");
    setStatus(null);
    setError(null);
  };
  const semNoHome = titleHasNoHomeSquad(draft.title || null);
  const borrowOnly = Boolean(draft.noHome) || semNoHome;
  const credentialSquad = credentialSquadId || draft.homeSquadId || draft.followSquadIds[0] || "";
  const missing = missingPersonFields(draft, {
    semNoHome,
    borrowOnly,
    credentialSquad,
    mustPickAccount: candidates.length > 0 && !accountId,
  });

  const save = async () => {
    if (saving) return;
    if (missing.length > 0) {
      setStatus(null);
      setError(`Fill in ${joinWithAnd(missing)} before saving.`);
      return;
    }
    setSaving(true);
    setError(null);
    const name = draft.jiraDisplayName.trim();
    setStatus(
      accountId
        ? `Saving ${name} with the Jira account you picked…`
        : `Checking Jira for "${name}"…`,
    );
    try {
      const response = await fetch("/api/access/people", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: draft.email.trim(),
          previousEmail: editing ? originalEmail : null,
          jiraDisplayName: name,
          title: draft.title,
          homeSquadId: borrowOnly ? null : draft.homeSquadId,
          followSquadIds: semNoHome ? draft.followSquadIds : [],
          noHome: Boolean(draft.noHome) && !semNoHome,
          superAdmin: draft.superAdmin,
          plannerAccess: draft.plannerAccess,
          accountId: accountId || null,
          credentialSquadId: credentialSquad,
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | (Partial<AccessPersonResult> & {
            error?: string;
            candidates?: JiraCandidate[];
            boardVersions?: BoardVersionChanges;
          })
        | null;
      if (response.status === 409 && (body?.candidates?.length ?? 0) > 0) {
        setCandidates(body?.candidates ?? []);
        setAccountId("");
        setStatus("Several Jira accounts match — pick the right one, then Save again.");
        setError(body?.error ?? "Several Jira accounts match. Pick one.");
        return;
      }
      if (!response.ok) {
        setStatus(null);
        setError(body?.error ?? "Could not save this person.");
        return;
      }
      usePlannerStore.getState().adoptBoardVersions(body?.boardVersions);
      setStatus("Saved.");
      onSaved({
        email: body?.email ?? draft.email.trim(),
        displayName: body?.displayName ?? name,
        homeSquadId: body?.homeSquadId ?? null,
        resource: body?.resource ?? null,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={() => {
        if (!saving) onClose();
      }}
      role="presentation"
    >
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="access-person-title"
      >
        <h3 id="access-person-title" className="text-base font-semibold text-slate-900">
          {editing ? "Edit person" : "Add person"}
        </h3>

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Email</span>
          <input
            className="field-input mt-1 w-full"
            type="email"
            autoComplete="off"
            placeholder="name@example.com"
            value={draft.email}
            disabled={saving}
            onChange={(event) => patch({ email: event.target.value.toLowerCase() })}
          />
          {editing ? (
            <p className="mt-1 text-[11px] text-slate-500">
              This is the sign-in email. Changing it updates Access and the linked Jira account row.
            </p>
          ) : null}
        </label>

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Jira name</span>
          <input
            className="field-input mt-1 w-full"
            placeholder="Exact Jira display name"
            value={draft.jiraDisplayName}
            disabled={saving}
            onChange={(event) => patch({ jiraDisplayName: event.target.value })}
          />
        </label>

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Title</span>
          <select
            className="field-input mt-1 w-full"
            value={draft.title}
            disabled={saving}
            onChange={(event) => patch({ title: event.target.value as PersonTitle | "" })}
          >
            <option value="">Select title…</option>
            {PERSON_TITLES.map((title) => (
              <option key={title} value={title}>
                {title}
              </option>
            ))}
          </select>
        </label>

        {semNoHome ? (
          <fieldset className="mt-3 text-sm" disabled={saving}>
            <legend className="font-medium text-slate-800">Follow-up squads</legend>
            <div className="mt-1 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {squads.map((squad) => (
                <label key={squad.id} className="flex items-center gap-2 text-[13px] text-slate-800">
                  <input
                    type="checkbox"
                    checked={draft.followSquadIds.includes(squad.id)}
                    onChange={(event) =>
                      patch({
                        followSquadIds: event.target.checked
                          ? [...draft.followSquadIds, squad.id]
                          : draft.followSquadIds.filter((id) => id !== squad.id),
                      })
                    }
                  />
                  {squad.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : !draft.noHome ? (
          <label className="mt-3 block text-sm">
            <span className="font-medium text-slate-800">Home squad</span>
            <select
              className="field-input mt-1 w-full"
              value={draft.homeSquadId}
              disabled={saving}
              onChange={(event) => patch({ homeSquadId: event.target.value })}
            >
              <option value="">Select squad…</option>
              {squads.map((squad) => (
                <option key={squad.id} value={squad.id}>
                  {squad.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-600">
            No home squad — this person only shows on My People after someone borrows them.
          </p>
        )}

        <div className="mt-3 space-y-1 text-sm text-slate-800">
          {!semNoHome ? (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={draft.noHome}
                disabled={saving}
                onChange={(event) =>
                  patch({
                    noHome: event.target.checked,
                    homeSquadId: event.target.checked ? "" : draft.homeSquadId,
                  })
                }
              />
              No home needed (borrow only)
            </label>
          ) : null}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.superAdmin}
              disabled={saving}
              onChange={(event) => patch({ superAdmin: event.target.checked })}
            />
            Super admin
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.plannerAccess}
              disabled={saving}
              onChange={(event) => patch({ plannerAccess: event.target.checked })}
            />
            Sprint Planner access
          </label>
        </div>

        {candidates.length > 0 ? (
          <fieldset className="mt-3 text-sm" disabled={saving}>
            <legend className="font-medium text-slate-800">Pick the Jira account</legend>
            <div className="mt-1 space-y-1 rounded-lg border border-slate-200 p-2">
              {candidates.map((candidate) => (
                <label key={candidate.accountId} className="flex items-center gap-2 text-[13px] text-slate-800">
                  <input
                    type="radio"
                    name="jira-candidate"
                    checked={accountId === candidate.accountId}
                    onChange={() => setAccountId(candidate.accountId)}
                  />
                  {candidate.displayName}
                  <span className="text-[11px] text-slate-500">{candidate.accountId}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        {status ? (
          <p
            className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs font-medium text-sky-900"
            role="status"
            aria-live="polite"
          >
            {saving ? (
              <span className="mr-1.5 inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-sky-500 align-middle" />
            ) : null}
            {status}
          </p>
        ) : null}

        {error ? (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">{error}</p>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-secondary px-3 py-1.5 text-[13px]" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-[13px] disabled:opacity-60"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving
              ? accountId
                ? "Saving…"
                : "Checking Jira…"
              : candidates.length > 0
                ? "Save with selected account"
                : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
