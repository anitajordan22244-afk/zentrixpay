import React, { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

interface Props {
  onClose: () => void;
}

interface Shortcut {
  keys: string[];
  labelKey: string;
}

const SHORTCUTS: Shortcut[] = [
  { keys: ["?"], labelKey: "shortcuts.open_help" },
  { keys: ["1"], labelKey: "app.tab_browse" },
  { keys: ["2"], labelKey: "app.tab_access" },
  { keys: ["3"], labelKey: "app.tab_provide" },
  { keys: ["Esc"], labelKey: "shortcuts.close_dialog" },
];

export function KeyboardShortcutsDialog({ onClose }: Props) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement;
    dialogRef.current?.focus();
    return () => previousFocusRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
        ) ?? [],
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyboard-shortcuts-title"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl outline-none dark:bg-gray-800"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2
              id="keyboard-shortcuts-title"
              className="text-lg font-semibold text-gray-900 dark:text-gray-100"
            >
              {t("shortcuts.title")}
            </h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {t("shortcuts.description")}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("shortcuts.close")}
            onClick={onClose}
            className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            ×
          </button>
        </div>

        <ul className="divide-y divide-gray-100 dark:divide-gray-700">
          {SHORTCUTS.map((shortcut) => (
            <li key={shortcut.labelKey} className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-sm text-gray-700 dark:text-gray-200">
                {t(shortcut.labelKey)}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {shortcut.keys.map((key) => (
                  <kbd
                    key={key}
                    className="rounded border border-gray-300 bg-gray-50 px-2 py-0.5 font-mono text-xs font-semibold text-gray-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200"
                  >
                    {key}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">{t("shortcuts.footnote")}</p>
      </div>
    </div>
  );
}
