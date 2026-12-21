/** Dashboard Actions menu (for the selected stories): open state, submenu, position, and closing on outside click. */
import { useEffect, useRef, useState } from "react";
import type { BulkStorySubmenu } from "./helpers";

/** Actions menu state and handlers; closing the menu also closes its submenu. */
export const useBulkStoryMenu = () => {
  const [isBulkStoryMenuOpen, setIsBulkStoryMenuOpen] = useState(false);
  const [bulkStorySubmenu, setBulkStorySubmenu] = useState<BulkStorySubmenu | null>(null);
  const bulkStoryMenuRef = useRef<HTMLDivElement | null>(null);
  const bulkStoryMenuPanelRef = useRef<HTMLDivElement | null>(null);
  const bulkStoryButtonRef = useRef<HTMLButtonElement | null>(null);
  const [bulkStoryMenuPos, setBulkStoryMenuPos] = useState({ top: 0, left: 0 });

  // Closing the bulk story menu also closes its submenu (during render, not in an effect).
  if (!isBulkStoryMenuOpen && bulkStorySubmenu !== null) setBulkStorySubmenu(null);

  useEffect(() => {
    if (!isBulkStoryMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (bulkStoryMenuRef.current?.contains(target) || bulkStoryMenuPanelRef.current?.contains(target)) {
        return;
      }
      setIsBulkStoryMenuOpen(false);
      setBulkStorySubmenu(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [isBulkStoryMenuOpen]);

  useEffect(() => {
    if (!isBulkStoryMenuOpen || !bulkStoryButtonRef.current) {
      return;
    }
    const updatePosition = () => {
      const rect = bulkStoryButtonRef.current?.getBoundingClientRect();
      if (!rect) {
        return;
      }
      const menuWidth = 352;
      const menuHeight = 520;
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - menuWidth - 8);
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const top =
        spaceBelow >= menuHeight ? rect.bottom + 4 : Math.max(8, rect.top - menuHeight - 4);
      setBulkStoryMenuPos({ top, left });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isBulkStoryMenuOpen]);

  const closeBulkStoryMenu = () => {
    setIsBulkStoryMenuOpen(false);
    setBulkStorySubmenu(null);
  };

  const toggleBulkStorySubmenu = (submenu: BulkStorySubmenu) => {
    setBulkStorySubmenu((current) => (current === submenu ? null : submenu));
  };

  /** Close the Actions menu first so the UI unlocks before confirms / long work. */
  const runAfterBulkMenuClose = (action: () => void | Promise<void>) => {
    closeBulkStoryMenu();
    window.setTimeout(() => {
      void action();
    }, 0);
  };

  return {
    isBulkStoryMenuOpen,
    setIsBulkStoryMenuOpen,
    bulkStorySubmenu,
    bulkStoryMenuRef,
    bulkStoryMenuPanelRef,
    bulkStoryButtonRef,
    bulkStoryMenuPos,
    closeBulkStoryMenu,
    toggleBulkStorySubmenu,
    runAfterBulkMenuClose,
  };
};
