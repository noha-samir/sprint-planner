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
