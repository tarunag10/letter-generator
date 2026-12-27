# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Draft autosave/restore/reset no longer throw when `localStorage` is blocked; the app still
  renders and the status reports that autosave failed.
- Copy actions use a legacy `execCommand` fallback and report failure when no clipboard API is
  available instead of claiming success.
- Downloads attach the anchor to the document before clicking and revoke the blob URL after a
  tick (letter `.txt` and `.ics` calendar reminders).
- Deadline tracker and calendar reminder follow the selected request type and organisation
  (FOI 20 working days, SAR one month, organisation-specific adjustment windows).
- SAR one-month deadline clamps to the last day of the target month (31 January → 28 February),
  avoiding JavaScript month rollover into March.
- Complaint follow-up no longer prints "No date set" when the sent date is blank.
- Handoff pack uses the letter for the selected request type (FOI/SAR/complaint) instead of
  always generating a reasonable-adjustment letter.
- Export filenames are capped and strip path characters.
- Blank select values in a restored draft are ignored; unknown values fall back to defaults.
- Mobile header layout restores the grid after shared flex rules; theme toggle is a labelled
  44px pill rather than a clipped dot.
- Skip link moves focus to `#tool` (`tabindex="-1"`); ARIA labels on role-less divs given roles.
- Full MIT licence text restored (the file was a truncated stub).

### Added

- "Before you send" draft checks (blank name/contact/recipient/issue, invalid sent date or
  email, unfilled `{{tokens}}`) in a polite live region.
- Print stylesheet prints only the generated letter with an `@page` margin.
- Deterministic golden letter-output evals (`evals/run-evals.mjs`).
- Self-contained `src/ics.js`, `src/readability.js`, `src/evidence.js`, and fixed `src/theme.js`;
  `src/app.js` is a real module instead of a pre-built bundle.
- CSP and security headers in `vercel.json`; description/OG metadata in `index.html`.
- Static checks for labels, ids, ARIA references, skip-link focus, CSP-safe markup, local
  imports, `innerHTML`, and print CSS.
- `robots.txt`, `sitemap.xml`, canonical link, and Open Graph URL for the deployed site.
- CI runs the full `test`, `lint`, `check`, `eval`, and `build` gate.
- `README` development commands, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`,
  `CONTRIBUTING.md` checklist, Dependabot, PR template, and issue templates.

## [0.1.0] - 2026-09-26

### Added

- Initial browser-only letter generator: reasonable-adjustment, FOI, SAR, and complaint
  follow-up letters; response plans; action packs; draft autosave; copy/download/print/mailto;
  local action pack, handoff pack, ICS deadline, plain-English check, and evidence handoff.
