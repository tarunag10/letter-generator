// Deterministic, offline letter-output evals.
// Each case asserts core output contracts: greeting, requested content, no leaked
// placeholders, UK date formatting, safe filenames, handoff packs, and (for
// locked cases) an exact golden letter snapshot.

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  buildExportMetadata,
  buildLetterHandoffPack,
  buildResponsePlan,
  findUnfilledTokens,
  generateRequestLetter
} from '../src/letter.js';

const caseFile = JSON.parse(readFileSync(new URL('./cases/letters.json', import.meta.url), 'utf8'));
const cases = caseFile.cases;
const failures = [];
let passed = 0;

for (const item of cases) {
  try {
    const input = item.input || {};
    const letter = generateRequestLetter(input);
    const metadata = buildExportMetadata(input);
    const plan = buildResponsePlan(input);

    assert.equal(typeof letter, 'string', 'letter must be text');
    assert.ok(letter.startsWith('Dear '), 'letter must start with a greeting');
    if (!item.allowUnfilledTokens) {
      assert.deepEqual(findUnfilledTokens(letter), [], 'no unfilled template tokens');
    }
    assert.doesNotMatch(letter, /Dear ,/, 'greeting must never be empty');

    for (const text of item.contains || []) {
      assert.ok(letter.includes(text), `letter missing expected text: ${text}`);
    }
    for (const text of item.notContains || []) {
      assert.ok(!letter.includes(text), `letter contains unexpected text: ${text}`);
    }
    if (item.goldenLetter !== undefined) {
      assert.equal(letter, item.goldenLetter, 'letter differs from golden snapshot');
    }

    assert.match(metadata.filename, /^[a-z0-9-]+\.txt$/, 'filename must be safe ASCII');
    assert.ok(metadata.filename.length <= 110, 'filename must be bounded');
    assert.equal(metadata.mimeType, 'text/plain;charset=utf-8');
    if (item.expectFilename !== undefined) {
      assert.equal(metadata.filename, item.expectFilename);
    }
    if (item.expectFilenamePattern) {
      assert.match(metadata.filename, new RegExp(item.expectFilenamePattern));
    }
    if (item.expectTitle !== undefined) {
      assert.equal(metadata.title, item.expectTitle);
    }

    if (item.expectWindow !== undefined) {
      assert.equal(plan.windowLabel, item.expectWindow);
    }
    if (item.expectTargetDate !== undefined) {
      assert.equal(plan.targetDateDisplay, item.expectTargetDate);
      assert.doesNotMatch(plan.targetDateDisplay, /^\d{4}-\d{2}-\d{2}$/, 'display date must be UK long form');
    }
    assert.match(plan.safetyNote, /not legal advice/i);

    if (item.handoffContains) {
      const pack = buildLetterHandoffPack(input);
      for (const text of item.handoffContains) {
        assert.ok(pack.markdown.includes(text), `handoff pack missing: ${text}`);
      }
    }

    passed += 1;
  } catch (error) {
    failures.push(`${item.name}: ${error.message}`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  console.error(`Letter output evals failed: ${failures.length} of ${cases.length}`);
  process.exit(1);
}
console.log(`Letter output evals passed: ${passed}/${cases.length}`);
