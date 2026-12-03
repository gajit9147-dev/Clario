/* global URL, console, fetch, setTimeout, process, document, window, getComputedStyle */
// Real-browser accessibility audit: drives every screen at 320, 375, 768 and 1280 px and runs
// axe-core (WCAG 2.0/2.1/2.2 A and AA tags, including colour contrast) in system Chrome.
// Writes docs/qa-screenshots/a11y-results.json. Run with: node qa/a11y-audit.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const outDir = path.join(root, 'docs', 'qa-screenshots');
fs.mkdirSync(outDir, { recursive: true });
const BASE = 'http://localhost:5173';
const API = 'http://localhost:4000/api/v1';
const viewports = [320, 375, 768, 1280];
const pdf = path.join(root, 'docs/demo/synthetic-cbc-demo-report.pdf');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const findings = [];
const checks = [];

async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function axe(page, label, width) {
  await page.evaluate(axeSource);
  const res = await page.evaluate(
    (tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }),
    TAGS,
  );
  for (const v of res.violations) {
    findings.push({
      screen: label,
      width,
      rule: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
      count: v.nodes.length,
    });
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  checks.push({ name: `${label} @${String(width)}: no horizontal overflow`, ok: !overflow });
  console.log(`${label} @${width}: ${res.violations.length} axe violations, overflow=${overflow}`);
}

// Keyboard-only walk through the main patient path: no mouse events at all.
async function keyboardFlow(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const ok = (name, pass, detail = '') => {
    checks.push({ name: `keyboard: ${name}`, ok: pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'} keyboard: ${name} ${detail}`);
  };
  const focusedText = () =>
    page.evaluate(() =>
      (
        document.activeElement?.getAttribute('aria-label') ??
        document.activeElement?.textContent ??
        ''
      ).trim(),
    );
  const tabTo = async (re, max = 40) => {
    for (let i = 0; i < max; i += 1) {
      await page.keyboard.press('Tab');
      if (re.test(await focusedText())) return true;
    }
    return false;
  };
  await page.goto(BASE);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.keyboard.press('Tab');
  ok('first Tab stop is the skip link', /Skip to main content/.test(await focusedText()));
  ok('Tab reaches Upload button', await tabTo(/Upload CBC PDF Report/));
  await page.keyboard.press('Enter');
  await page.getByText(/About Scanned PDFs/).waitFor();
  const h1Focused = await page.evaluate(() => document.activeElement?.tagName === 'H1');
  ok('focus moves to the new screen heading', h1Focused);
  const reached = await page.evaluate(async () => {
    return new Promise((resolve) => resolve(document.querySelector('input[type=file]') !== null));
  });
  let onInput = false;
  for (let i = 0; i < 20 && !onInput; i += 1) {
    await page.keyboard.press('Tab');
    onInput = await page.evaluate(() => document.activeElement?.getAttribute('type') === 'file');
  }
  const ring = await page.evaluate(() => {
    const cs = getComputedStyle(document.activeElement.closest('label'));
    return `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`;
  });
  ok('Tab reaches the file input', reached && onInput);
  ok('focused dropzone shows a visible ring', /solid 3px/.test(ring), ring.slice(0, 60));
  await page.setInputFiles('input[type=file]', pdf);
  await page.getByRole('button', { name: /Extract CBC Values/ }).waitFor();
  ok('Tab reaches Extract button', await tabTo(/Extract CBC Values/));
  await page.keyboard.press('Enter');
  await page.getByText('Review Extracted CBC Values').waitFor({ timeout: 60000 });
  ok(
    'review screen heading receives focus',
    await page.evaluate(() => document.activeElement?.tagName === 'H1'),
  );
  ok('Tab reaches a row-specific Confirm button', await tabTo(/^Confirm .+ value$/));
  await page.keyboard.press('Enter');
  await page
    .getByText(/confirmed by you/i)
    .first()
    .waitFor();
  ok('confirming by keyboard updates the status', true);
  ok('Tab reaches Run Analysis', await tabTo(/Run Analysis/, 80));
  await page.keyboard.press('Enter');
  await page.getByRole('alertdialog').waitFor();
  await page.waitForTimeout(150);
  ok('unchecked values trigger the confirmation prompt', true);
  ok('prompt moves focus to the safe choice', /Go back and check values/.test(await focusedText()));
  await page.keyboard.press('Escape');
  ok('Escape closes the prompt', (await page.getByRole('alertdialog').count()) === 0);
  await ctx.close();
}

const dev = spawn('npm', ['run', 'dev'], { cwd: root, stdio: 'ignore', detached: true });
const stop = () => {
  try {
    process.kill(-dev.pid, 'SIGTERM');
  } catch {
    /* stopped */
  }
};
process.on('exit', stop);

try {
  await waitFor(`${API}/health`);
  await waitFor(BASE);
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox'],
  });
  for (const width of viewports) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    const shot = (n) =>
      page.screenshot({ path: path.join('/tmp/aud', `${String(width)}-${n}.png`), fullPage: true });
    await page.goto(BASE);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await axe(page, 'landing', width);
    await shot('landing');

    if (width === 375) await keyboardFlow(browser);
    await page.getByRole('button', { name: /Enter Values Manually/ }).click();
    await page.getByRole('heading', { name: /Manual CBC Entry/ }).waitFor();
    await page.getByRole('button', { name: /Review Entries/ }).click();
    await axe(page, 'manual-validation-errors', width);
    await shot('manual-errors');
    await page.getByRole('button', { name: /Upload a PDF instead/ }).click();

    await page.getByText(/About Scanned PDFs/).waitFor();
    await axe(page, 'upload-empty', width);
    await page.setInputFiles('input[type=file]', pdf);
    await shot('upload-selected');
    await page.getByRole('button', { name: /Extract CBC Values/ }).click();
    await page.getByText('Review Extracted CBC Values').waitFor({ timeout: 60000 });
    await axe(page, 'review', width);
    await shot('review');
    await page
      .getByRole('button', { name: /^Edit .+ value$/ })
      .first()
      .click();
    await axe(page, 'review-editing', width);
    await page
      .getByRole('button', { name: /^Cancel$/ })
      .first()
      .click();

    const n = await page.getByRole('button', { name: /^Confirm .+ value$/ }).count();
    for (let i = 0; i < n; i += 1) {
      await page
        .getByRole('button', { name: /^Confirm .+ value$/ })
        .nth(i)
        .click();
      await page.waitForTimeout(250);
    }
    await page.getByRole('button', { name: /Run Analysis/ }).click();
    await page.getByRole('heading', { name: /CBC Report Summary/ }).waitFor({ timeout: 60000 });
    await axe(page, 'results', width);
    await shot('results');
    await ctx.close();
  }
  await browser.close();
} finally {
  stop();
}
fs.writeFileSync(
  path.join(outDir, 'a11y-results.json'),
  JSON.stringify({ findings, checks }, null, 2),
);
const hard = findings.filter((f) => f.impact === 'serious' || f.impact === 'critical');
console.log(
  `\n${String(findings.length)} violation groups, ${String(hard.length)} serious/critical, ${String(checks.filter((c) => !c.ok).length)} layout failures`,
);
process.exit(hard.length === 0 && checks.every((c) => c.ok) ? 0 : 1);
