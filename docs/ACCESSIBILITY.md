# Accessibility audit (WCAG 2.2 AA)

Audited on `main` at d590453 plus the earlier accessibility pass (PR #2). Two kinds of checks run:

- `npm run qa:a11y` drives the real app in Chrome at 320, 375, 768 and 1280 px and runs axe-core
  (WCAG 2.0, 2.1 and 2.2 A/AA rules, including colour contrast) on landing, manual-entry errors,
  upload, review, review-editing and results. It also walks the main path with the keyboard only.
- `client/tests/a11y-states.test.tsx` runs axe-core in jsdom (no contrast, no layout) plus behaviour
  tests for focus, live regions and labels.

Result of the automated pass: 0 axe violations on every screen and width, 0 horizontal overflow.
axe cannot judge the issues below, so they were found by reading the code and walking the flow.

| #   | Issue                                                                                                            | Severity | Evidence                                                         | Resolution                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Skip link was never the first Tab stop in development: StrictMode ran the focus effect on page load              | Medium   | Browser: first Tab landed on "Upload CBC PDF Report"             | `App.tsx` compares with the screen already shown instead of a first-render flag                     |
| 2   | Dropzone focus was invisible: the real file input is visually hidden and the ring never showed                   | High     | Computed style on the focused dropzone had no outline or ring    | Outline drawn on the dropzone with `:has(input:focus-visible)`                                      |
| 3   | Every row had buttons named only "Confirm", "Edit", "Exclude"                                                    | High     | Screen reader list of buttons gave 15 identical names for 5 rows | Names now include the test, for example "Confirm Hemoglobin value" (visible text stays in the name) |
| 4   | Status shown as raw codes (`UNVERIFIED`, `CONFIRMED`, `BELOW_RANGE`, `PENDING_REVIEW`)                           | Medium   | Screenshots of review and results at 320 px                      | Plain words ("Not checked yet", "Confirmed by you") plus an icon; codes in server text are replaced |
| 5   | Confirm, edit and exclude gave no spoken feedback and focus was lost after saving a correction                   | High     | Code review and browser run                                      | Per-row live region ("Hemoglobin confirmed by you."), failed saves are announced, focus returns     |
| 6   | Edit and add forms used bare spans, not labels                                                                   | Medium   | Spans next to inputs with `aria-label`                           | Real `<label for>`; edit form is a named form                                                       |
| 7   | Patient could run analysis with unchecked values and only find out on the results page                           | High     | Review screen allowed it with no warning                         | Progress line ("1 of 5 checked"), and a prompt before continuing. The safe choice has focus.        |
| 8   | Failed manual-entry validation did not move focus; removing a row dropped focus to the page                      | Medium   | Keyboard walk                                                    | Focus goes to the first invalid field, or to "Add CBC Row" after a removal                          |
| 9   | Upload status ("checking", "ready", "uploading") only appeared as a new element, which screen readers often miss | Medium   | Code review                                                      | One always-mounted live region                                                                      |
| 10  | Processing steps relied on icons and the whole section was a live region, so every update re-read everything     | Medium   | Code review                                                      | `aria-current="step"`, "(done)", "(in progress)", "(waiting)", one status line                      |
| 11  | No table of results. Values were only in cards and the summary lumped "Below / Above" together                   | Medium   | Results at 320 px                                                | Captioned table with row headers, outside-range values first, each row links to its card            |
| 12  | Small controls (Remove, review actions) were about 24 px tall                                                    | Low      | Computed size                                                    | Minimum height 36 px on those buttons                                                               |

## Not changed

- There is no chart in the product, so there is no chart to make accessible. The table is the
  accessible overview. A chart can be added later if the table is kept as its alternative.
- The "Temporary Session Active" pill is hidden below 640 px. The Start Over confirmation text and the
  session panel on the results page cover the same information.
- Colour contrast passed axe in Chrome on all screens. It was not measured with a hardware low-vision
  tool, and no screen reader (NVDA, VoiceOver) was run. Announcements were checked as DOM live
  regions only.
- Server-written medical text is not edited by this change. Only internal status codes inside it are
  swapped for words when shown.
