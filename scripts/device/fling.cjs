// Frame times in the app WebView during 6 adb flings (each direction once per run: down then up).
const { chromium } = require(require.resolve('@playwright/test', { paths: [process.cwd()] }));
const { execFileSync } = require('child_process');
const ADB = process.env.LOCALAPPDATA + '/Android/Sdk/platform-tools/adb.exe';
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const page = browser
    .contexts()[0]
    .pages()
    .find((p) => p.url().startsWith('https://localhost'));
  const runs = Number(process.argv[2] ?? 2);
  const all = [];
  for (let r = 0; r < runs; r++) {
    // Swipe along the middle of the screen as currently rotated (portrait or landscape).
    const frame = /logicalFrame=\[0, 0, (\d+), (\d+)\]/.exec(
      execFileSync(ADB, ['shell', 'dumpsys', 'input']).toString(),
    );
    const [W, H] = frame ? [Number(frame[1]), Number(frame[2])] : [1200, 2000];
    const x = String(Math.round(W / 2));
    const lo = String(Math.round(H * 0.2));
    const hi = String(Math.round(H * 0.8));
    const dir = r % 2 === 0 ? [x, hi, x, lo] : [x, lo, x, hi];
    await page.evaluate(() => {
      window.__f = [];
      window.__lt = [];
      window.__on = true;
      let last = performance.now();
      const tick = (t) => {
        window.__f.push(t - last);
        last = t;
        if (window.__on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      new PerformanceObserver((l) =>
        l.getEntries().forEach((e) => window.__lt.push(Math.round(e.duration))),
      ).observe({ type: 'longtask' });
    });
    for (let i = 0; i < 6; i++) execFileSync(ADB, ['shell', 'input', 'swipe', ...dir, '120']);
    await new Promise((res) => setTimeout(res, 1200));
    const { f, lt } = await page.evaluate(() => {
      window.__on = false;
      return { f: window.__f.slice(3), lt: window.__lt };
    });
    all.push(...f);
    console.log(`run ${r}: long tasks ${JSON.stringify(lt)}`);
  }
  const f = all.filter((x) => x < 1000).sort((a, b) => a - b);
  const q = (p) => Math.round(f[Math.floor(f.length * p)] * 10) / 10;
  console.log(
    `frames ${f.length}  p50 ${q(0.5)}  p90 ${q(0.9)}  p95 ${q(0.95)}  p99 ${q(0.99)}  >33ms ${f.filter((x) => x > 33).length}`,
  );
  await browser.close().catch(() => {});
  process.exit(0);
})();
