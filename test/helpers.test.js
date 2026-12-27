import test from 'node:test';
import assert from 'node:assert/strict';
import { createIcsEvent, escapeIcsText, foldIcsLine } from '../src/ics.js';
import { analyseReadability, countSyllables } from '../src/readability.js';
import {
  EVIDENCE_HANDOFF_KEY,
  createEvidencePack,
  parseEvidence,
  serializeEvidence
} from '../src/evidence.js';
import { THEME_STORAGE_KEY, initTheme, nextTheme, resolveInitialTheme } from '../src/theme.js';

test('creates all-day ICS events with an exclusive next-day end date', () => {
  const ics = createIcsEvent({
    title: 'Response due: FOI request',
    date: '2026-06-15',
    description: 'Follow up, then call; check.',
    uid: 'oauk-letter-2026-06-15'
  });

  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20260615/);
  assert.match(ics, /DTEND;VALUE=DATE:20260616/);
  assert.match(ics, /SUMMARY:Response due: FOI request/);
  assert.match(ics, /DESCRIPTION:Follow up\\, then call\\; check\./);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal(createIcsEvent({ title: 'x', date: 'not-a-date' }), '');
  assert.equal(createIcsEvent({ title: 'x', date: '2026-02-30' }), '');
});

test('escapes and folds long ICS lines at 75 octets', () => {
  assert.equal(escapeIcsText('a,b;c\nd\\e'), 'a\\,b\\;c\\nd\\\\e');
  assert.equal(foldIcsLine('x'.repeat(75)), 'x'.repeat(75));
  const folded = foldIcsLine('x'.repeat(80));
  assert.equal(folded, `${'x'.repeat(75)}\r\n ${'x'.repeat(5)}`);
});

test('counts syllables and flags wordy or passive writing offline', () => {
  assert.equal(countSyllables(''), 0);
  assert.equal(countSyllables('cat'), 1);
  assert.equal(countSyllables('accessibility'), 6);

  const report = analyseReadability('Notwithstanding the aforementioned points, the form was completed by the team.');
  assert.ok(report.wordCount > 5);
  assert.ok(report.flags.some((flag) => flag.type === 'jargon'));
  assert.ok(report.flags.some((flag) => flag.type === 'passive'));

  const empty = analyseReadability('');
  assert.equal(empty.readingAge, 0);
  assert.equal(empty.flags.length, 0);

  const long = analyseReadability(`${Array.from({ length: 30 }, () => 'word').join(' ')}.`);
  assert.ok(long.flags.some((flag) => flag.type === 'long-sentence'));
});

test('serialises and parses evidence packs with deduped items', () => {
  assert.equal(EVIDENCE_HANDOFF_KEY, 'open-access-uk:evidence-handoff');
  assert.deepEqual(createEvidencePack({ source: ' letter-generator ', items: [' a ', 'a', '', 'b'] }), {
    source: 'letter-generator',
    items: ['a', 'b']
  });
  const serialized = serializeEvidence({ source: 'letter-generator', items: ['doc', 'doc'] });
  assert.deepEqual(parseEvidence(serialized), { source: 'letter-generator', items: ['doc'] });
  assert.deepEqual(parseEvidence('not json'), { source: '', items: [] });
  assert.deepEqual(createEvidencePack({ items: 'nope' }).items, []);
});

test('resolves theme preference safely and tolerates blocked storage', () => {
  assert.equal(THEME_STORAGE_KEY, 'open-access-uk:theme');
  assert.equal(resolveInitialTheme({ stored: 'dark' }), 'dark');
  assert.equal(resolveInitialTheme({ stored: 'light', prefersDark: true }), 'light');
  assert.equal(resolveInitialTheme({ stored: 'junk', prefersDark: true }), 'dark');
  assert.equal(resolveInitialTheme(), 'light');
  assert.equal(nextTheme('dark'), 'light');

  const previous = globalThis.window;
  try {
    const attrs = {};
    const toggle = {
      attrs: {},
      setAttribute(name, value) {
        this.attrs[name] = value;
      },
      textContent: '',
      addEventListener() {}
    };
    globalThis.window = {
      get localStorage() {
        throw new Error('blocked');
      },
      matchMedia: undefined
    };
    globalThis.document = {
      documentElement: {
        setAttribute(name, value) {
          attrs[name] = value;
        }
      },
      querySelector: () => toggle
    };
    initTheme('#theme-toggle');
    assert.equal(attrs['data-theme'], 'light');
    assert.equal(toggle.attrs['aria-pressed'], 'false');
  } finally {
    globalThis.window = previous;
  }
});
