# Audit splits: e2e suite, extraction, IPC contract, tab strip (2026-12-24)

Findings 55, 143, 152, 153 and 150 from the audit of 2026-12-23. This is the spec and the plan in one.
It follows the pattern of `2026-11-21-audit-splits.md`.

## Rule for all four

- **No behaviour change.** Every key, click, channel, message, timing and error path stays the same.
- Move code. Do not rewrite it. When a move needs a new parameter, pass it explicitly.
- One PR per part. Each passes the unit tests and the hidden e2e, and is installed on the owner's PC, before
  the owner is asked to merge it.
- Where a big file gets smaller, a size test keeps it from growing back (like `src/main/indexSize.test.ts`).

## 1. The e2e suite in more than one file (55)

Today: `tools/e2e/run.mjs` has 31,263 lines and 222 scenarios.

- `tools/e2e/harness.mjs`: launch, profile, seeds, `until`, `ok`, parking, reaping, and the state they share
  (the failure count, `EXTRA_ENV`, `EXTRA_ARGS`), behind functions, because an imported `let` cannot be assigned.
- `tools/e2e/scenarios/<area>.mjs`: the scenarios, moved an area at a time in this one PR: viewers, player,
  explorer, tabs, archives, bin, settings, phone, startup and hotkeys.
- `run.mjs` stays the entry point and holds the ordered run list. Names, order and filters stay the same, so
  `hidden.mjs`, `e2e:ui`, the CI gate and the docs' commands still work.
- Proof: the list of scenarios and the number of checks per scenario are equal before and after, and the full
  suite gives the same result as on `main`.
- Docs that say "scenarios go in run.mjs" are corrected.
- Size test: `run.mjs` under 1,000 lines, no scenario file over 6,000.

## 2. Extraction out of the IPC file (143)

Today: `src/main/ipc/archive.ts` has 846 lines in one closure. The code that decides where files land, and
that removes half-written ones, can only be reached by the e2e.

- `src/main/extractLanding.ts`: `landingDir` and `unwrapSingleFolder`. New unit tests: a taken name, the
  99-name limit, a wrapper with one folder, a wrapper with several items.
- `src/main/extractService.ts`: `extractWhole`, `extractDir`, `extractDirTemp` and the extract-all body. What
  they need (jobs, passwords, the temp folder) comes in as arguments. New unit tests: cancel half way removes
  only what this job made, and a failure leaves files that were there before.
- The handlers keep the path checks and the dialogs.

## 3. Types on both sides of the IPC channels (152, 153)

Today: 8 of about 156 page-to-main channels are checked by types on both sides. A comment in the preload
promises more than that.

- The comment is corrected.
- A test holds the list of channels that are not in `src/shared/ipcContract.ts` yet. The list may only get
  shorter, so every new channel needs its types.
- Three small areas move now as examples: folder icons, tabs and drag.
- The rest moves when an area is changed anyway. There is no single large migration.

## 4. The tab strip (150)

Today: `TabStrip.tsx` has 1,077 lines and one component does four jobs.

- `useIncomingTabHover.ts`: a tab from another window that hovers over this strip.
- `useStripReport.ts`: telling main where the strip and its tabs are.
- The gesture that carries and tears off a tab stays where it is. It shares too much state with the drawing,
  and moving it would risk the feature for little gain.

## Order

2, 3, 4, then 1. The e2e split goes last, so that the first three are tested by the suite as it is today,
and because it conflicts with any other branch that adds a scenario.
