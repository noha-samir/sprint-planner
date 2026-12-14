/** Small presentational pieces of the dashboard task table (toolbar, headers, menu items). */
import type { ReactNode } from "react";

export function ToolbarMenuChevron({ open }: { open: boolean }) {
  return (
    <span className="toolbar-strip-btn-chevron" aria-hidden>
      {open ? "▴" : "▾"}
    </span>
  );
}

export function ToolbarDropdownHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="toolbar-dropdown-header">
      <div className="toolbar-dropdown-title">{title}</div>
      {subtitle ? <div className="toolbar-dropdown-subtitle">{subtitle}</div> : null}
    </div>
  );
}

export type TableHeaderToggleProps = {
  expanded: boolean;
  disabled: boolean;
  label: string;
  title: string;
  onToggle: () => void;
};

/**
 * Show/hide pill placed above a table header label (e.g. estimations, subtask statuses).
 * @param expanded - Whether the controlled content is currently visible (flips the chevron).
 * @param disabled - Blocks the toggle when there is nothing to show.
 * @param label - Button text for the current state.
 * @param title - Hover hint for the current state.
 * @param onToggle - Called on click; the caller flips its own visibility state.
 */
export function TableHeaderToggle({ expanded, disabled, label, title, onToggle }: TableHeaderToggleProps) {
  return (
    <button
      type="button"
      className="table-header-toggle"
      disabled={disabled}
      aria-expanded={expanded}
      title={title}
      onClick={onToggle}
    >
      <span>{label}</span>
      <span className="table-header-toggle-chevron" aria-hidden>
        ▾
      </span>
    </button>
  );
}

export type DetailsCornerToggleProps = {
  expanded: boolean;
  storyLabel: string;
  onToggle: () => void;
};

/**
 * Corner pill that opens (pencil ▾) or closes (▴) one story's estimates editor below the row.
 * @param expanded - Whether the story's estimates editor is open.
 * @param storyLabel - Story name used in the accessible label.
 * @param onToggle - Flips the story's expanded state.
 */
export function DetailsCornerToggle({ expanded, storyLabel, onToggle }: DetailsCornerToggleProps) {
  return (
    <button
      type="button"
      className={`details-corner-toggle${expanded ? " details-corner-toggle-open" : ""}`}
      aria-expanded={expanded}
      aria-label={`${expanded ? "Close" : "Edit"} estimates for ${storyLabel}`}
      title={
        expanded
          ? "Close the estimates editor for this story"
          : "Edit this story's estimates — opens hours, people and buffer for BE / FE / Mobile / QC / PM below the row"
      }
      onClick={onToggle}
    >
      {expanded ? null : (
        <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z" strokeLinejoin="round" />
        </svg>
      )}
      <span aria-hidden className="text-[9px] leading-none">{expanded ? "▴" : "▾"}</span>
    </button>
  );
}

export type EstimateCellProps = {
  inline: boolean;
  className: string;
  children: ReactNode;
};

/**
 * One estimation block (e.g. Backend): a table cell while the estimation columns are open,
 * or a grid item in the single-story panel row (same column widths, other rows unchanged).
 * @param inline - Render as a panel grid item instead of a table cell.
 * @param className - Table cell classes used in column mode.
 * @param children - Block content (phase box with hours and assignees).
 */
export function EstimateCell({ inline, className, children }: EstimateCellProps) {
  if (inline) {
    return <div className="task-details-panel-item">{children}</div>;
  }
  return <td className={className}>{children}</td>;
}

export function BulkMenuItem({
  className,
  disabled,
  title,
  onClick,
  glyph,
  children,
}: {
  className: string;
  disabled?: boolean;
  title: string;
  onClick: () => void;
  glyph: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-semibold disabled:opacity-45 ${className}`}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <span className="w-4 shrink-0 text-center text-[12px] leading-none" aria-hidden>
        {glyph}
      </span>
      <span className="min-w-0">{children}</span>
    </button>
  );
}
