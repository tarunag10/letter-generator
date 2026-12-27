# Security Policy

## Scope

`letter-generator` is a static, browser-only site. All letter generation runs locally;
there is no backend, database, account system, or analytics. In scope:

- Stored or reflected cross-site scripting (XSS) in the page, preview, print view, or downloads.
- Content-Security-Policy or header regressions in `vercel.json`.
- Draft/evidence data leaking between users or being sent to a third party.
- Unsafe filename generation or download handling.
- Dependency vulnerabilities in the dev/test toolchain (`jsdom`).

## Reporting a vulnerability

Open a GitHub issue at <https://github.com/tarunag10/letter-generator/issues> with:

- a short description and reproduction steps,
- the browser/version (if UI related),
- any suggested fix.

Do not include real personal data, medical details, or account numbers in a public report.
Please allow a reasonable period for a fix before public disclosure.

## Supported versions

The `main` branch and the currently deployed site are supported. Older commits are not
separately patched.
