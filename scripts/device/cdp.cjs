// Usage: node cdp.cjs "<js expression>" — evaluates in the app WebView page via CDP on :9333.
const { chromium } = require(require.resolve('@playwright/test', { paths: [process.cwd()] }));
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((p) => p.url().startsWith('https://localhost')) ?? ctx.pages()[0];
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  const expr = process.argv[2] ?? 'document.title';
  try {
    const out = await page.evaluate(expr);
    console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1));
  } catch (e) {
    console.log('EVAL ERROR', e.message);
  }
  const wait = Number(process.argv[3] ?? 0);
  if (wait) await new Promise((r) => setTimeout(r, wait));
  console.log(logs.join('\n'));
  await browser.close().catch(() => {});
  process.exit(0);
})();
