// JS CPU profile of the app page (main thread) while adb flings; prints top self-time functions.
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
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  // Swipe along the middle of the screen as currently rotated (portrait or landscape).
  const frame = /logicalFrame=\[0, 0, (\d+), (\d+)\]/.exec(
    execFileSync(ADB, ['shell', 'dumpsys', 'input']).toString(),
  );
  const [W, H] = frame ? [Number(frame[1]), Number(frame[2])] : [1200, 2000];
  const x = String(Math.round(W / 2));
  const lo = String(Math.round(H * 0.2));
  const hi = String(Math.round(H * 0.8));
  const dir = process.argv[2] === 'up' ? [x, lo, x, hi] : [x, hi, x, lo];
  for (let i = 0; i < 6; i++) execFileSync(ADB, ['shell', 'input', 'swipe', ...dir, '120']);
  await new Promise((r) => setTimeout(r, 1500));
  const { profile } = await cdp.send('Profiler.stop');
  const dt = new Map();
  const total = profile.timeDeltas.reduce((a, b) => a + b, 0);
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  profile.samples.forEach((id, i) =>
    self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)),
  );
  for (const [id, us] of self) {
    const n = byId.get(id);
    const f = n.callFrame;
    const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`;
    dt.set(key, (dt.get(key) ?? 0) + us);
  }
  console.log('total ms', (total / 1000).toFixed(0));
  [...dt.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .forEach(([k, us]) => console.log((us / 1000).toFixed(1).padStart(8), k));
  await browser.close().catch(() => {});
  process.exit(0);
})();
