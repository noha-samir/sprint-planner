/**
 * In-app message boxes that replace the browser's alert, confirm and prompt. Any client code asks with showAlert,
 * showConfirm or showPrompt and awaits the answer; AppDialogHost (mounted once by AppShell) shows them one at a time
 * as a modal over the page. Browser-safe, no React.
 */

/** What a message box shows. A plain string is the message with the default title. */
export type AppDialogOptions = {
  /** Bold first line. Defaults by kind: "Message", "Are you sure?", "Enter a value". */
  title?: string;
  /** Body text; line breaks are kept. */
  message?: string;
  /** Main button. Defaults: "OK" for messages and questions, "Save" for typed values. */
  confirmLabel?: string;
  /** Second button (questions and typed values). Defaults to "Cancel". */
  cancelLabel?: string;
  /** "danger" paints the main button red (remove, hide, replace). */
  tone?: "default" | "danger";
  /** Typed value only: starting text, placeholder, number box, several lines. */
  defaultValue?: string;
  placeholder?: string;
  inputType?: "text" | "number";
  multiline?: boolean;
};

/** One message box waiting to be shown or answered. */
export type AppDialogRequest = AppDialogOptions & {
  id: number;
  kind: "alert" | "confirm" | "prompt";
};

type Pending = { request: AppDialogRequest; resolve: (value: boolean | string | null) => void };

let queue: Pending[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

const enqueue = (
  kind: AppDialogRequest["kind"],
  options: string | AppDialogOptions,
): Promise<boolean | string | null> =>
  new Promise((resolve) => {
    const base = typeof options === "string" ? { message: options } : options;
    queue = [...queue, { request: { ...base, kind, id: nextId++ }, resolve }];
    emit();
  });

/** Lets AppDialogHost re-render when a box is added or answered. */
export const subscribeAppDialogs = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The box on screen now (the oldest unanswered one), or null. */
export const getActiveAppDialog = (): AppDialogRequest | null => queue[0]?.request ?? null;

/** Nothing is shown during server rendering. */
export const getActiveAppDialogOnServer = (): AppDialogRequest | null => null;

/**
 * Answers a box and shows the next one.
 * @param id - The box's id.
 * @param value - True/false for a question, the typed text or null for a typed value; ignored for a message.
 */
export const answerAppDialog = (id: number, value: boolean | string | null): void => {
  const pending = queue.find((item) => item.request.id === id);
  if (!pending) return;
  queue = queue.filter((item) => item !== pending);
  emit();
  pending.resolve(value);
};

/** Shows a message with one OK button; resolves when it is closed. */
export const showAlert = async (options: string | AppDialogOptions): Promise<void> => {
  await enqueue("alert", options);
};

/** Asks a yes/no question; resolves true for the main button, false for Cancel, Escape or a click outside. */
export const showConfirm = async (options: string | AppDialogOptions): Promise<boolean> =>
  (await enqueue("confirm", options)) === true;

/** Asks for a typed value; resolves the text (as typed) or null when cancelled. */
export const showPrompt = async (options: string | AppDialogOptions): Promise<string | null> => {
  const value = await enqueue("prompt", options);
  return typeof value === "string" ? value : null;
};
