"use client";

/** Shows the in-app message boxes (showAlert / showConfirm / showPrompt in `@/lib/ui/appDialog`) as a modal. */
import { useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import {
  answerAppDialog,
  getActiveAppDialog,
  getActiveAppDialogOnServer,
  subscribeAppDialogs,
  type AppDialogRequest,
} from "@/lib/ui/appDialog";

const DEFAULT_TITLES: Record<AppDialogRequest["kind"], string> = {
  alert: "Message",
  confirm: "Are you sure?",
  prompt: "Enter a value",
};

function AppDialogBox({ request }: { request: AppDialogRequest }) {
  const [value, setValue] = useState(request.defaultValue ?? "");
  const titleId = `app-dialog-title-${request.id}`;
  const messageId = `app-dialog-message-${request.id}`;
  const isPrompt = request.kind === "prompt";
  const cancel = () => answerAppDialog(request.id, request.kind === "confirm" ? false : null);
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    answerAppDialog(request.id, isPrompt ? value : true);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Keep a dialog underneath (it listens on window) open.
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  };
  const mainButtonClass = request.tone === "danger" ? "btn-danger" : "btn-primary";

  return (
    <div className="app-dialog-backdrop" onClick={cancel} onKeyDown={onKeyDown} role="presentation">
      <form
        className="app-dialog"
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
        role={isPrompt ? "dialog" : "alertdialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={request.message ? messageId : undefined}
      >
        <h3 id={titleId} className="app-dialog-title">
          {request.title || DEFAULT_TITLES[request.kind]}
        </h3>
        {request.message ? (
          <p id={messageId} className="app-dialog-message">
            {request.message}
          </p>
        ) : null}
        {isPrompt ? (
          request.multiline ? (
            <textarea
              className="app-dialog-input"
              rows={4}
              value={value}
              placeholder={request.placeholder}
              aria-label={request.title || DEFAULT_TITLES.prompt}
              autoFocus
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit();
              }}
            />
          ) : (
            <input
              className="app-dialog-input"
              type={request.inputType ?? "text"}
              inputMode={request.inputType === "number" ? "decimal" : undefined}
              value={value}
              placeholder={request.placeholder}
              aria-label={request.title || DEFAULT_TITLES.prompt}
              autoFocus
              onFocus={(event) => event.target.select()}
              onChange={(event) => setValue(event.target.value)}
            />
          )
        ) : null}
        <div className="app-dialog-actions">
          {request.kind !== "alert" ? (
            <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={cancel}>
              {request.cancelLabel || "Cancel"}
            </button>
          ) : null}
          <button type="submit" className={`${mainButtonClass} px-3 py-1.5 text-sm`} autoFocus={!isPrompt}>
            {request.confirmLabel || (isPrompt ? "Save" : "OK")}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Renders the oldest waiting message box over everything else. AppShell mounts it once. */
export function AppDialogHost() {
  const request = useSyncExternalStore(subscribeAppDialogs, getActiveAppDialog, getActiveAppDialogOnServer);
  if (!request) return null;
  return <AppDialogBox key={request.id} request={request} />;
}
