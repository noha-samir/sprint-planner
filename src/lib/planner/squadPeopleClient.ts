import { personTitleOrNull, type PersonTitle } from "@/lib/access/personTitle";

export type SquadPersonRecord = {
  accountId: string;
  name: string;
  borrowed: boolean;
  /** SEM follow-up on this squad: name in header only. */
  headerOnly?: boolean;
  /** Soft-deleted Access user still shown with a Removed tag. */
  removed?: boolean;
  homeSquadId: string;
  homeSquadName: string;
  onSquadAccess: boolean;
  accessSquadName: string | null;
  accessSquadId: string | null;
  accessRole: string | null;
  hasAccessProfile: boolean;
  accessTitle: PersonTitle | null;
  /** True after a Jira lookup saved the display name and email. */
  jiraSynced: boolean;
  /** Last failed lookup. Empty when synced or never tried. */
  jiraSyncError: string | null;
  /** True when both title and squad are saved. */
  tracked: boolean;
  lentHours: number;
  vacations: Array<{ id: string; startDate: string; endDate: string }>;
};

export type SquadPeopleBody = {
  people: SquadPersonRecord[];
  duplicates: Array<{
    accountId: string;
    resourceName: string;
    squads: Array<{ squadId: string; squadName: string; resourceName: string }>;
  }>;
  emAccountId: string | null;
};

type Snapshot = { squadId: string; body: SquadPeopleBody | null };

const emptySnapshot: Snapshot = { squadId: "", body: null };
let snapshot: Snapshot = emptySnapshot;
const cache = new Map<string, SquadPeopleBody>();
const pendingTitles = new Map<string, PersonTitle>();

const samePeopleBody = (left: SquadPeopleBody, right: SquadPeopleBody) =>
  JSON.stringify(left) === JSON.stringify(right);
let requestId = 0;
let inflight: { squadId: string; promise: Promise<void> } | null = null;
const listeners = new Set<() => void>();
const pendingDuplicates = new Map<string, SquadPeopleBody["duplicates"]>();

/** Drop cached rosters so the next People open reads title, squad, and Jira status again. */
export const invalidateSquadPeopleCache = () => {
  cache.clear();
};

const emit = () => {
  listeners.forEach((listener) => listener());
};

/**
 * Show a title on the open roster immediately, before the next people reload lands.
 * A reload that still has no title keeps this choice.
 * @param accountId - Jira account the title was saved for.
 * @param title - Title the person should be grouped under.
 */
export const notePersonTitle = (accountId: string, title: PersonTitle) => {
  const account = accountId.trim();
  if (!account) return;
  pendingTitles.set(account, title);
  const body = snapshot.body;
  if (!body) return;
  snapshot = {
    squadId: snapshot.squadId,
    body: {
      ...body,
      people: body.people.map((person) =>
        person.accountId === account ? { ...person, accessTitle: title } : person,
      ),
    },
  };
  emit();
};

/** Latest people payload for the open squad. The same object is returned until the next load. */
export const getSquadPeople = (): Snapshot => snapshot;

/** Stable empty snapshot for the server render. */
export const getSquadPeopleServer = (): Snapshot => emptySnapshot;

/**
 * Subscribe to people loaded for a squad.
 * @param listener - Called after a load replaces the snapshot.
 */
export const subscribeSquadPeople = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Load home and borrowed people for a squad. A second call for the same squad shares the request in flight.
 * @param squadId - Open squad.
 * @param force - Load again even when this squad is already cached.
 */
export const refreshSquadPeople = (squadId: string, force = false): Promise<void> => {
  const safe = squadId.trim();
  if (!safe) return Promise.resolve();
  const cached = cache.get(safe);
  if (cached && (snapshot.squadId !== safe || !snapshot.body)) {
    snapshot = { squadId: safe, body: cached };
    emit();
  } else if (snapshot.squadId !== safe) {
    snapshot = { squadId: safe, body: null };
    emit();
  }
  if (!force && cached) return Promise.resolve();
  if (!force && inflight?.squadId === safe) return inflight.promise;
  const id = requestId + 1;
  requestId = id;
  const promise = (async () => {
    const response = await fetch("/api/people", {
      cache: "no-store",
      headers: { "x-squad-id": safe },
    });
    if (id !== requestId) return;
    if (!response.ok) {
      if (!cache.has(safe) && snapshot.squadId === safe && !snapshot.body) {
        snapshot = { squadId: safe, body: { people: [], duplicates: [], emAccountId: null } };
        emit();
      }
      return;
    }
    const body = (await response.json()) as {
      people?: SquadPersonRecord[];
      duplicates?: SquadPeopleBody["duplicates"];
      emAccountId?: string | null;
    };
    if (id !== requestId) return;
    const queuedDuplicates = pendingDuplicates.get(safe);
    if (queuedDuplicates) pendingDuplicates.delete(safe);
    const previous = cache.get(safe);
    const nextBody: SquadPeopleBody = {
      people: (body.people ?? []).map((person) => {
        const fromServer = personTitleOrNull(person.accessTitle);
        if (fromServer) pendingTitles.delete(person.accountId);
        return {
          ...person,
          onSquadAccess: person.onSquadAccess !== false,
          accessSquadName: person.accessSquadName ?? null,
          accessSquadId: person.accessSquadId ?? null,
          accessRole: person.accessRole ?? null,
          hasAccessProfile: person.hasAccessProfile === true,
          accessTitle: fromServer ?? pendingTitles.get(person.accountId) ?? null,
          jiraSynced: person.jiraSynced === true,
          jiraSyncError: person.jiraSyncError ?? null,
          tracked: person.tracked === true,
        };
      }),
      duplicates:
        queuedDuplicates ??
        (body.duplicates && body.duplicates.length > 0 ? body.duplicates : previous?.duplicates ?? []),
      emAccountId: body.emAccountId?.trim() || null,
    };
    cache.set(safe, nextBody);
    if (previous && snapshot.squadId === safe && snapshot.body && samePeopleBody(previous, nextBody)) return;
    snapshot = { squadId: safe, body: nextBody };
    emit();
  })();
  inflight = { squadId: safe, promise };
  void promise.finally(() => {
    if (inflight?.promise === promise) inflight = null;
  });
  return promise;
};

/**
 * Replace the duplicate-home banner for a squad without reloading the people cards.
 * @param squadId - Open squad.
 * @param duplicates - Accounts that still need a home squad.
 */
export const setSquadPeopleDuplicates = (squadId: string, duplicates: SquadPeopleBody["duplicates"]) => {
  const safe = squadId.trim();
  if (!safe) return;
  const current = cache.get(safe);
  if (!current || snapshot.squadId !== safe || !snapshot.body) {
    pendingDuplicates.set(safe, duplicates);
    return;
  }
  const next = { ...current, duplicates };
  cache.set(safe, next);
  snapshot = { squadId: safe, body: next };
  emit();
};

/**
 * Load duplicate homes after the people cards are already visible.
 * @param squadId - Open squad.
 */
export const refreshSquadPeopleDuplicates = async (squadId: string): Promise<void> => {
  const safe = squadId.trim();
  if (!safe) return;
  const response = await fetch(`/api/people?part=duplicates`, {
    cache: "no-store",
    headers: { "x-squad-id": safe },
  });
  if (!response.ok) return;
  const body = (await response.json()) as { duplicates?: SquadPeopleBody["duplicates"] };
  setSquadPeopleDuplicates(safe, body.duplicates ?? []);
};
