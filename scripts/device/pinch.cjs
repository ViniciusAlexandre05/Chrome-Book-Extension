// Two-finger pinch in the app WebView via CDP touch events; prints zoom before/after and frame stats.
const { chromium } = require(require.resolve('@playwright/test', { paths: [process.cwd()] }));
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const page = browser
    .contexts()[0]
    .pages()
    .find((p) => p.url().startsWith('https://localhost'));
  const cdp = await page.context().newCDPSession(page);
  const zoom = () =>
    page.evaluate(
      () =>
        document.querySelector('[aria-label="Zoom level"]')?.value ??
        document.querySelector('select')?.selectedOptions?.[0]?.textContent,
    );
  const scale = Number(process.argv[2] ?? 1.8);
  console.log('before', await zoom());
  await page.evaluate(() => {
    window.__f = [];
    let last = performance.now();
    const tick = (t) => {
      window.__f.push(t - last);
      last = t;
      if (window.__f.length < 400) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const cx = 400,
    cy = 600,
    d0 = 80,
    d1 = d0 * scale,
    steps = 20;
  const pts = (d) => [
    { x: cx - d, y: cy, id: 1 },
    { x: cx + d, y: cy, id: 2 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(d0) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: pts(d0 + ((d1 - d0) * i) / steps),
    });
    await new Promise((r) => setTimeout(r, 16));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((r) => setTimeout(r, 1200));
  console.log('after', await zoom());
  const f = await page.evaluate(() => window.__f.slice(2).sort((a, b) => a - b));
  const q = (p) => Math.round(f[Math.floor(f.length * p)] * 10) / 10;
  console.log('frames', f.length, 'p50', q(0.5), 'p95', q(0.95), 'max', q(0.999));
  await browser.close().catch(() => {});
  process.exit(0);
})();
