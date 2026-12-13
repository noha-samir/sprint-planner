"use client";

import { useEffect, useMemo, useState } from "react";
import { PERSON_TITLES, titleHasNoHomeSquad, type PersonTitle } from "@/lib/access/personTitle";
import { NO_HOME_BORROW_SOURCE } from "@/lib/planner/noHomeBorrow";
import type { Resource } from "@/lib/scheduler/types";
import type { BoardVersionChanges } from "@/lib/planner/boardVersionRule";
import { usePlannerStore } from "@/store/usePlannerStore";

type SquadChoice = { id: string; name: string };
type BorrowCandidate = { accountId: string; displayName: string; email: string; title: PersonTitle | null };

type Props = {
  open: boolean;
  activeSquadId: string | null;
  onClose: () => void;
  onBorrowed: (resource: Resource, homeSquadName: string) => void;
};

const BORROW_TITLES = PERSON_TITLES.filter((title) => !titleHasNoHomeSquad(title));

/**
 * Borrow a person from another squad or from No home (borrow-only): pick source, title, then person.
 */
export function BorrowPersonModal({ open, activeSquadId, onClose, onBorrowed }: Props) {
  const [squads, setSquads] = useState<SquadChoice[]>([]);
  const [homeSquadId, setHomeSquadId] = useState("");
  const [title, setTitle] = useState<PersonTitle | "">("");
  const [candidates, setCandidates] = useState<BorrowCandidate[]>([]);
  const [pickedAccountId, setPickedAccountId] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const headers = useMemo(
    (): Record<string, string> => (activeSquadId ? { "x-squad-id": activeSquadId } : {}),
    [activeSquadId],
  );

  // Reset the form when the modal opens (during render; the effect below only loads the squads).
  const [openedFor, setOpenedFor] = useState<{ open: boolean; headers: Record<string, string> } | null>(null);
  if (openedFor?.open !== open || openedFor.headers !== headers) {
    setOpenedFor({ open, headers });
    if (open) {
      setHomeSquadId("");
      setTitle("");
      setCandidates([]);
      setPickedAccountId("");
      setError(null);
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/people/borrows", { cache: "no-store", headers, signal: controller.signal });
        const body = (await response.json().catch(() => null)) as { squads?: SquadChoice[]; error?: string } | null;
        if (!response.ok) {
          setError(body?.error ?? "Could not load squads.");
          return;
        }
        setSquads(body?.squads ?? []);
      } catch (loadError) {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        setError("Could not load squads.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [open, headers]);

  /** The open squad can't lend to itself (the "no home squad" choice is always allowed). */
  const pickedOpenSquad = homeSquadId !== NO_HOME_BORROW_SOURCE && homeSquadId === activeSquadId;

  // Clear the people list when the home squad changes (during render; the effect below loads it).
  const [candidatesFor, setCandidatesFor] = useState<{
    open: boolean;
    homeSquadId: string;
    activeSquadId: string | null;
    headers: Record<string, string>;
  } | null>(null);
  if (
    candidatesFor?.open !== open ||
    candidatesFor.homeSquadId !== homeSquadId ||
    candidatesFor.activeSquadId !== activeSquadId ||
    candidatesFor.headers !== headers
  ) {
    setCandidatesFor({ open, homeSquadId, activeSquadId, headers });
    setCandidates([]);
    setPickedAccountId("");
    if (open && homeSquadId) {
      setError(pickedOpenSquad ? "Pick a squad other than the one that is open." : null);
      if (!pickedOpenSquad) setLoading(true);
    }
  }

  useEffect(() => {
    if (!open || !homeSquadId || pickedOpenSquad) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/people/borrows?homeSquadId=${encodeURIComponent(homeSquadId)}`, {
          cache: "no-store",
          headers,
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as { people?: BorrowCandidate[]; error?: string } | null;
        if (!response.ok) {
          setError(body?.error ?? "Could not load people.");
          return;
        }
        setCandidates(body?.people ?? []);
      } catch (loadError) {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        setError("Could not load people.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [open, homeSquadId, pickedOpenSquad, headers]);

  const people = useMemo(
    () =>
      candidates
        .filter((person) => person.title === title)
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [candidates, title],
  );
  const picked = people.find((person) => person.accountId === pickedAccountId) ?? null;
  const homeSquadName =
    homeSquadId === NO_HOME_BORROW_SOURCE
      ? "No home"
      : squads.find((squad) => squad.id === homeSquadId)?.name ?? homeSquadId;

  const borrow = async () => {
    if (!picked || saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/people/borrows", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ accountId: picked.accountId, displayName: picked.displayName, email: picked.email }),
      });
      const body = (await response.json().catch(() => null)) as {
        resource?: Resource;
        homeSquadName?: string;
        boardVersions?: BoardVersionChanges;
        error?: string;
      } | null;
      if (!response.ok || !body?.resource) {
        setError(body?.error ?? "Could not borrow this person.");
        return;
      }
      usePlannerStore.getState().adoptBoardVersions(body.boardVersions);
      onBorrowed(body.resource, body.homeSquadName ?? homeSquadName);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={() => {
        if (!saving) onClose();
      }}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="borrow-person-title"
      >
        <h3 id="borrow-person-title" className="text-base font-semibold text-slate-900">
          Borrow a person
        </h3>
        <p className="mt-1 text-xs text-slate-600">Pick their home squad (or No home), their title, then the person.</p>

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Squad</span>
          <select
            className="field-input mt-1 w-full"
            value={homeSquadId}
            onChange={(event) => setHomeSquadId(event.target.value)}
          >
            <option value="">Select squad…</option>
            <option value={NO_HOME_BORROW_SOURCE}>No home</option>
            {squads.map((squad) => (
              <option key={squad.id} value={squad.id}>
                {squad.name}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Title</span>
          <select
            className="field-input mt-1 w-full"
            value={title}
            disabled={!homeSquadId}
            onChange={(event) => {
              setTitle(event.target.value as PersonTitle | "");
              setPickedAccountId("");
            }}
          >
            <option value="">Select title…</option>
            {BORROW_TITLES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Person</span>
          <select
            className="field-input mt-1 w-full"
            value={pickedAccountId}
            disabled={!homeSquadId || !title || loading}
            onChange={(event) => setPickedAccountId(event.target.value)}
          >
            <option value="">
              {loading ? "Loading…" : people.length === 0 && title ? "No one with this title" : "Select person…"}
            </option>
            {people.map((person) => (
              <option key={person.accountId} value={person.accountId}>
                {person.displayName}
              </option>
            ))}
          </select>
        </label>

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
            disabled={!picked || saving}
            onClick={() => void borrow()}
          >
            {saving ? "Borrowing…" : "Borrow"}
          </button>
        </div>
      </div>
    </div>
  );
}
