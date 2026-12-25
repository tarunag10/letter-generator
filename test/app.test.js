import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const DRAFT_KEY = 'open-access-uk:letter-generator:draft';

let loadCount = 0;

function defineGlobal(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

async function loadApp({ storage = {} } = {}) {
  const dom = new JSDOM(html, { url: 'https://letter-generator.test/', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;

  for (const [key, value] of Object.entries(storage)) window.localStorage.setItem(key, value);

  const state = {
    window,
    document,
    clipboardWrites: [],
    downloads: [],
    printCalls: 0
  };

  Object.defineProperty(window.navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        state.clipboardWrites.push(text);
      }
    },
    configurable: true
  });
  window.print = () => {
    state.printCalls += 1;
  };
  window.HTMLAnchorElement.prototype.click = function click() {
    state.downloads.push({ href: this.getAttribute('href'), download: this.getAttribute('download') });
  };

  defineGlobal('window', window);
  defineGlobal('document', document);
  defineGlobal('localStorage', window.localStorage);
  defineGlobal('navigator', window.navigator);
  defineGlobal('FormData', window.FormData);
  defineGlobal('Blob', window.Blob);
  globalThis.URL.createObjectURL = (blob) => `blob:mock/${blob.size}`;
  globalThis.URL.revokeObjectURL = () => {};

  loadCount += 1;
  await import(`../src/app.js?load=${loadCount}`);
  return state;
}

function fill(doc, selector, value) {
  const field = doc.querySelector(selector);
  field.value = value;
  field.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  return field;
}

function click(doc, selector) {
  const button = doc.querySelector(selector);
  assert.ok(button, `missing ${selector}`);
  button.click();
  return button;
}

test('initialises form selects, preview, guidance, mailto link, and deadline tracker', async () => {
  const { document: doc } = await loadApp();

  const requestTypes = [...doc.querySelectorAll('#requestType option')].map((o) => o.value);
  assert.ok(requestTypes.includes('reasonable-adjustment'));
  assert.ok(doc.querySelectorAll('#organisationType option').length >= 8);
  assert.ok(doc.querySelectorAll('#issueType option').length > 3);

  const preview = doc.querySelector('#preview');
  assert.match(preview.textContent, /Dear Admissions Team/);
  assert.match(preview.textContent, /Equality Act 2010/);

  const email = doc.querySelector('#emailLetter');
  assert.match(email.getAttribute('href'), /^mailto:access(%40|@)example\.org\?/);

  const guidance = doc.querySelector('#selected-guidance');
  assert.match(guidance.textContent, /Action checklist/);
  assert.match(guidance.textContent, /Recommended response window/);

  assert.ok(doc.querySelectorAll('#current-guidance article').length > 0);
  assert.match(doc.querySelector('#deadline-tracker').textContent, /Estimated response-by date: 2026-/);
});

test('updating form fields regenerates the letter, mailto link, and guidance', async () => {
  const { document: doc } = await loadApp();

  fill(doc, '#requestType', 'foi');
  fill(doc, '#recipient', 'FOI Team');
  fill(doc, '#issue', 'Copies of housing repair policy documents');

  const preview = doc.querySelector('#preview');
  assert.match(preview.textContent, /Dear FOI Team/);
  assert.match(preview.textContent, /Freedom of Information Act 2000/);
  assert.match(doc.querySelector('#selected-guidance').textContent, /Freedom of Information/);
  assert.match(doc.querySelector('#emailLetter').getAttribute('href'), /^mailto:access(%40|@)example\.org\?/);
});

test('renders user text as plain text in the preview without HTML injection', async () => {
  const { document: doc } = await loadApp();
  fill(doc, '#issue', '<img src=x onerror="window.injected=1"> & <b>bold</b>');

  const preview = doc.querySelector('#preview');
  assert.equal(preview.querySelectorAll('img, b').length, 0);
  assert.ok(preview.textContent.includes('<img src=x onerror="window.injected=1"> & <b>bold</b>'));
});

test('autosaves draft state on input and restores it on next load', async () => {
  const first = await loadApp();
  fill(first.document, '#recipient', 'Draft Recipient');
  fill(first.document, '#issue', 'draft issue text');

  const saved = JSON.parse(first.window.localStorage.getItem(DRAFT_KEY));
  assert.equal(saved.recipient, 'Draft Recipient');
  assert.equal(saved.issue, 'draft issue text');
  assert.equal(first.document.querySelector('#status').textContent, 'Draft autosaved locally in this browser.');

  const second = await loadApp({ storage: { [DRAFT_KEY]: first.window.localStorage.getItem(DRAFT_KEY) } });
  assert.equal(second.document.querySelector('#recipient').value, 'Draft Recipient');
  assert.equal(second.document.querySelector('#issue').value, 'draft issue text');
  assert.match(second.document.querySelector('#preview').textContent, /Dear Draft Recipient/);
});

test('ignores corrupt stored drafts without throwing', async () => {
  const { document: doc } = await loadApp({ storage: { [DRAFT_KEY]: '{not json' } });
  assert.equal(doc.querySelector('#recipient').value, 'Admissions Team');
  assert.match(doc.querySelector('#preview').textContent, /Dear Admissions Team/);
});

test('clearing the saved draft resets defaults and removes storage', async () => {
  const { document: doc, window } = await loadApp();
  fill(doc, '#recipient', 'Temporary Name');
  assert.ok(window.localStorage.getItem(DRAFT_KEY));

  click(doc, '#resetDraft');
  assert.equal(window.localStorage.getItem(DRAFT_KEY), null);
  assert.equal(doc.querySelector('#recipient').value, 'Admissions Team');
  assert.equal(doc.querySelector('#organisationType').value, 'university');
  assert.equal(doc.querySelector('#issueType').value, 'exams');
  assert.equal(doc.querySelector('#status').textContent, 'Saved draft cleared from this browser.');
});

test('copy button, submit, and action packs write to the clipboard', async () => {
  const state = await loadApp();
  const { document: doc } = state;

  click(doc, '#copyLetter');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(state.clipboardWrites.at(-1), doc.querySelector('#preview').textContent);
  assert.equal(doc.querySelector('#status').textContent, 'Letter copied locally. Nothing was sent to a server.');

  click(doc, '#copyLocalActionPack');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(state.clipboardWrites.at(-1), /Local action pack|Action plan|Response plan/i);

  click(doc, '#copyHandoffPack');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(state.clipboardWrites.at(-1), /Handoff|Letter/i);

  const writesBeforeSubmit = state.clipboardWrites.length;
  doc.querySelector('form').dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(state.clipboardWrites.length, writesBeforeSubmit + 1);
});

test('download and print buttons export the current letter', async () => {
  const state = await loadApp();
  const { document: doc } = state;

  click(doc, '#downloadLetter');
  const download = state.downloads.at(-1);
  assert.match(download.href, /^blob:mock\//);
  assert.match(download.download, /\.txt$/);
  assert.match(doc.querySelector('#status').textContent, /^Downloaded .+\.txt\. Nothing was sent to a server\.$/);

  click(doc, '#printLetter');
  assert.equal(state.printCalls, 1);
  assert.equal(doc.querySelector('#status').textContent, 'Opened the browser print dialog. Nothing was sent to a server.');
});

test('adds a calendar reminder from the sent date and updates the deadline tracker', async () => {
  const state = await loadApp();
  const { document: doc } = state;

  click(doc, '#addToCalendar');
  const download = state.downloads.at(-1);
  assert.equal(download.download, 'response-deadline.ics');
  assert.equal(doc.querySelector('#status').textContent, 'Calendar reminder downloaded. Nothing was sent to a server.');

  fill(doc, '#sentDate', '2026-07-01');
  assert.match(doc.querySelector('#deadline-tracker').textContent, /Estimated response-by date: 2026-07-/);

  fill(doc, '#sentDate', '');
  assert.equal(
    doc.querySelector('#deadline-tracker').textContent,
    'Add a sent date to estimate the response-by deadline.'
  );
  click(doc, '#addToCalendar');
  assert.equal(doc.querySelector('#status').textContent, 'Add a sent date first to create a calendar reminder.');
});

test('reports plain-English readability for the generated letter', async () => {
  const { document: doc } = await loadApp();
  click(doc, '#checkTone');
  const report = doc.querySelector('#tone-report').textContent;
  assert.match(report, /Estimated reading age \d+/);
  assert.match(report, /flag\(s\)/);
});

test('stores evidence items locally for the directory handoff', async () => {
  const { document: doc, window } = await loadApp();
  fill(doc, '#evidence', 'first document\nsecond document, third document');

  click(doc, '#sendEvidence');
  assert.equal(doc.querySelector('#status').textContent, 'Saved 3 evidence item(s) locally for the directory.');

  const stored = JSON.parse(window.localStorage.getItem('open-access-uk:evidence-handoff'));
  assert.equal(stored.items.length, 3);
  assert.equal(stored.source, 'letter-generator');
});

test('toggles the mobile navigation and theme', async () => {
  const { document: doc, window } = await loadApp();

  const navToggle = doc.querySelector('.nav-toggle');
  click(doc, '.nav-toggle');
  assert.equal(navToggle.getAttribute('aria-expanded'), 'true');
  assert.ok(doc.querySelector('#primary-nav').classList.contains('is-open'));

  const themeToggle = doc.querySelector('#theme-toggle');
  click(doc, '#theme-toggle');
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark');
  assert.equal(themeToggle.getAttribute('aria-pressed'), 'true');
  assert.equal(window.localStorage.getItem('open-access-uk:theme'), 'dark');
});
