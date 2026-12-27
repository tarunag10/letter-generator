// Letter generator UI: local-only drafting, preview, export, and guidance.
// All state stays in the browser; nothing is sent to a server.

import {
  organisationTypes,
  issueGuidance,
  requestTypes,
  currentGuidance,
  getOrganisationProfile,
  buildActionChecklist,
  parseLocalDate,
  buildResponsePlan,
  buildRequestTypePlan,
  buildLocalActionPack,
  buildLetterHandoffPack,
  buildExportMetadata,
  serializeDraftState,
  parseDraftState,
  buildMailtoLink,
  generateRequestLetter,
  findUnfilledTokens
} from './letter.js';
import { initTheme } from './theme.js';
import { createIcsEvent } from './ics.js';
import { analyseReadability } from './readability.js';
import { EVIDENCE_HANDOFF_KEY, createEvidencePack, serializeEvidence } from './evidence.js';

const form = document.querySelector('form');
const preview = document.querySelector('#preview');
const status = document.querySelector('#status');
const requestTypeSelect = document.querySelector('#requestType');
const organisationSelect = document.querySelector('#organisationType');
const issueSelect = document.querySelector('#issueType');
const guidance = document.querySelector('#selected-guidance');
const copyButton = document.querySelector('#copyLetter');
const downloadButton = document.querySelector('#downloadLetter');
const printButton = document.querySelector('#printLetter');
const emailLink = document.querySelector('#emailLetter');
const resetButton = document.querySelector('#resetDraft');
const localActionButton = document.querySelector('#copyLocalActionPack');
const handoffButton = document.querySelector('#copyHandoffPack');
const currentGuidanceMount = document.querySelector('#current-guidance');
const draftChecksList = document.querySelector('#draft-checks-list');
const deadlineTracker = document.querySelector('#deadline-tracker');
const toneReport = document.querySelector('#tone-report');
const addToCalendarBtn = document.querySelector('#addToCalendar');
const checkToneBtn = document.querySelector('#checkTone');
const sendEvidenceBtn = document.querySelector('#sendEvidence');
const navToggle = document.querySelector('.nav-toggle');
const primaryNav = document.querySelector('#primary-nav');
const skipLink = document.querySelector('.skip-link');
const draftKey = 'open-access-uk:letter-generator:draft';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function getStorageItem(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setStorageItem(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorageItem(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* storage may be blocked; the in-memory form still resets */
  }
}

function populateSelect(select, entries, labelFor) {
  select.replaceChildren(
    ...entries.map(([value, data]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = labelFor(data, value);
      return option;
    })
  );
}

function values() {
  return Object.fromEntries(new FormData(form).entries());
}

let lastGuidanceKey = null;

function updateGuidance(data) {
  if (!guidance) return;
  const key = JSON.stringify([data.requestType, data.organisationType, data.issueType, data.sentDate]);
  if (key === lastGuidanceKey) return;
  lastGuidanceKey = key;

  const requestPlan = buildRequestTypePlan(data);
  const profile = getOrganisationProfile(data.organisationType);
  const responsePlan = buildResponsePlan(data);

  const heading = document.createElement('h2');
  heading.textContent = `${requestPlan.label} guidance`;
  const legal = document.createElement('p');
  legal.textContent =
    data.requestType === 'reasonable-adjustment'
      ? profile.legalContext
      : `Response window: ${requestPlan.responseWindow}. Source record: ${requestPlan.sourceId}.`;
  const examples = document.createElement('p');
  examples.textContent =
    data.requestType === 'reasonable-adjustment'
      ? `Useful detail to include: ${profile.examples.join(', ')}.`
      : 'Keep the request focused, factual, and easy to identify. Avoid unnecessary sensitive detail.';
  const issue = document.createElement('p');
  issue.textContent = issueGuidance[data.issueType] || 'Choose an issue type to see drafting prompts.';
  const checklistHeading = document.createElement('h3');
  checklistHeading.textContent = 'Action checklist';
  const checklist = document.createElement('ul');
  for (const item of buildActionChecklist(data)) {
    const listItem = document.createElement('li');
    listItem.textContent = item;
    checklist.append(listItem);
  }
  const planHeading = document.createElement('h3');
  planHeading.textContent = 'Response plan';
  const windowText = document.createElement('p');
  windowText.textContent = `Recommended response window: ${responsePlan.windowLabel}. Target follow-up date: ${responsePlan.targetDateDisplay}.`;
  const planList = document.createElement('ol');
  for (const item of responsePlan.steps) {
    const listItem = document.createElement('li');
    listItem.textContent = item;
    planList.append(listItem);
  }
  const safety = document.createElement('p');
  safety.className = 'summary';
  safety.textContent = responsePlan.safetyNote;

  guidance.replaceChildren(
    heading,
    legal,
    examples,
    issue,
    checklistHeading,
    checklist,
    planHeading,
    windowText,
    planList,
    safety
  );
}

function resolveDeadlinePlan(data) {
  const plan = buildResponsePlan(data);
  return plan && plan.targetDate ? plan : null;
}

function renderDeadline(data) {
  if (!deadlineTracker) return;
  const plan = resolveDeadlinePlan(data);
  deadlineTracker.textContent = plan
    ? `Estimated response-by date: ${plan.targetDateDisplay} (${plan.windowLabel} from the sent date).`
    : 'Add a sent date to estimate the response-by deadline.';
}

function buildDraftChecks(data, letter) {
  const checks = [];
  if (!cleanText(data.recipient)) {
    checks.push('Recipient is blank, so the letter opens with "Dear Sir or Madam".');
  }
  if (!cleanText(data.name)) {
    checks.push('Your name is blank, so the letter ends with the placeholder "Your name".');
  }
  if (!cleanText(data.contact)) {
    checks.push('Contact details are blank, so the letter ends with the placeholder "Your contact details".');
  }
  if (!cleanText(data.issue)) {
    checks.push('The specific issue is blank, so the letter uses a generic description.');
  }
  if (!parseLocalDate(data.sentDate)) {
    checks.push('Add a valid sent date to calculate the response-by deadline.');
  }
  const email = cleanText(data.email);
  if (email && !EMAIL_PATTERN.test(email)) {
    checks.push('Recipient email does not look like a valid address; the email draft may not open correctly.');
  }
  const tokens = findUnfilledTokens(letter);
  if (tokens.length) {
    checks.push(`The letter still contains an unfilled placeholder: ${tokens.join(', ')}.`);
  }
  return checks;
}

let lastChecksKey = null;

function renderChecks(data, letter) {
  if (!draftChecksList) return;
  const checks = buildDraftChecks(data, letter);
  const key = checks.join('\n');
  if (key === lastChecksKey) return;
  lastChecksKey = key;

  const items = checks.length
    ? checks
    : ['All key details are filled in. Check names, dates, and facts before sending.'];
  draftChecksList.replaceChildren(
    ...items.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    })
  );
  document.querySelector('#draft-checks')?.setAttribute('data-state', checks.length ? 'needs-attention' : 'ready');
}

function update() {
  const data = values();
  const requestType = requestTypes[data.requestType] ? data.requestType : 'reasonable-adjustment';
  const letter = generateRequestLetter(data);
  preview.textContent = letter;
  emailLink.href = buildMailtoLink({
    to: data.email,
    subject: `${requestTypes[requestType].label}: ${data.issue || 'request'}`,
    body: letter
  });
  updateGuidance(data);
  renderDeadline(data);
  renderChecks(data, letter);
}

function renderCurrentGuidance() {
  if (!currentGuidanceMount) return;
  currentGuidanceMount.replaceChildren(
    ...currentGuidance.map((item) => {
      const card = document.createElement('article');
      card.className = 'card';
      const heading = document.createElement('h3');
      heading.textContent = item.title;
      const detail = document.createElement('p');
      detail.textContent = item.detail;
      const link = document.createElement('a');
      link.href = item.url;
      link.rel = 'noreferrer';
      link.textContent = item.source;
      card.append(heading, detail, link);
      return card;
    })
  );
}

function saveDraft() {
  const saved = setStorageItem(draftKey, serializeDraftState(values()));
  status.textContent = saved
    ? 'Draft autosaved locally in this browser.'
    : 'Could not autosave the draft in this browser; your letter is still up to date.';
}

function restoreDraft() {
  const draft = parseDraftState(getStorageItem(draftKey));
  for (const [name, value] of Object.entries(draft)) {
    const field = form.elements.namedItem(name);
    if (!field || typeof field.tagName !== 'string') continue;
    if (field.tagName === 'SELECT') {
      const options = [...(field.options || [])].map((option) => option.value);
      if (!options.includes(value)) continue;
    }
    field.value = value;
  }
}

function resetDraft() {
  removeStorageItem(draftKey);
  form.reset();
  requestTypeSelect.value = 'reasonable-adjustment';
  organisationSelect.value = 'university';
  issueSelect.value = 'exams';
  update();
  status.textContent = 'Saved draft cleared from this browser.';
}

// Copy with a clipboard-API path and a legacy execCommand fallback, so browsers
// without navigator.clipboard do not report a false success.
async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* permission denied or insecure context: try the fallback below */
    }
  }
  try {
    const fallback = document.createElement('textarea');
    fallback.value = text;
    fallback.setAttribute('readonly', '');
    fallback.style.position = 'fixed';
    fallback.style.top = '-1000px';
    fallback.style.opacity = '0';
    document.body.append(fallback);
    fallback.select();
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    fallback.remove();
    return Boolean(copied);
  } catch {
    return false;
  }
}

async function copyLetter() {
  const copied = await copyText(preview.textContent);
  status.textContent = copied
    ? 'Letter copied locally. Nothing was sent to a server.'
    : 'Copy was not available in this browser. Select the letter preview and copy it manually.';
}

async function copyHandoffPack() {
  const copied = await copyText(buildLetterHandoffPack(values()).markdown);
  status.textContent = copied
    ? 'Handoff pack copied locally. Nothing was sent to a server.'
    : 'Copy was not available in this browser. Select the letter preview and checklist and copy them manually.';
}

async function copyLocalActionPack() {
  const copied = await copyText(buildLocalActionPack(values()).markdown);
  status.textContent = copied
    ? 'Local action pack copied locally. Nothing was sent to a server.'
    : 'Copy was not available in this browser. Copy the response plan and checklist from the guidance manually.';
}

// Attach the anchor before clicking (Firefox needs it in the document) and
// revoke the object URL on a later tick so the download can start.
function downloadText(filename, content, mimeType) {
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    return true;
  } catch {
    return false;
  }
}

function downloadLetter() {
  const metadata = buildExportMetadata(values());
  const ok = downloadText(metadata.filename, preview.textContent, metadata.mimeType);
  status.textContent = ok
    ? `Downloaded ${metadata.filename}. Nothing was sent to a server.`
    : 'Download failed. Select the letter preview and copy it manually.';
}

function printLetter() {
  window.print();
  status.textContent = 'Opened the browser print dialog. Nothing was sent to a server.';
}

populateSelect(organisationSelect, Object.entries(organisationTypes), (profile) => profile.label);
populateSelect(requestTypeSelect, Object.entries(requestTypes), (requestType) => requestType.label);
populateSelect(issueSelect, Object.entries(issueGuidance), (_, value) => value[0].toUpperCase() + value.slice(1));
requestTypeSelect.value = 'reasonable-adjustment';
organisationSelect.value = 'university';
issueSelect.value = 'exams';
restoreDraft();

form.addEventListener('input', () => {
  update();
  saveDraft();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  copyLetter();
});
copyButton.addEventListener('click', copyLetter);
downloadButton.addEventListener('click', downloadLetter);
printButton.addEventListener('click', printLetter);
resetButton.addEventListener('click', resetDraft);
localActionButton.addEventListener('click', copyLocalActionPack);
handoffButton.addEventListener('click', copyHandoffPack);

renderCurrentGuidance();
update();

initTheme('#theme-toggle');

addToCalendarBtn?.addEventListener('click', () => {
  const data = values();
  const plan = resolveDeadlinePlan(data);
  if (!plan) {
    status.textContent = 'Add a sent date first to create a calendar reminder.';
    return;
  }
  const requestType = requestTypes[data.requestType] ? data.requestType : 'reasonable-adjustment';
  const ics = createIcsEvent({
    title: `Response due: ${requestTypes[requestType].label}`,
    date: plan.targetDate,
    description: `Follow up if no response has arrived by ${plan.targetDateDisplay}.`,
    uid: `oauk-letter-${plan.targetDate}`
  });
  const ok = downloadText('response-deadline.ics', ics, 'text/calendar;charset=utf-8');
  status.textContent = ok
    ? 'Calendar reminder downloaded. Nothing was sent to a server.'
    : 'Calendar reminder download failed. Try again from a browser that allows downloads.';
});

checkToneBtn?.addEventListener('click', () => {
  const result = analyseReadability(preview.textContent || '');
  if (!toneReport) return;
  if (!result.wordCount) {
    toneReport.textContent = 'Write a letter first, then check plain English.';
    return;
  }
  const flagText = result.flags.length
    ? result.flags.map((f) => f.detail).join(' ')
    : 'No plain-English issues found.';
  toneReport.textContent = `Estimated reading age ${result.readingAge}. ${result.flags.length} flag(s). ${flagText}`;
});

sendEvidenceBtn?.addEventListener('click', () => {
  const raw = document.querySelector('#evidence')?.value || '';
  const items = raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!items.length) {
    status.textContent = 'Add at least one evidence item before saving to the directory.';
    return;
  }
  const pack = createEvidencePack({ source: 'letter-generator', items });
  const saved = setStorageItem(EVIDENCE_HANDOFF_KEY, serializeEvidence(pack));
  status.textContent = saved
    ? `Saved ${pack.items.length} evidence item(s) locally for the directory.`
    : 'Could not save evidence locally in this browser.';
});

navToggle?.addEventListener('click', () => {
  const open = navToggle.getAttribute('aria-expanded') !== 'true';
  navToggle.setAttribute('aria-expanded', String(open));
  primaryNav?.classList.toggle('is-open', open);
});

skipLink?.addEventListener('click', (event) => {
  const targetId = skipLink.getAttribute('href') || '';
  const target = targetId.startsWith('#') ? document.querySelector(targetId) : null;
  if (!target) return;
  event.preventDefault();
  target.setAttribute('tabindex', '-1');
  target.focus();
});
