import { jqlFieldRef, quoteJql } from "./jiraSearch";

/**
 * Jira select option id whose label is the squad name.
 * Accepts one option or a list, which is how single- and multi-select fields come back.
 * @param fieldValue - Squad field payload from a Jira issue.
 * @param squadName - Name saved on the squad.
 * @returns Option id, or null when no label matches.
 */
export const optionIdMatchingName = (fieldValue: unknown, squadName: string): string | null => {
  const expected = squadName.trim().toLowerCase();
  if (!expected) return null;
  const visit = (value: unknown): string | null => {
    if (Array.isArray(value)) {
      for (const entry of value) {
        const found = visit(entry);
        if (found) return found;
      }
      return null;
    }
    if (!value || typeof value !== "object") return null;
    const row = value as { id?: unknown; value?: unknown };
    const id = row.id == null ? "" : String(row.id).trim();
    const label = typeof row.value === "string" ? row.value.trim().toLowerCase() : "";
    if (id && label === expected) return id;
    return null;
  };
  return visit(fieldValue);
};

/**
 * JQL that finds one issue whose Squad field equals the squad name.
 * @param projectKey - Jira project key copied from an existing squad.
 * @param fieldId - Squad custom field id copied from an existing squad.
 * @param squadName - Name saved on the new squad.
 * @returns JQL, or null when the project, field, or name cannot be searched.
 */
export const squadOptionSearchJql = (
  projectKey: string,
  fieldId: string,
  squadName: string,
): string | null => {
  const project = projectKey.trim().toUpperCase();
  const clause = jqlFieldRef(fieldId);
  const name = squadName.trim();
  if (!/^[A-Z][A-Z0-9]+$/.test(project) || !clause || !name) return null;
  return `project = ${quoteJql(project)} AND ${clause} = ${quoteJql(name)} ORDER BY updated DESC`;
};

/**
 * REST field id for a Squad custom field stored as customfield_n, n, or cf[n].
 * @param raw - Field id from squad Jira config.
 */
export const squadRestFieldId = (raw: string): string | null => {
  const trimmed = raw.trim();
  const custom = trimmed.match(/^customfield_(\d+)$/i);
  if (custom) return `customfield_${custom[1]}`;
  if (/^\d+$/.test(trimmed)) return `customfield_${trimmed}`;
  const clause = trimmed.match(/^cf\[(\d+)\]$/i);
  if (clause) return `customfield_${clause[1]}`;
  return null;
};

/** One option set in a Jira Squad field: its id and its label (the squad's name in Jira). */
export type JiraSquadOption = { id: string; name: string };

/**
 * The options set in a Jira Squad field. Accepts one option or a list (single- or multi-select fields).
 * @param fieldValue - Squad field payload from a Jira issue.
 */
export const squadFieldOptions = (fieldValue: unknown): JiraSquadOption[] => {
  const found: JiraSquadOption[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    const row = value as { id?: unknown; value?: unknown };
    const id = row.id == null ? "" : String(row.id).trim();
    if (!id || found.some((option) => option.id === id)) return;
    found.push({ id, name: typeof row.value === "string" ? row.value.trim() : "" });
  };
  visit(fieldValue);
  return found;
};

/**
 * The squad Jira gives a story to, when it is not this squad.
 * @param fieldValue - Squad field payload from the Jira issue.
 * @param ownOptionId - This squad's option id (Squad → Jira fields).
 * @returns Jira's squad name(s) when the field is set and does not include this squad; null when it includes this
 * squad, is empty, or this squad has no option set.
 */
export const otherSquadFromField = (fieldValue: unknown, ownOptionId: string): string | null => {
  const own = ownOptionId.trim();
  if (!own) return null;
  const options = squadFieldOptions(fieldValue);
  if (options.length === 0 || options.some((option) => option.id === own)) return null;
  const names = [...new Set(options.map((option) => option.name).filter(Boolean))];
  return names.length > 0 ? names.join(", ") : "another squad";
};
