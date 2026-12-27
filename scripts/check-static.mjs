import fs from 'node:fs';
import path from 'node:path';

const failures = [];
const fail = (message) => failures.push(message);

const indexPath = 'index.html';
if (!fs.existsSync(indexPath)) {
  console.error('Missing index.html');
  process.exit(1);
}
const html = fs.readFileSync(indexPath, 'utf8');

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i'));
  return match ? match[1] : '';
}

// --- Landmarks, language, and accessible naming ---------------------------
if (!html.includes('<main')) fail('Missing <main landmark');
if (!/<html[^>]*\blang\s*=\s*"[^"]+"/i.test(html)) fail('Missing lang attribute on <html>');
if (!/<title>\s*\S[\s\S]*?<\/title>/i.test(html)) fail('Missing <title>');
if (!/<meta[^>]+name\s*=\s*"viewport"/i.test(html)) fail('Missing viewport meta tag');
if (!html.includes('<label') && !html.includes('aria-label') && !html.includes('aria-labelledby')) {
  fail('Missing accessible labelling marker');
}
if (!html.includes('aria-')) fail('Missing ARIA marker for dynamic UI');
if (!/not legal advice/i.test(html)) fail('Missing "not legal advice" disclaimer');

// --- Skip link target must exist and be focusable ----------------------
const skip = html.match(/<a[^>]*class="skip-link"[^>]*>/i);
if (skip) {
  const href = attr(skip[0], 'href');
  const id = href.startsWith('#') ? href.slice(1) : '';
  if (!id) {
    fail('Skip link has no in-page target');
  } else {
    const targetMatch = html.match(new RegExp(`<[^>]*\\bid="${id}"[^>]*>`, 'i'));
    if (!targetMatch) fail(`Skip link target #${id} does not exist`);
    else if (!/\btabindex\s*=\s*"-1"/i.test(targetMatch[0])) {
      fail(`Skip link target #${id} needs tabindex="-1" so focus moves`);
    }
  }
}

// --- Labels, ids, ARIA references --------------------------------------
const ids = new Set();
for (const match of html.matchAll(/<[^>]*\bid\s*=\s*"([^"]+)"[^>]*>/gi)) {
  if (ids.has(match[1])) fail(`Duplicate id "${match[1]}"`);
  ids.add(match[1]);
}

for (const match of html.matchAll(/<label[^>]*\bfor\s*=\s*"([^"]+)"[^>]*>/gi)) {
  if (!ids.has(match[1])) fail(`Label for="${match[1]}" has no matching element`);
}

const labelledControls = [];
for (const match of html.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
  const tag = match[0];
  if (/type\s*=\s*"hidden"/i.test(tag)) continue;
  labelledControls.push(tag);
}
const controlIds = new Set();
for (const tag of labelledControls) {
  const id = attr(tag, 'id');
  if (!id) fail(`Form control without id: ${tag.slice(0, 60)}`);
  else controlIds.add(id);
  if (!id) continue;
  const hasLabel = new RegExp(`<label[^>]*\\bfor\\s*=\\s*"${id}"`, 'i').test(html);
  const hasAria = /\baria-label(ledby)?\s*=/i.test(tag);
  if (!hasLabel && !hasAria) fail(`Form control #${id} has no label`);
}

for (const match of html.matchAll(/\baria-(?:controls|labelledby|describedby)\s*=\s*"([^"]+)"/gi)) {
  for (const ref of match[1].split(/\s+/)) {
    if (ref && !ids.has(ref)) fail(`ARIA reference "${ref}" has no matching element`);
  }
}

// Role-less divs must not carry aria-label unless they have a role.
for (const match of html.matchAll(/<div\b[^>]*\baria-label\s*=\s*"[^"]*"[^>]*>/gi)) {
  if (!/\brole\s*=\s*"[^"]+"/i.test(match[0])) {
    fail(`aria-label on role-less div: ${match[0].slice(0, 80)}`);
  }
}

// --- CSP-safe markup ----------------------------------------------------
if (/<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(html)) fail('Inline <script> found; CSP is script-src self');
if (/<[^>]+\son[a-z]+\s*=\s*"/i.test(html)) fail('Inline event handler found; CSP is script-src self');

// --- Local module imports in src/ must resolve -------------------------
const srcDir = 'src';
if (fs.existsSync(srcDir)) {
  for (const file of fs.readdirSync(srcDir).filter((name) => name.endsWith('.js'))) {
    const full = path.join(srcDir, file);
    const source = fs.readFileSync(full, 'utf8');
    if (/\.innerHTML\b/.test(source)) fail(`${full} uses innerHTML; prefer DOM APIs and textContent`);
    for (const match of source.matchAll(/(?:from|import)\s+['"](\.[^'"]+)['"]/g)) {
      const resolved = path.resolve(srcDir, match[1]);
      if (!fs.existsSync(resolved)) fail(`${full} imports missing module ${match[1]}`);
    }
    // Catch bundler path leaks such as __m1__Users_name_...
    if (/Users_[A-Za-z0-9]+/.test(source)) fail(`${full} contains a hard-coded local machine path`);
  }
}

// --- Print stylesheet present ------------------------------------------
if (fs.existsSync('styles.css')) {
  const css = fs.readFileSync('styles.css', 'utf8');
  if (!/@media\s+print/.test(css)) fail('styles.css is missing @media print rules');
  if (!/@page/.test(css)) fail('styles.css is missing an @page print margin rule');
}

if (failures.length) {
  for (const message of failures) console.error(message);
  process.exit(1);
}
console.log('Static accessibility smoke check passed');
