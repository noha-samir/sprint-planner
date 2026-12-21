/**
 * Shared formatting for Jira bulk push/pull notification summaries.
 */

export type StoryMessage = {
  story: string;
  message: string;
};

export type TextSegment = {
  text: string;
  emphasis?: boolean;
};

export type NotificationGroup = {
  severity: "error" | "warning" | "info";
  /** Short message with optional bold segments. */
  segments: TextSegment[];
  /** Stories that share this message (grouped). */
  stories: string[];
  /** Story label → its Jira link, for the stories that have one (the banner opens the ticket on click). */
  storyLinks?: Record<string, string>;
};

export type BulkNotificationSummary = {
  headline: string;
  groups: NotificationGroup[];
};

export type BulkSummaryResult = {
  model: BulkNotificationSummary;
  text: string;
};

const normalizeMessageKey = (message: string): string => message.trim().replace(/\s+/g, " ");

/**
 * True when the message means an intended update did not happen (banner = error, not warning).
 */
export function isActionFailureMessage(message: string): boolean {
  const text = message.trim();
  if (!text) return false;
  if (/was not updated/i.test(text)) return true;
  if (/not created\/updated/i.test(text)) return true;
  if (/Status sync failed/i.test(text)) return true;
  if (/Failed to (create|update|load|sync|read)/i.test(text)) return true;
  if (/is not on the Resources roster|is not one of this squad's people/i.test(text)) return true;
  if (/Parent Dev \d+(\.\d+)?h — no role subtasks/i.test(text)) return true;
  if (/but no \[FE\]\/\[BE\]\/\[Android\]\/\[IOS\] subtasks were found to apply it/i.test(text)) {
    return true;
  }
  if (/has \d+(\.\d+)?h on .+ but no assignee/i.test(text)) return true;
  return false;
}

const EMPHASIS_RE =
  /(\d+(?:\.\d+)?h)|\b(FE|BE|QC|Dev|Testing|Android|IOS|MO)\b|(no (?:FE |BE |Android |IOS |role )?subtasks?)|(no assignee)|(was not updated)|(not created\/updated)|(roster)/gi;

/**
 * Split a message into plain + emphasized segments for the banner.
 */
export function emphasizeMessage(message: string): TextSegment[] {
  const text = normalizeMessageKey(message);
  if (!text) return [];
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  EMPHASIS_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EMPHASIS_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index) });
    }
    segments.push({ text: match[0], emphasis: true });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex) });
  }
  return segments.length > 0 ? segments : [{ text }];
}

/** Join segments back into one plain string. */
export function segmentsToPlainText(segments: TextSegment[]): string {
  return segments.map((segment) => segment.text).join("");
}

/**
 * Group identical messages and list the stories they affect.
 */
export function groupStoryMessages(
  entries: StoryMessage[],
  severity: NotificationGroup["severity"],
): NotificationGroup[] {
  if (entries.length === 0) return [];

  const groups = new Map<string, string[]>();
  for (const entry of entries) {
    const message = normalizeMessageKey(entry.message);
    if (!message) continue;
    const story = entry.story.trim() || "Untitled";
    const stories = groups.get(message) ?? [];
    if (!stories.includes(story)) {
      stories.push(story);
    }
    groups.set(message, stories);
  }

  return [...groups.entries()].map(([message, stories]) => ({
    severity,
    segments: emphasizeMessage(message),
    stories,
  }));
}

/**
 * Group identical messages as plain text (tests / fallback).
 */
export function formatGroupedStoryMessages(entries: StoryMessage[]): string {
  return groupStoryMessages(entries, "info")
    .map((group) => {
      const message = segmentsToPlainText(group.segments);
      if (group.stories.length === 1) {
        return `• ${message}\n  — ${group.stories[0]}`;
      }
      return `• ${message}\n${group.stories.map((story) => `  — ${story}`).join("\n")}`;
    })
    .join("\n");
}

/**
 * Split messages into action failures (errors) and soft warnings.
 */
export function partitionMessages(entries: StoryMessage[]): {
  actionFailures: StoryMessage[];
  softWarnings: StoryMessage[];
} {
  const actionFailures: StoryMessage[] = [];
  const softWarnings: StoryMessage[] = [];
  for (const entry of entries) {
    if (isActionFailureMessage(entry.message)) {
      actionFailures.push(entry);
    } else {
      softWarnings.push(entry);
    }
  }
  return { actionFailures, softWarnings };
}

/**
 * "1 story" or "N stories".
 */
export const storyCountLabel = (count: number): string =>
  count === 1 ? "1 story" : `${count} stories`;

/**
 * Flatten a structured summary to plain text (tests / a11y).
 */
export function summaryToPlainText(model: BulkNotificationSummary): string {
  const lines: string[] = [model.headline];
  let currentSeverity: NotificationGroup["severity"] | null = null;

  for (const group of model.groups) {
    if (group.severity !== currentSeverity) {
      currentSeverity = group.severity;
      if (group.severity === "error") {
        lines.push("Errors:");
      } else if (group.severity === "warning") {
        lines.push("Warnings:");
      }
    }
    const message = segmentsToPlainText(group.segments);
    if (group.stories.length === 0) {
      lines.push(`• ${message}`);
    } else if (group.stories.length === 1) {
      lines.push(`• ${message}\n  — ${group.stories[0]}`);
    } else {
      lines.push(`• ${message}\n${group.stories.map((story) => `  — ${story}`).join("\n")}`);
    }
  }

  return lines.filter(Boolean).join("\n\n");
}

/**
 * Pair a summary with its plain-text form.
 */
export function buildBulkSummaryResult(model: BulkNotificationSummary): BulkSummaryResult {
  return { model, text: summaryToPlainText(model) };
}

/**
 * Give each listed story its Jira link, so the banner can open the ticket. A story matches a label exactly, or the
 * label followed by " (" ("Story name (Squad B)"). Only http(s) links are used.
 * @param stories - Label and link of each story in the pull or push.
 */
export function withStoryLinks(
  model: BulkNotificationSummary,
  stories: ReadonlyArray<{ label: string; link: string }>,
): BulkNotificationSummary {
  const linkByLabel = new Map<string, string>();
  for (const story of stories) {
    const link = story.link.trim();
    if (/^https?:\/\//i.test(link) && !linkByLabel.has(story.label)) linkByLabel.set(story.label, link);
  }
  if (linkByLabel.size === 0) return model;
  const linkFor = (story: string): string | undefined => {
    const exact = linkByLabel.get(story);
    if (exact) return exact;
    const open = story.lastIndexOf(" (");
    return open > 0 ? linkByLabel.get(story.slice(0, open)) : undefined;
  };
  return {
    ...model,
    groups: model.groups.map((group) => {
      const links = Object.fromEntries(
        group.stories.flatMap((story) => {
          const link = linkFor(story);
          return link ? [[story, link]] : [];
        }),
      );
      return Object.keys(links).length > 0 ? { ...group, storyLinks: links } : group;
    }),
  };
}

/**
 * Return a copy of the summary with extra groups added at the end.
 */
export function appendSummaryGroups(
  base: BulkNotificationSummary,
  extra: NotificationGroup[],
): BulkNotificationSummary {
  return { ...base, groups: [...base.groups, ...extra] };
}
