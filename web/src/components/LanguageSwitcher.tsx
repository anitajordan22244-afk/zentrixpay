import React, { useRef } from "react";
import { useTranslation } from "react-i18next";

export function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);

  const toggleLanguage = () => {
    const next = i18n.language === "en" ? "es" : "en";
    i18n.changeLanguage(next);
    // Preserve focus on the control after toggling the language.
    buttonRef.current?.focus();
  };

  const label = i18n.t("language.switch_to");

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={toggleLanguage}
      aria-label={label}
      title={label}
      className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 dark:focus-visible:ring-offset-gray-900"
    >
      {label}
    </button>
  );
}