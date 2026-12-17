# Web keyboard shortcuts

Issue [#422](https://github.com/anitajordan22244-afk/zentrixpay/issues/422) adds a
small help dialog so the web app's keyboard shortcuts are discoverable.

## Shortcuts

| Key   | Action                                                |
| ----- | ----------------------------------------------------- |
| `?`   | Open the keyboard shortcuts dialog                    |
| `1`   | Switch to Browse APIs                                 |
| `2`   | Switch to My access                                   |
| `3`   | Switch to Sell your API                               |
| `Esc` | Close the keyboard shortcuts dialog or another dialog |

The same list is shown in the dialog. Open it from the **Help** button in the
header or by pressing `?`.

## Scope and limits

- Shortcuts work only when focus is not in an input, textarea, select, or any
  editable element.
- Global shortcuts are ignored while the API details or Try it modal is open.
  `Esc` closes the keyboard shortcuts dialog and the Try it modal.
- No shortcut is bound to a payment or destructive action, and no shortcut
  requires a modifier key.
- The dialog is keyboard accessible: focus moves into it on open, stays inside
  it with Tab / Shift+Tab, and returns to the previously focused element when it
  closes.

## Implementation

- [`web/src/components/KeyboardShortcutsDialog.tsx`](../web/src/components/KeyboardShortcutsDialog.tsx)
  — dialog markup, focus handling, and Escape / Tab trapping.
- [`web/src/App.tsx`](../web/src/App.tsx) — global `?` and `1` / `2` / `3`
  handler, Help button, and modal gating.
- [`web/src/i18n/locales/en.json`](../web/src/i18n/locales/en.json) and
  [`web/src/i18n/locales/es.json`](../web/src/i18n/locales/es.json) — dialog
  strings.
- [`web/src/App.test.tsx`](../web/src/App.test.tsx) — integration tests for the
  dialog, tab switching, typing guard, and modal guard.

## Related docs

- [Web i18n coverage](web-i18n-coverage.md)
