import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (name) => readFileSync(new URL(name, root), 'utf8');

test('vercel.json sets CSP and baseline security headers', () => {
  const config = JSON.parse(read('vercel.json'));
  const headers = Object.fromEntries(
    config.headers.flatMap((entry) => entry.headers).map((header) => [header.key, header.value])
  );
  assert.match(headers['Content-Security-Policy'], /default-src 'self'/);
  assert.match(headers['Content-Security-Policy'], /script-src 'self'/);
  assert.match(headers['Content-Security-Policy'], /object-src 'none'/);
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.match(headers['Referrer-Policy'], /strict-origin-when-cross-origin/);
  assert.match(headers['Permissions-Policy'], /camera=\(\)/);
});

test('styles.css ends with mobile header overrides and letter-only print rules', () => {
  const css = read('styles.css');
  const lastMobile = css.lastIndexOf('@media (max-width: 880px)');
  const sharedComponents = css.indexOf('../shared/claude/components.css');
  assert.ok(lastMobile > sharedComponents, 'mobile header override must come after shared flex rules');

  const mobileBlock = css.slice(lastMobile, css.indexOf('@page', lastMobile));
  assert.match(mobileBlock, /\.site-header\s*\{[\s\S]*display:\s*grid/);
  assert.match(mobileBlock, /#theme-toggle\s*\{[\s\S]*min-height:\s*44px/);
  assert.doesNotMatch(mobileBlock, /color:\s*transparent/);

  const printBlock = css.slice(css.lastIndexOf('@media print'));
  assert.match(printBlock, /#tool\.grid > form\.panel/);
  assert.match(printBlock, /\.preview\s*\{[\s\S]*white-space:\s*pre-wrap/);
  assert.match(css, /@page\s*\{[\s\S]*margin:/);
});

test('index.html has metadata, roles, and a focusable skip target', () => {
  const html = read('index.html');
  assert.match(html, /<html lang="en-GB">/);
  assert.match(html, /<meta name="description"/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /<section id="tool"[^>]*tabindex="-1"/);
  assert.match(html, /<div class="actions" role="group" aria-label="Letter actions">/);
  assert.match(html, /<div class="product-panel" role="img"/);
  assert.match(html, /<div id="current-guidance" class="cards" role="group"/);
  assert.match(html, /id="draft-checks"/);
  assert.match(html, /id="draft-checks-list" aria-live="polite"/);
});

test('LICENSE contains the full MIT permission and warranty text', () => {
  const license = read('LICENSE');
  assert.match(license, /^MIT License/);
  assert.match(license, /Permission is hereby granted/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);
  assert.match(license, /WARRANTIES OF MERCHANTABILITY/);
  assert.match(license, /AUTHORS OR COPYRIGHT HOLDERS BE LIABLE/);
  assert.ok(license.trim().split('\n').length >= 15, 'licence text looks truncated');
});

test('index.html declares a canonical URL and crawler files point at it', () => {
  const html = read('index.html');
  const canonical = 'https://letter-generator-psi.vercel.app/';
  assert.match(html, /<link rel="canonical" href="https:\/\/letter-generator-psi\.vercel\.app\/">/);
  assert.match(html, /property="og:url" content="https:\/\/letter-generator-psi\.vercel\.app\/"/);

  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Allow: \/$/m);
  assert.ok(robots.includes(`Sitemap: ${canonical}sitemap.xml`));

  const sitemap = read('sitemap.xml');
  assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.ok(sitemap.includes(`<loc>${canonical}</loc>`));
});
