"use client";

import { useEffect, useState } from "react";

type Props = {
  open: boolean;
  personName: string;
  initialEmail?: string;
  saving?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (email: string) => void;
};

/**
 * Ask for a real email when Jira hid the address during sync.
 */
export function EnterJiraEmailModal({
  open,
  personName,
  initialEmail = "",
  saving = false,
  error = null,
  onClose,
  onConfirm,
}: Props) {
  const [email, setEmail] = useState(initialEmail);

  useEffect(() => {
    if (!open) return;
    setEmail(initialEmail);
  }, [open, initialEmail]);

  if (!open) return null;

  const ready = email.trim().includes("@");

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
        aria-labelledby="enter-jira-email-title"
      >
        <h3 id="enter-jira-email-title" className="text-base font-semibold text-slate-900">
          Enter email for {personName}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Jira hid this person&apos;s email. Enter it so Access can store it and mark them Jira synced.
        </p>

        <label className="mt-3 block text-sm">
          <span className="font-medium text-slate-800">Email</span>
          <input
            className="field-input mt-1 w-full"
            type="email"
            autoComplete="off"
            placeholder="name@bosta.co"
            value={email}
            autoFocus
            disabled={saving}
            onChange={(event) => setEmail(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && ready && !saving) {
                event.preventDefault();
                onConfirm(email.trim().toLowerCase());
              }
            }}
          />
        </label>

        {error ? (
          <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">
            {error}
          </p>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-secondary px-3 py-1.5 text-[13px]" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-[13px] disabled:opacity-60"
            disabled={!ready || saving}
            onClick={() => onConfirm(email.trim().toLowerCase())}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
