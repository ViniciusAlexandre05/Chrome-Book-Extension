// Records a trace in the app WebView while adb flings, then sums event time per thread/name.
const { chromium } = require(require.resolve('@playwright/test', { paths: [process.cwd()] }));
const { execFileSync } = require('child_process');
const ADB = process.env.LOCALAPPDATA + '/Android/Sdk/platform-tools/adb.exe';
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const page = browser
    .contexts()[0]
    .pages()
    .find((p) => p.url().startsWith('https://localhost'));
  const cdp = await page.context().newCDPSession(page);
  const events = [];
  cdp.on('Tracing.dataCollected', (e) => events.push(...e.value));
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', {
    traceConfig: {
      includedCategories: [
        'devtools.timeline',
        'disabled-by-default-devtools.timeline',
        'disabled-by-default-devtools.timeline.frame',
        'toplevel',
        'blink',
        'cc',
        'gpu',
        'viz',
        'v8',
      ],
    },
    transferMode: 'ReportEvents',
  });
  const dir =
    process.argv[2] === 'up' ? ['600', '400', '600', '1600'] : ['600', '1600', '600', '400'];
  for (let i = 0; i < 6; i++) {
    execFileSync(ADB, ['shell', 'input', 'swipe', ...dir, '120']);
  }
  await new Promise((r) => setTimeout(r, 1500));
  await cdp.send('Tracing.end');
  await done;
  const threads = new Map();
  for (const e of events) {
    if (e.ph === 'M' && e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args.name);
  }
  const sums = new Map();
  for (const e of events) {
    if (e.ph !== 'X' || !e.dur) continue;
    const t = threads.get(`${e.pid}:${e.tid}`) ?? 'other';
    const key = `${t} | ${e.name}`;
    const s = sums.get(key) ?? { total: 0, n: 0, max: 0 };
    s.total += e.dur / 1000;
    s.n++;
    s.max = Math.max(s.max, e.dur / 1000);
    sums.set(key, s);
  }
  const rows = [...sums.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 35);
  for (const [k, s] of rows) {
    console.log(
      `${s.total.toFixed(0).padStart(6)} ms  n=${String(s.n).padStart(5)}  max=${s.max.toFixed(1).padStart(6)}  ${k}`,
    );
  }
  await browser.close().catch(() => {});
  process.exit(0);
})();
