import {
  personTitleOrNull,
  personTitlePhaseClass,
  personTitleShortTag,
  type PersonTitle,
} from "@/lib/access/personTitle";

type PersonTitleTagProps = {
  title?: string | PersonTitle | null;
  className?: string;
};

/**
 * Small colored title chip (BE / FE / MOBILE / QC / PRODUCT / EM / SEM).
 */
export function PersonTitleTag({ title, className = "" }: PersonTitleTagProps) {
  const resolved = personTitleOrNull(title);
  const tag = personTitleShortTag(resolved);
  if (!tag || !resolved) {
    return (
      <span
        className={`inline-flex shrink-0 items-center rounded px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-slate-600 ring-1 ring-slate-300 ${className}`.trim()}
        title="No title"
      >
        —
      </span>
    );
  }
  return (
    <span
      className={`tag inline-flex shrink-0 items-center px-1.5 py-px text-[9px] font-bold uppercase tracking-wide ${personTitlePhaseClass(resolved)} ${className}`.trim()}
      title={resolved}
    >
      {tag}
    </span>
  );
}
