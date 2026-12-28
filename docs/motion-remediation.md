# RADAR motion and interaction remediation

27 December 2026 · Based on the ten release gates in `RADAR-Motion-Audit-2026-12-27.md`, against `1f732dc` plus the shared working tree. See also the [mobile tracker](mobile-remediation.md). The implementation retains Sapphire Glass, Radix, Recharts and the existing CSS utilities. No animation dependency was added.

**Status** — All ten changes are implemented locally. The interaction checks use Chromium with fictional data. Gate 8 remains open for frame timing. Gate 9 still needs confirmation against a disposable integration tenant. No production deployment was made.

## Implementation and verification

| Order   | Implementation                                                                                                                                                                                                                                          | Evidence and remaining checks                                                                                                                                                                         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 · 1  | Replaced counting and duplicate accessible values with one formatted text node. Removed the counter hook. Currency keeps its original sign.                                                                                                             | `numbers` samples text mutations on Laporan Saya → Dashboard → Laporan Tim, role changes and 20 changes of month with 2× CPU throttling.                                                              |
| P1 · 2  | Removed scroll-gated report content. Activity and Certification pagination focus the named results region below the sticky bar and retain URL history.                                                                                                  | `report` and `paging` exercise both Tab directions, page 2, last, first and Back. Widths are 390, 1366 and 1402 px. Narrow pagination uses the mobile team's page selector.                           |
| P1 · 3  | Controlled overlays save their opener and fall back to the destination heading. The mobile rail starts at the active link. Project details retain their keyed body, inert during exit, within the current access scope.                                 | `overlay` checks search, notifications, activity, AI and project cancellation by keyboard and pointer, Back, mobile navigation and a missing deep link. `interrupt` checks changing projects.         |
| P1 · 4  | Anchored the command input to the visual viewport, bounded the results scroller and retained the 250 ms debounce.                                                                                                                                       | `search` checks the input and close button within 2 px on desktop and phone, keyboard scrolling, a partial 503, a late result, empty results and a 360 px high viewport.                              |
| P2 · 5  | Removed requested-path remounts. Access changes still reset the route subtree. Navigation owns the delayed 200 ms bar. Lists own their single loading state. Reports identify the retained period. Inbox keeps filter controls mounted during requests. | `loading` checks first-row and heading positions during delayed navigation, a filter error and retry.                                                                                                 |
| P2 · 6  | CSS covers portals, pseudo-elements and reduced-motion changes. Chart animations follow the OS setting. Pending labels remain available without spinners.                                                                                               | `reduced` switches preferences while running and checks the rail, tooltip, search, project sheet, Settings switch, report and idle state.                                                             |
| P2 · 7  | Shared control, dialog and sheet timings replace per-caller variants. AI reserves its space while loading and accepts Escape when focus is inside the desktop panel. Selection changes text and fill together.                                          | `interrupt` exercises 50, 100 and 180 ms requests, one active dialog, cleanup, return focus and the second record.                                                                                    |
| P2 · 8  | Rail geometry changes once. Skeletons stay static. Only the Tanya RADAR AI trigger has a looping accent. Chart marks use short transitions without row staggering.                                                                                      | `rail` records 20 warm toggles on the synthetic dashboard at 1366 × 768. The motion-cost test allows the loading bar and the AI orbit.                                                                |
| P2 · 9  | Row saves retain drafts on error and report progress locally. Notification cache updates wait for confirmation. Inbox approval keeps an adjacent action reachable. The single dirty-form dialog preserves the field and its location.                   | `motion-outcomes-smoke` simulates 3 s responses, double activation, a 403, correction and retry. `recovery` covers timeout and inline cancellation. `mobile-smoke` covers dirty dismissal and resume. |
| P3 · 10 | Large disclosures update immediately. The Team viewport compensates for branch width changes. Radio controls commit selection and focus together on a brief arrow press.                                                                                | `disclosures` checks Funnel charts, deal details, Inbox evidence, Team and desktop Hoshin columns. Local trigger drift budget is 4 px.                                                                |

## Browser evidence

The 27 motion scenarios and two simulated Inbox outcomes passed their functional assertions across targeted runs. Timing budgets are evaluated separately below. The main series ran against `index-DQIFytQe.js`. The focus follow-up used `index-DfflBybM.js` for the shared overlay checks, then `index-D992bEnb.js` for the final search-only adjustment. All three were optimized synthetic previews. Concurrent mobile and dashboard work stayed in the shared tree.

- `search-detail` reproduced a lost opener when switching from search to activity detail and an Escape race with the closing palette. The two panels now share a return target and replace each other immediately. Direct Escape and Back to search → Escape both restored the page control at 390 and 1402 px. Back to search restored the query and focused the input.
- After the concurrent report update, the development preview passed `report` at all three widths and `period` at 390 and 1402 px. A 390 px check with a synthetic empty month and earlier trend data also kept the selected metric visible and focused after ArrowRight.
- TypeScript passed. The motion cost, notification panel, notification cache and report month suites passed 47 tests in four files. The optimized preview build emitted a chunk-size warning. No package or lockfile changed for motion.

- The report reached 138 directly after switching from the personal 22. With synthetic values of 0, 19, 3, 84 and 6 repeated four times, no sampled count fell outside the response values. The rupiah formatter preserved −123,456. The final ten period changes used reduced motion.
- The report traversal covered 17 Tab and 17 reverse Tab presses at each viewport, with dark preference at 1402 × 876. The desktop and phone search runs included a late response after the term changed. At fixed viewport the input and close control stayed within the 2 px limit.
- On the optimized preview (`index-DQIFytQe.js`, `index-DKookQj7.css`), the `period` check held the new report response at 390 and 1402 px. The deck retained the original month, identified the requested month and stayed within 2 px through the update. Focus stayed on the previous-month control.
- The shared browser reproduced the original `zzzxq` search with a stationary input and close button. The `navigation` test also covers Ctrl+K → type → Escape → Ctrl+K after 50, 100 and 180 ms. The input starts empty on re-entry, including when Radix reuses the closing dialog. Returning from search details still uses the saved search position. The same test navigates Activity → Funnel → Certifications → Back with a pending request and checks the destination heading.
- The `surfaces` test read computed entrance durations of 170 ms for Activity, 220 ms for project details, and 120 ms each for Funnel filters, Team actions and the dashboard role selector. Both scrims matched their panels. Escape restored each trigger. Entering a team from Settings focused the page heading. Ctrl+B preserved the active sidebar link under reduced motion.
- The table shows the absolute difference in CSS pixels between the top of the first skeleton row and the first loaded row. Activity waited at least 3 s and the others at least 800 ms. A response gate kept each placeholder present until measurement. Both widths also exercised a 100 ms failing Activity search and retry, without a navigation bar during the filter change.

| Width | Funnel | Activity | Certifications | Inbox |
| ----- | -----: | -------: | -------------: | ----: |
| 1366  |      0 |     1.42 |              0 |     0 |
| 390   |      0 |     2.84 |              0 |     0 |

- Both Inbox approval and edit kept their button width and recovery paths through a simulated 403. Approval moved focus to another row and produced one toast with no running animation in reduced mode. The notification timeout produced a local alert and one request despite double activation. The retry cleared it. A synthetic editable Distributor cell preserved its failed draft and restored the original value on cancellation. The mobile run covered 80 dirty-form dismissals and resumes at 320, 360, 390 and 430 px.

## Performance gate

The following optimized measurements predate the restored AI accent. Every series used 20 warm dashboard toggles at 1366 × 768. The first frame after a scripted click approximates feedback. The frame interval uses subsequent animation-frame timestamps. Both measures vary with machine load and rendering conditions.

| Series                                  | p95 first frame | p95 interval |
| --------------------------------------- | --------------: | -----------: |
| Audit target                            |         ≤100 ms |       ≤20 ms |
| Earlier build during concurrent work    |          284 ms |       300 ms |
| Updated build during concurrent work    |          165 ms |       200 ms |
| Updated build, isolated, default motion |           82 ms |       100 ms |
| Updated build, isolated, reduced motion |           34 ms |        67 ms |

The isolated pair recorded exactly two widths per toggle, zero idle infinite animations and no observed long tasks. First feedback met the proposed budget. The frame interval missed it in both modes. In a separate browser-only diagnostic, suppressing just the chevron rotation still produced a 150 ms p95 interval. This does not establish a cause. Retest on a reference laptop and phone with a production build, record cold loads separately, and capture a rendering trace before attributing the remaining delay to script, layout or paint.

### Tanya RADAR AI accent

The requested 5.6 s orbit is the only idle animation allowed on the dashboard. A single transform moves a masked highlight around the top-bar button. The hover glow uses the same highlight. The compact phone version retains its 44 px target. Reduced motion disables the orbit.

Chromium screenshots at 1366 and 390 px showed the moving highlight at two positions. Toggling the preference live left the button dimensions unchanged. Opening AI and dismissing it with Escape returned focus to the trigger. The development preview recorded one idle orbit by default and none with reduced motion. Its rail p95 feedback and frame interval were 378 / 117 ms and 102 / 100 ms respectively. Those development timings include concurrent activity and cannot isolate the cost of the glow. The three focused motion-cost tests passed.

## Reproduction

Use a local [fictional preview](../preview/README.md). Build and serve it in one terminal, then run the checks in another. The smoke scripts block external requests and persistent writes. The outcome checks replace responses in browser memory.

```sh
npx vite build --config preview/vite.config.ts
npx vite preview --config preview/vite.config.ts --host 127.0.0.1 --port 4198 --strictPort
```

```sh
node scripts/motion-smoke.mjs http://127.0.0.1:4198
node scripts/motion-outcomes-smoke.mjs http://127.0.0.1:4198
node scripts/mobile-smoke.mjs http://127.0.0.1:4198
npx vitest run --maxWorkers=1 test/unit/motion-cost.test.ts test/unit/notification-panel.test.tsx test/unit/notifications.test.ts test/unit/report-month.test.ts
```

The first script accepts an optional final scenario name or regular expression. Browser checks use Chromium and fictional data. Emulated touch and viewport changes do not verify Safari, a native keyboard, assistive-technology speech or physical-device frame budgets. Live permissions, authentication, integrations, persistence and field CLS require separate verification.
