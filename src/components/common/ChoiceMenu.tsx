"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type ChoiceOption = { value: string; label: string };

type MenuBox = { top: number; left: number; width: number; maxHeight: number };

type ChoiceMenuProps = {
  value: string;
  options: ChoiceOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
  placeholder?: string;
};

/**
 * Opens a readable list for a short set of choices, instead of the browser's native menu.
 * @param value - Currently chosen option value.
 * @param options - Choices shown in the menu.
 * @param onChange - Called with the chosen value.
 * @param ariaLabel - Name of the control for assistive tech.
 * @param disabled - When true, the menu cannot open.
 * @param placeholder - Label shown when nothing is chosen.
 */
export function ChoiceMenu({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  placeholder = "Choose",
}: ChoiceMenuProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [box, setBox] = useState<MenuBox | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value) ?? null;

  const place = () => {
    const node = buttonRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const width = Math.max(rect.width, 220);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, openUp ? spaceAbove : spaceBelow));
    const top = openUp ? Math.max(8, rect.top - 6 - maxHeight) : rect.bottom + 6;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    setBox({ top, left, width, maxHeight });
  };

  useEffect(() => {
    if (!open) return;
    place();
    const current = options.findIndex((option) => option.value === value);
    setActiveIndex(current >= 0 ? current : 0);
    menuRef.current?.focus();
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onReflow = () => place();
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", onReflow);
    window.addEventListener("scroll", onReflow, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", onReflow);
      window.removeEventListener("scroll", onReflow, true);
    };
  }, [open, options, value]);

  useEffect(() => {
    if (!open || !box) return;
    menuRef.current?.focus();
  }, [open, box]);

  const choose = (next: string) => {
    setOpen(false);
    buttonRef.current?.focus();
    if (next !== value) onChange(next);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="choice-menu-trigger field-input flex min-w-0 items-center justify-between gap-2 px-2 py-1 text-left text-[13px] disabled:cursor-not-allowed disabled:opacity-60"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className={`min-w-0 truncate ${selected ? "" : "text-slate-500"}`}>
          {selected?.label ?? placeholder}
        </span>
        <span className={`choice-menu-chevron${open ? " is-open" : ""}`} aria-hidden />
      </button>
      {open && box
        ? createPortal(
            <div
              ref={menuRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-label={ariaLabel}
              className="choice-menu fixed z-[80] overflow-auto rounded-xl border py-1 shadow-lg outline-none"
              style={{ top: box.top, left: box.left, width: box.width, maxHeight: box.maxHeight }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveIndex((index) => Math.min(options.length - 1, index + 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveIndex((index) => Math.max(0, index - 1));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const option = options[activeIndex];
                  if (option) choose(option.value);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setOpen(false);
                  buttonRef.current?.focus();
                }
              }}
            >
              {options.map((option, index) => {
                const isSelected = option.value === value;
                return (
                  <button
                    key={`${option.value}-${option.label}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`choice-menu-option flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[13px] ${
                      index === activeIndex ? "is-active" : ""
                    }`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(option.value)}
                  >
                    <span className="min-w-0">{option.label}</span>
                    {isSelected ? <span className="shrink-0 text-[11px] font-semibold">Selected</span> : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
