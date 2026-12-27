import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { buildResponsePlan } from '../src/letter.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const DRAFT_KEY = 'open-access-uk:letter-generator:draft';

let loadCount = 0;

function defineGlobal(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

async function loadApp({ storage = {}, blockedStorage = false, clipboard = true } = {}) {
  const dom = new JSDOM(html, { url: 'https://letter-generator.test/', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;

  for (const [key, value] of Object.entries(storage)) window.localStorage.setItem(key, value);

  const state = {
    window,
    document,
    clipboardWrites: [],
    downloads: [],
    revokes: [],
    printCalls: 0
  };

  Object.defineProperty(window.navigator, 'clipboard', {
    value: clipboard
      ? {
          writeText: async (text) => {
            state.clipboardWrites.push(text);
          }
        }
      : undefined,
    configurable: true
  });
  window.print = () => {
    state.printCalls += 1;
  };
  window.HTMLAnchorElement.prototype.click = function click() {
    state.downloads.push({
      href: this.getAttribute('href'),
      download: this.getAttribute('download'),
      connected: this.isConnected
    });
  };

  defineGlobal('window', window);
  defineGlobal('document', document);
  if (blockedStorage) {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('storage blocked');
      }
    });
    defineGlobal('localStorage', {
      getItem() {
        throw new Error('storage blocked');
      },
      setItem() {
        throw new Error('storage blocked');
      },
      removeItem() {
        throw new Error('storage blocked');
      }
    });
  } else {
    defineGlobal('localStorage', window.localStorage);
  }
  defineGlobal('navigator', window.navigator);
  defineGlobal('FormData', window.FormData);
  defineGlobal('Blob', window.Blob);
  globalThis.URL.createObjectURL = (blob) => `blob:mock/${blob.size}`;
  globalThis.URL.revokeObjectURL = (url) => {
    state.revokes.push(url);
  };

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
  assert.match(doc.querySelector('#deadline-tracker').textContent, /Estimated response-by date: 15 June 2026/);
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
  assert.match(doc.querySelector('#deadline-tracker').textContent, /Estimated response-by date: 15 July 2026/);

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

test('renders the letter and keeps working when localStorage is blocked', async () => {
  const { document: doc } = await loadApp({ blockedStorage: true });

  assert.match(doc.querySelector('#preview').textContent, /^Dear Admissions Team,/);
  assert.ok(doc.querySelectorAll('#organisationType option').length >= 8);

  fill(doc, '#recipient', 'Blocked Storage Team');
  assert.match(doc.querySelector('#preview').textContent, /Dear Blocked Storage Team/);
  assert.equal(
    doc.querySelector('#status').textContent,
    'Could not autosave the draft in this browser; your letter is still up to date.'
  );

  click(doc, '#resetDraft');
  assert.equal(doc.querySelector('#recipient').value, 'Admissions Team');
});

test('uses a legacy copy fallback when navigator.clipboard is unavailable', async () => {
  const { document: doc } = await loadApp({ clipboard: false });
  doc.execCommand = () => true;
  click(doc, '#copyLetter');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(doc.querySelector('#status').textContent, 'Letter copied locally. Nothing was sent to a server.');
  assert.equal(doc.querySelectorAll('textarea').length, doc.querySelectorAll('form textarea').length);

  const failed = await loadApp({ clipboard: false });
  failed.document.execCommand = () => false;
  click(failed.document, '#copyLetter');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(
    failed.document.querySelector('#status').textContent,
    'Copy was not available in this browser. Select the letter preview and copy it manually.'
  );
});

test('downloads attach the anchor before clicking and revoke the blob URL later', async () => {
  const state = await loadApp();
  click(state.document, '#downloadLetter');

  const download = state.downloads.at(-1);
  assert.equal(download.connected, true);
  assert.deepEqual(state.revokes, []);

  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(state.revokes.length, 1);
  assert.equal(state.revokes[0], download.href);
  assert.equal(state.document.querySelectorAll('body > a[download]').length, 0);
});

test('deadline tracker and calendar follow the selected request type', async () => {
  const { document: doc } = await loadApp();
  fill(doc, '#requestType', 'sar');
  fill(doc, '#sentDate', '2026-06-02');

  const sarPlan = buildResponsePlan({ requestType: 'sar', sentDate: '2026-06-02' });
  assert.equal(
    doc.querySelector('#deadline-tracker').textContent,
    `Estimated response-by date: ${sarPlan.targetDateDisplay} (${sarPlan.windowLabel} from the sent date).`
  );
  assert.equal(sarPlan.targetDateDisplay, '2 July 2026');

  fill(doc, '#requestType', 'foi');
  fill(doc, '#sentDate', '2026-06-01');
  const foiPlan = buildResponsePlan({ requestType: 'foi', sentDate: '2026-06-01' });
  assert.equal(
    doc.querySelector('#deadline-tracker').textContent,
    `Estimated response-by date: ${foiPlan.targetDateDisplay} (${foiPlan.windowLabel} from the sent date).`
  );

  click(doc, '#addToCalendar');
});

test('shows accessible draft checks when fields are blank or invalid', async () => {
  const { document: doc } = await loadApp();
  const checks = doc.querySelector('#draft-checks-list');

  assert.equal(doc.querySelector('#draft-checks').getAttribute('data-state'), 'ready');
  assert.match(checks.textContent, /All key details are filled in/);

  fill(doc, '#name', '');
  fill(doc, '#recipient', '');
  fill(doc, '#email', 'not-an-email');

  const text = checks.textContent;
  assert.match(text, /Your name is blank/);
  assert.match(text, /Recipient is blank/);
  assert.match(text, /valid address/);
  assert.equal(doc.querySelector('#draft-checks').getAttribute('data-state'), 'needs-attention');
  assert.match(doc.querySelector('#preview').textContent, /^Dear Sir or Madam,/);
  assert.doesNotMatch(doc.querySelector('#preview').textContent, /Dear ,/);
  assert.match(doc.querySelector('#preview').textContent, /Yours faithfully,\nYour name$/);
});

test('copying a handoff pack for an FOI request contains the FOI letter', async () => {
  const state = await loadApp();
  fill(state.document, '#requestType', 'foi');
  fill(state.document, '#recipient', 'FOI Team');
  fill(state.document, '#issue', 'housing repair policy');

  click(state.document, '#copyHandoffPack');
  await new Promise((resolve) => setTimeout(resolve, 0));
  const pack = state.clipboardWrites.at(-1);
  assert.match(pack, /^# Freedom of Information request handoff pack/m);
  assert.match(pack, /Freedom of Information Act 2000/);
  assert.match(pack, /Dear FOI Team/);
});

test('skip link moves focus to the tool section', async () => {
  const { document: doc } = await loadApp();
  const skipLink = doc.querySelector('.skip-link');
  skipLink.dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(doc.activeElement, doc.querySelector('#tool'));
  assert.equal(doc.querySelector('#tool').getAttribute('tabindex'), '-1');
});

test('evidence handoff explains when there are no items to save', async () => {
  const { document: doc } = await loadApp();
  fill(doc, '#evidence', '   ');
  click(doc, '#sendEvidence');
  assert.equal(
    doc.querySelector('#status').textContent,
    'Add at least one evidence item before saving to the directory.'
  );
});

test('restores a stored draft and ignores unknown select values', async () => {
  const state = await loadApp({
    storage: {
      [DRAFT_KEY]: JSON.stringify({ requestType: 'foi', organisationType: 'unknown-org', name: 'Draft User' })
    }
  });
  const { document: doc } = state;
  assert.equal(doc.querySelector('#requestType').value, 'foi');
  assert.equal(doc.querySelector('#organisationType').value, 'university');
  assert.equal(doc.querySelector('#name').value, 'Draft User');
  assert.match(doc.querySelector('#preview').textContent, /^Dear Admissions Team,/);
});
