"use client";

import { useEffect, useMemo, useState } from "react";
import type { ResourceType } from "@/lib/scheduler/types";

type JiraUserCandidate = { accountId: string; displayName: string };

type Props = {
  open: boolean;
  teamType: ResourceType | null;
  intent?: "home" | "borrow";
  squadHeaders: Record<string, string>;
  capacityHours: number;
  onClose: () => void;
  onCreated: (
    resource: {
      name: string;
      type: ResourceType;
      ownershipMode: "shared" | "fullyMine";
      ourSquadHours: number;
      capacityHours: number;
    },
    assigneeMap?: Record<string, string>,
  ) => void;
};

/**
 * Super-admin modal: search Jira users and create a roster person with exact displayName + account map.
 */
export function AddJiraPersonModal({
  open,
  teamType,
  intent = "home",
  squadHeaders,
  capacityHours,
  onClose,
  onCreated,
}: Props) {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<JiraUserCandidate[]>([]);
  const [pickedId, setPickedId] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState<ResourceType>("BE");

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setUsers([]);
    setPickedId("");
    setEmail("");
    setError(null);
    setBusy(false);
    setSaving(false);
    setTitle(teamType && teamType !== "OtherSquad" ? teamType : "BE");
  }, [open, teamType]);

  const picked = useMemo(
    () => users.find((user) => user.accountId === pickedId) ?? null,
    [users, pickedId],
  );

  const search = async () => {
    const q = query.trim();
    if (!q) {
      setError("Enter a name to search Jira.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/integrations/jira/assignees/search?q=${encodeURIComponent(q)}`,
        { cache: "no-store", headers: squadHeaders },
      );
      if (!response.ok) {
        const body = (await response.json()) as { error?: string };
        setError(body.error ?? "Jira search failed");
        return;
      }
      const body = (await response.json()) as { users: JiraUserCandidate[] };
      setUsers(body.users);
      setPickedId(body.users.length === 1 ? body.users[0].accountId : "");
      if (body.users.length === 0) {
        setError(`No Jira accounts found for "${q}".`);
      }
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!teamType || !picked) return;
    const accessEmail = email.trim().toLowerCase();
    if (!accessEmail || !accessEmail.includes("@")) {
      setError("Enter their email so Access can store it when Jira hides the address.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/integrations/jira/assignees/create-resource", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...squadHeaders },
        body: JSON.stringify({
          type: intent === "borrow" ? "BE" : title,
          accountId: picked.accountId,
          displayName: picked.displayName,
          capacityHours,
          intent,
          email: accessEmail,
        }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { error?: string };
        setError(body.error ?? "Failed to add person");
        return;
      }
      const body = (await response.json()) as {
        resource: {
          name: string;
          type: ResourceType;
          ownershipMode: "shared" | "fullyMine";
          ourSquadHours: number;
          capacityHours: number;
        };
        config?: { assigneeMap?: Record<string, string> };
      };
      onCreated(body.resource, body.config?.assigneeMap);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!open || !teamType) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-jira-person-title"
      >
        <h3 id="add-jira-person-title" className="text-base font-semibold text-slate-900">
          {intent === "borrow" ? "Borrow a person from another squad" : "Add a person from Jira"}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          {intent === "borrow"
            ? "Search a Jira user who already has a home squad. Enter their email so Access can store it when Jira hides the address."
            : "Search a Jira user and enter their email. If they already have a home squad, this add is refused."}
        </p>

        <div className="mt-3 flex gap-2">
          <input
            className="field-input min-w-0 flex-1"
            placeholder="Search Jira display name…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void search();
              }
            }}
            autoFocus
          />
          <button
            type="button"
            className="btn-primary shrink-0 px-3 py-1.5 text-[13px] disabled:opacity-60"
            disabled={busy}
            onClick={() => void search()}
          >
            {busy ? "Finding…" : "Find"}
          </button>
        </div>

        {intent === "home" ? (
          <label className="mt-3 block text-sm">
            <span className="font-medium text-slate-800">Title</span>
            <select
              className="field-input mt-1 w-full"
              value={title}
              onChange={(event) => setTitle(event.target.value as ResourceType)}
            >
              <option value="BE">Backend</option>
              <option value="FE">Frontend</option>
              <option value="MO">Mobile</option>
              <option value="QC">Quality Control</option>
              <option value="PM">Product Manager</option>
            </select>
          </label>
        ) : null}

        {users.length > 0 ? (
          <label className="mt-3 block text-sm">
            <span className="font-medium text-slate-800">Pick account</span>
            <select
              className="field-input mt-1 w-full"
              value={pickedId}
              onChange={(event) => setPickedId(event.target.value)}
            >
              <option value="">Select…</option>
              {users.map((user) => (
                <option key={user.accountId} value={user.accountId}>
                  {user.displayName}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Email</span>
          <input
            className="field-input mt-1 w-full"
            type="email"
            autoComplete="off"
            placeholder="name@bosta.co"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            Required. Stored on Access and used for Jira synced when Jira hides the address.
          </span>
        </label>

        {error ? (
          <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">
            {error}
          </p>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-secondary px-3 py-1.5 text-[13px]" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-[13px] disabled:opacity-60"
            disabled={!picked || !email.trim().includes("@") || saving}
            onClick={() => void confirm()}
          >
            {saving ? "Adding…" : intent === "borrow" ? "Borrow" : "Add to this squad"}
          </button>
        </div>
      </div>
    </div>
  );
}
