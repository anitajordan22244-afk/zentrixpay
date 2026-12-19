# ApiDetailModal — Manual Visual Regression Checklist

Use this checklist to manually verify the visual states of `ApiDetailModal` until automated visual regression tests are in place. Run through it before merging changes that touch the modal, its children (`ErrorBanner`, skeleton loaders, endpoint list), or shared modal/scroll styles.

**Component:** `web/src/components/ApiDetailModal.tsx` (and related children)
**When to run:** Any PR that changes `ApiDetailModal`, its loading/error states, endpoint rendering, or modal layout/scroll behavior.
**Viewports to check:** Desktop (≥1280px) and a narrow viewport (~375px) for each state below.

---

## 1. Loading state (skeleton)

**How to reproduce**
- Open the modal for an API whose detail request is still in flight (e.g., throttle the network in DevTools to "Slow 3G", or open the modal immediately after page load before the request resolves).

**Expected visual behavior**
- Modal opens immediately with the header/title visible; body shows the skeleton placeholder (no layout jump when real content arrives).
- Skeleton blocks match the approximate size/shape of the eventual content (endpoint rows, description lines).
- No flash of empty white space, no "undefined"/"null" text, no raw error text.
- Skeleton respects the modal's `max-h-[90vh]` constraint and does not cause the modal to overflow the viewport.
- On narrow viewports, skeleton remains readable and does not overflow horizontally.

---

## 2. Error state (`ErrorBanner` with retry)

**How to reproduce**
- Force the detail request to fail (e.g., block the request in DevTools, or point the API at an invalid endpoint / simulate a 500).
- Open the modal for that API.

**Expected visual behavior**
- `ErrorBanner` is rendered inside the modal body with a clear, human-readable error message.
- A **Retry** action is visible and clearly styled as an interactive control.
- Clicking **Retry** re-triggers the request; while retrying, the banner is replaced by the loading skeleton (or a visible pending state) — no stale error text left on screen.
- If retry succeeds, the banner disappears and real content renders.
- If retry fails again, the banner reappears without duplicating or stacking multiple banners.
- Error banner does not overflow the modal or push the close button off-screen; it remains visible within `max-h-[90vh]`.

---

## 3. Empty endpoints state

**How to reproduce**
- Open the modal for an API that returns successfully but has **zero endpoints** (empty list).

**Expected visual behavior**
- A clear empty-state message is shown (e.g., "No endpoints" / equivalent copy) instead of a blank body.
- No skeleton remains visible, no error banner is shown, and no stray list chrome (empty table headers, orphaned dividers) appears.
- The empty state is vertically balanced within the modal and does not collapse the modal to an awkward height.
- Close button and header remain accessible.

---

## 4. Long content

### 4a. Many endpoints
**How to reproduce**
- Open the modal for an API with a large number of endpoints (e.g., 50+).

**Expected visual behavior**
- The modal body scrolls internally; the modal itself stays within `max-h-[90vh]` and does not grow past the viewport.
- Header (title + close button) remains visible/usable while the body scrolls (or scrolls predictably without trapping the user).
- Scrollbar appears inside the modal body, not on the page behind it.
- No horizontal overflow; long lists do not push the modal wider than its container.

### 4b. Long paths and descriptions
**How to reproduce**
- Open the modal for an API containing very long endpoint paths (e.g., deeply nested `/a/b/c/...` segments) and long multi-paragraph descriptions.

**Expected visual behavior**
- Long paths wrap or truncate gracefully (no horizontal scrollbar, no clipping mid-character, no overflow outside the modal).
- Long descriptions wrap within the modal width and remain readable; no text bleeding past the modal edge.
- Code/path styling (monospace, background) stays contained within its container.
- Vertical scrolling handles the combined height; content is not cut off at the bottom without a scroll affordance.

### 4c. Scroll within `max-h-[90vh]`
**How to reproduce**
- Combine many endpoints + long descriptions so content clearly exceeds the viewport height.

**Expected visual behavior**
- Modal height is capped at `90vh`; the body scrolls internally.
- Top and bottom of the modal remain within the viewport (no clipping of the close button or footer).
- Scrolling to the bottom reveals the last endpoint fully (no hidden content behind a sticky element).
- On narrow viewports, the `90vh` cap and internal scroll still hold.

---

## 5. Dark mode

**How to reproduce**
- Toggle the app to dark mode (theme switcher or `prefers-color-scheme: dark` in DevTools) and repeat states 1–4.

**Expected visual behavior**
- Modal background, borders, and text use dark-mode tokens; no light-mode surfaces leak through.
- Skeleton placeholders are visible against the dark background (sufficient contrast, not invisible or glaring).
- `ErrorBanner` text and retry button meet contrast expectations in dark mode; banner background is distinguishable from the modal body.
- Empty-state text is legible in dark mode.
- Scrollbar and focus rings remain visible in dark mode.
- Long content (paths, descriptions) retains readable contrast in dark mode.

---

## Sign-off

- [ ] Loading (skeleton) verified — desktop + narrow
- [ ] Error (`ErrorBanner` + retry) verified — desktop + narrow
- [ ] Empty endpoints verified — desktop + narrow
- [ ] Long content (many endpoints, long paths/descriptions, `max-h-[90vh]` scroll) verified — desktop + narrow
- [ ] Dark mode verified across all states above

> Note: This is a temporary manual checklist. Replace with automated visual regression tests (e.g., Playwright screenshots) when available.