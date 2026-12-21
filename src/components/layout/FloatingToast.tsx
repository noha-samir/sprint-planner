"use client";

/** Notifications float in the bottom-right corner, so the page never moves when one appears. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const TOAST_HOST_ID = "app-toast-host";

const subscribeNever = () => () => {};
const getHost = () => document.getElementById(TOAST_HOST_ID);
const getHostOnServer = () => null;

/** Where the toasts go; AppShell renders it once. */
export function ToastHost() {
  return <div id={TOAST_HOST_ID} className="toast-host" />;
}

type ToneProps = { tone: "success" | "error" | "info"; text: string };

/** The × that closes a toast. Every toast that stays on screen shows one. */
export function ToastDismissButton({ onClick, label = "Dismiss notification" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="message-toast-dismiss" aria-label={label} title="Close" onClick={onClick}>
      ×
    </button>
  );
}

/**
 * Shows its children as a floating toast. The children show the × (ToastDismissButton).
 * With `autoHideMs`, `onDismiss` also runs on its own after that long.
 * Give the toast a `key` of its message so a new message starts a new timer.
 */
export function FloatingToast({
  children,
  onDismiss,
  autoHideMs,
}: {
  children: React.ReactNode;
  onDismiss?: () => void;
  autoHideMs?: number;
}) {
  const host = useSyncExternalStore(subscribeNever, getHost, getHostOnServer);
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    if (!autoHideMs) return;
    const timer = window.setTimeout(() => dismissRef.current?.(), autoHideMs);
    return () => window.clearTimeout(timer);
  }, [autoHideMs]);

  const toast = <div className="floating-toast">{children}</div>;
  if (!host) return <div className="toast-host">{toast}</div>;
  return createPortal(toast, host);
}

/** A plain one-line toast: green for success, red for errors, blue for info. */
export function MessageToast({
  tone,
  text,
  onDismiss,
  autoHideMs,
}: ToneProps & { onDismiss?: () => void; autoHideMs?: number }) {
  return (
    <FloatingToast onDismiss={onDismiss} autoHideMs={autoHideMs}>
      <div className={`message-toast message-toast-${tone}`} role={tone === "error" ? "alert" : "status"}>
        <p className="min-w-0 flex-1">{text}</p>
        {onDismiss ? <ToastDismissButton onClick={onDismiss} /> : null}
      </div>
    </FloatingToast>
  );
}
