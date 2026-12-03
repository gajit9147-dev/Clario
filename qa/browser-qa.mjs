/* global URL, console, fetch, setTimeout, process, document, window */
// Real-browser QA: starts the dev servers, drives system Chrome through playwright-core,
// and writes screenshots to docs/qa-screenshots. Run with: node qa/browser-qa.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const shots = path.join(root, 'docs', 'qa-screenshots');
fs.mkdirSync(shots, { recursive: true });
const BASE = 'http://localhost:5173';
const API = 'http://localhost:4000/api/v1';
const viewports = [
  { name: '320', width: 320, height: 640 },
  { name: '390', width: 390, height: 844 },
  { name: '768', width: 768, height: 1024 },
  { name: '1280', width: 1280, height: 800 },
];
const pdfs = {
  digital: path.join(root, 'docs/demo/synthetic-cbc-demo-report.pdf'),
  scanned: path.join(root, 'docs/demo/synthetic-cbc-scanned-report.pdf'),
};
const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
}

async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const dev = spawn('npm', ['run', 'dev'], { cwd: root, stdio: 'ignore', detached: true });
const stopDev = () => {
  try {
    process.kill(-dev.pid, 'SIGTERM');
  } catch {
    /* already stopped */
  }
};
process.on('exit', stopDev);

try {
  await waitFor(`${API}/health`);
  await waitFor(BASE);
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox'],
  });

  for (const vp of viewports.filter(
    (v) => !process.env.QA_ONLY || v.name === process.env.QA_ONLY,
  )) {
    for (const kind of ['digital', 'scanned']) {
      const tag = `${vp.name}px ${kind}`;
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await context.newPage();
      const shot = (n) =>
        page.screenshot({ path: path.join(shots, `${vp.name}-${kind}-${n}.png`), fullPage: true });
      let sessionId = null;
      let token = null;
      page.on('response', async (res) => {
        if (res.url().includes('/upload-pdf') && res.status() === 201) {
          const body = await res.json();
          sessionId = body.data.sessionId;
          token = body.data.accessToken;
        }
      });
      try {
        await page.goto(BASE);
        await page.getByRole('heading', { level: 1 }).first().waitFor();
        await shot('01-landing');
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        record(`${tag}: landing has no horizontal overflow`, !overflow);

        if (kind === 'digital') {
          // Keyboard navigation: Tab to the primary button, activate with Enter.
          await page.keyboard.press('Tab');
          let focused = '';
          for (let i = 0; i < 6; i += 1) {
            focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
            if (/Upload CBC PDF Report/.test(focused)) break;
            await page.keyboard.press('Tab');
          }
          record(
            `${tag}: keyboard Tab reaches "Upload CBC PDF Report"`,
            /Upload CBC PDF Report/.test(focused),
            focused.slice(0, 40),
          );
          await page.keyboard.press('Enter');
        } else {
          await page.getByRole('button', { name: /Upload CBC PDF Report/ }).click();
        }
        await page.getByText(/About Scanned PDFs/).waitFor();
        await page.setInputFiles('input[type=file]', pdfs[kind]);
        await shot('02-upload-selected');
        await page.getByRole('button', { name: /Extract CBC Values/ }).click();
        await page.getByText('Review Extracted CBC Values').waitFor({ timeout: 60000 });
        await shot('03-review');
        record(`${tag}: upload reaches review screen`, true);
        const unverified = await page.getByText('Not checked yet', { exact: true }).count();
        record(`${tag}: extracted rows start UNVERIFIED`, unverified >= 4, `count=${unverified}`);
        if (kind === 'scanned') {
          record(`${tag}: OCR notice shown`, (await page.getByText(/read with OCR/i).count()) > 0);
          record(
            `${tag}: OCR provenance shown on rows`,
            (await page.getByText(/Read by OCR from page 1/).count()) > 0,
          );
        }

        // Analysis before confirmation must not assess unverified rows (checked via API).
        if (sessionId && token) {
          const res = await fetch(`${API}/reports/sessions/${sessionId}/analysis`, {
            headers: { 'x-session-token': token },
          });
          const data = (await res.json()).data;
          record(
            `${tag}: unconfirmed rows are NOT_ASSESSED`,
            data.results.every((r) => r.comparisonStatus === 'NOT_ASSESSED'),
          );
        }

        // Correct one value through the Edit form, confirm the others.
        await page
          .getByRole('button', { name: /^Edit .+ value$/ })
          .first()
          .click();
        const valueInput = page.getByRole('form', { name: /^Edit / }).getByLabel('Value');
        const original = await valueInput.inputValue();
        await valueInput.fill('10.7');
        await shot('04-editing');
        await page.getByRole('button', { name: /Save Correction/ }).click();
        await page.getByText('Corrected by you', { exact: true }).first().waitFor();
        record(`${tag}: correcting a value (${original} -> 10.7) marks it CORRECTED`, true);
        // Row 0 is the corrected row. Confirm every other row once, in order, as a reviewer would.
        const confirmCount = await page.getByRole('button', { name: /^Confirm .+ value$/ }).count();
        for (let i = 1; i < confirmCount; i += 1) {
          const before = await page.getByText('Not checked yet', { exact: true }).count();
          await page
            .getByRole('button', { name: /^Confirm .+ value$/ })
            .nth(i)
            .click();
          await page.waitForFunction(
            (n) =>
              [...document.querySelectorAll('span')].filter(
                (el) => el.children.length === 0 && el.textContent === 'Not checked yet',
              ).length < n,
            before,
            { timeout: 15000 },
          );
        }
        const stillUnverified = await page.getByText('Not checked yet', { exact: true }).count();
        record(
          `${tag}: every row confirmed or corrected by the reviewer`,
          stillUnverified === 0,
          `unverified=${stillUnverified}`,
        );
        await shot('05-confirmed');
        await page.getByRole('button', { name: /Run Analysis/ }).click();
        const goOn = page.getByRole('button', { name: 'Continue anyway' });
        if (await goOn.isVisible().catch(() => false)) await goOn.click();
        await page
          .getByText(/Report summary|Individual CBC results/i)
          .first()
          .waitFor({ timeout: 60000 });
        await page.getByRole('heading', { level: 1 }).first().waitFor();
        await shot('06-results');
        const text = await page.locator('body').innerText();
        record(
          `${tag}: results show deterministic statuses`,
          /Below Range/.test(text) && /Within Range|Above Range/.test(text),
        );
        record(
          `${tag}: results show the safety disclaimer`,
          /not a (medical )?diagnos|educational/i.test(text),
        );
        const overflow2 = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        record(`${tag}: results have no horizontal overflow`, !overflow2);

        await page.getByRole('button', { name: /Delete Report Session/ }).click();
        await shot('07-delete-confirm-or-done');
        const confirmBtn = page
          .getByRole('button', { name: /Delete|Confirm|Yes/ })
          .filter({ hasNotText: /Delete Report Session/ });
        if ((await confirmBtn.count()) > 0) {
          await confirmBtn.first().click();
        }
        await page
          .getByText(/removed from temporary application memory/i)
          .waitFor({ timeout: 15000 });
        await shot('08-deleted');
        record(`${tag}: session deletion confirmed in UI`, true);
        if (sessionId && token) {
          const after = await fetch(`${API}/reports/sessions/${sessionId}`, {
            headers: { 'x-session-token': token },
          });
          record(
            `${tag}: deleted session returns 404`,
            after.status === 404,
            `status=${after.status}`,
          );
        }
      } catch (err) {
        await shot('99-failure').catch(() => undefined);
        record(`${tag}: flow completed`, false, String(err.message).split('\n')[0]);
      }
      await context.close();
    }
  }

  // Forged confirmation requests are rejected by the real server.
  const forged = await fetch(`${API}/reports/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      observations: [
        {
          rawTestName: 'Hemoglobin',
          rawValue: 10,
          rawUnit: 'g/dL',
          rawReferenceRange: '12 - 16',
          verificationStatus: 'CONFIRMED',
        },
      ],
    }),
  });
  record(
    'forged CONFIRMED on create is rejected (400)',
    forged.status === 400,
    `status=${forged.status}`,
  );

  await browser.close();
} finally {
  stopDev();
}
fs.writeFileSync(path.join(shots, 'qa-results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
