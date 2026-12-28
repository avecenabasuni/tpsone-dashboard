# RADAR mobile remediation

This tracks the 33 findings from the 27 December 2026 mobile audit. The acceptance checks use the fictional preview. Production permissions, server-side validation, storage and external services remain outside that preview.

## Verification

Build the [local preview](../preview/README.md), serve its output with an SPA fallback on loopback and run the following command with that server's URL.

```sh
node scripts/mobile-smoke.mjs http://127.0.0.1:5173
```

The script launches touch-enabled Chromium at 320 × 568, 360 × 800, 390 × 844 and 430 × 932. It blocks outbound requests and API writes. It checks five focused fields at reduced heights, clean dismissal, sidebar navigation, draft recovery, report history and metric selection. It expects the preview's multi-team administrator and populated reports.

For the broader review we also exercised the 17 routes, five application roles, tenant and division scopes, guest redirects and auxiliary states at those widths plus 768 × 1024 and 1440 × 900. These were browser simulations using the built frontend. Role fixtures replaced the viewer response. Team switching used an in-memory response. The two-candidate Google batch and editable Kanban records were synthetic.

### Regression results

- All 888 rendered cases had a heading, a loaded font, no document-wide horizontal overflow and no uncaught page errors. The 132 focused workflow checks and 80 draft trials passed across the remediation builds.
- Production build and TypeScript checks passed. Vite warned about large chunks and third-party annotations.
- The initial Vitest run passed 1,430 tests, skipped 52 after an attachment-suite setup timeout and failed one outdated animation expectation. All 52 attachment tests passed on retry. The motion test now guards against a continuously animated AI button and passed alongside the team comparison, report month and pagination tests. These were targeted retries.
- The matrix represents the preview build under review. Concurrent dashboard and motion work continued in the shared working tree. Inbox interactions and delayed staff dashboard rendering were checked again against the development preview.

## Changes and observed results

| Audit | Surface                            | Change and check                                                                                                                                                                                                                      |
| ----- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1    | Project form                       | A scrollable body keeps notes above the footer after reducing the viewport to 329, 464, 490 or 541px high.                                                                                                                            |
| F2    | Activity form                      | The summary remained visible while editing. Continuing after a discard prompt restored focus and the text.                                                                                                                            |
| F3    | Training form                      | Name, issuer and date stayed inside the visible form. An empty name showed its validation message above the actions.                                                                                                                  |
| F4    | Team comparison                    | Division totals stack on narrow screens and wrap without ellipsis. Both rupiah multipliers remained readable at 320px and with 125% text. This comparison reports rupiah. The dashboard currency toggle was checked separately.       |
| F5    | Settings                           | Mobile rows show identifying details and an action menu. Product edit, customer merge and salesperson merge opened without sideways scrolling. Duplicate product names retain their team.                                             |
| F6    | Largest deals                      | Wrapping owner, month and product lines distinguish the two Retail 178 entries for December 2026 and March 2027.                                                                                                                      |
| F7    | Follow-up queue                    | The URL carries the group and period. History-entry state restores expanded rows and focus. Back was checked for Project, POC lama and Sertifikat, including after reload.                                                            |
| F8    | Sidebar                            | A scroll cue reveals remaining destinations. Close returns to the trigger and selecting a route dismisses the sheet.                                                                                                                  |
| F9    | Team scope                         | One scroller reaches the last team, including at 568 × 320.                                                                                                                                                                           |
| F10   | Team actions                       | The 44px checkbox label toggles membership. The separate single-team action selects only that team. The last selected team cannot be unchecked.                                                                                       |
| F11   | Metrics                            | Four choices appear in two rows at 320 and 360px, and in one row at 390 and 430px with standard text. Larger text can reflow.                                                                                                         |
| F12   | Weekly report                      | The name and total form a disclosure. Opening it shows all five date ranges. Larger screens retain the grid.                                                                                                                          |
| F13   | Brands and stages                  | Qualifiers and amounts wrap onto separate lines below 390px. Bars and labels use the same data as before.                                                                                                                             |
| F14   | Follow-up rows                     | Identifiers wrap, the row opens the record and footer actions have a minimum height of 40px.                                                                                                                                          |
| F15   | Funnel                             | The first result and stage or the empty message fit at 320 × 568. Switching views preserved filters and the Kanban column.                                                                                                            |
| F16   | Funnel and customers               | Phones can jump to a ten-record batch near the top. Reload retained page 76 of 76 with six projects and page 14 of 14 with eight customers. Existing project links with an explicit page and no size retain their original page size. |
| F17   | Advanced filters                   | A scrollable sheet separates fields from actions. The last field and label stayed visible and Done restored the Funnel trigger.                                                                                                       |
| F18   | Kanban                             | Bundle details and move controls are visible on touch. Opening the move menu showed five alternatives and issued no move.                                                                                                             |
| F19   | Activity and certification filters | Sheets leave results in place. Active chips and counts identify the result set. An activity filter survived reload and clearing removed the URL criterion.                                                                            |
| F20   | Record links                       | Dedicated 44px project and owner targets opened the corresponding project and profile without entering edit mode.                                                                                                                     |
| F21   | Google batch                       | Bulk actions appear on selection. Two eligible candidates yielded a save count of two. The controls scroll with the list.                                                                                                             |
| F22   | Candidate fields                   | Summary, certificate name and issuer use persistent labels. The four fields in the mixed batch each had one associated label.                                                                                                         |
| F23   | Update Inbox                       | Approval and editing remain separate. Secondary decisions expand in place and can be closed without obscuring the source.                                                                                                             |
| F24   | Add team member                    | Required identity fields come first. Assignments precede optional details. The first validation error stayed visible at short heights.                                                                                                |
| F25   | Settings switches                  | The division and expanded member controls have linked activation areas of at least 44 × 44px.                                                                                                                                         |
| F26   | Staff dashboard                    | Loading placeholders reserve the KPI, tasks and POC positions. Delaying metrics and tasks independently moved the measured headings by at most 2px at 390, 768 and 1440px.                                                            |
| F27   | Certification recap                | Phone rows identify each status next to its count. Reviewers can reveal zero-activity members. Larger grids retain headings while scrolling.                                                                                          |
| F28   | Certification pages                | Previous and next remain inside both gutters with 40px targets. First, intermediate and final pages showed the correct disabled directions.                                                                                           |
| F29   | Hoshin Plan                        | Shared grid rows align amounts despite wrapped labels. The picker, source and currency retain the fiscal context.                                                                                                                     |
| F30   | Team settings                      | The section picker and Back link remain available. The first team member and action fit together at 320px. Desktop columns remain visible.                                                                                            |
| F31   | Overlay controls                   | Phone close and search-return controls have 44px targets. Edge taps dismissed clean forms and restored the previous search query.                                                                                                     |
| F32   | Release notes                      | The first search instruction names the magnifying glass. Keyboard shortcuts follow it.                                                                                                                                                |
| F33   | Unsaved activity                   | Dismissal reads current field values. Escape, close, backdrop and browser Back each passed 20 immediate or delayed trials across the four phones. No changed draft disappeared without confirmation.                                  |

## Release checks still requiring devices or services

- On iOS Safari and Android Chrome, repeat the reduced-height form scenarios with real keyboards, browser chrome, cutouts, landscape rotation and the home indicator. Check the caret and validation text while typing several lines.
- Repeat edits, merges, role changes, approvals, imports and Kanban moves on disposable records in an authorized staging tenant. Confirm permission enforcement, persistence after reload and error recovery. The preview does not implement product suggestions and can return HTTP 501 for that request.
- The browser exercise used Chromium. It does not establish WebKit or Firefox behavior, hardware touch accuracy, or screen-reader output.
