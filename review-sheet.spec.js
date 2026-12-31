const { test, expect } = require('@playwright/test');

test('a review opens only the requested sheet in the native viewer with no project', async ({ page }) => {
  const requests = [];
  page.on('request', r => { if (/\/functions\/v1\/|\/rest\/v1\//.test(r.url())) requests.push(r.url()); });
  await page.goto('/');
  const status = await page.evaluate(async () => {
    const pdf = await (await fetch('/test-page.pdf')).arrayBuffer();
    const iframe = document.createElement('iframe');
    iframe.src = '/app/?reviewSheet=1';
    iframe.width = '920';
    iframe.height = '640';
    return new Promise(resolve => {
      iframe.onload = () => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => {
          if (data === 'ready') port1.postMessage({ pdf, sheet: 'P4.6' }, [pdf]);
          else resolve(data);
        };
        iframe.contentWindow.postMessage('clicktooling:review-sheet:1', location.origin, [port2]);
      };
      document.body.appendChild(iframe);
    });
  });
  expect(status).toBe('opened');
  const frame = page.frames().find(f => f.url().includes('reviewSheet'));
  expect(await frame.evaluate(() => {
    const s = window.App.state;
    return [s.isViewer, s.canCheckOut, !!s.currentProjectId, !!s.viewToken, s.pages.length, s.pages[0].label];
  })).toEqual([true, false, false, false, 1, 'P4.6']);
  await expect(frame.locator('#viewLinkDeadScreen')).toBeHidden();
  await expect(frame.locator('#counterBtn')).toBeHidden();
  expect(requests).toEqual([]);
});

test('a standalone review URL cannot open an existing project', async ({ page }) => {
  await page.goto('/app/?reviewSheet=1');
  await expect(page.locator('#viewLinkDeadScreen')).toBeVisible();
  expect(await page.evaluate(() => window.App.state.pages.length)).toBe(0);
});

test('independent workspaces keep the robot geometry and use native calibrated lengths without checkout', async ({ page }) => {
  const writes = [];
  page.on('request', r => { if (/\/(functions|rest|storage)\/v1\//.test(r.url())) writes.push(r.url()); });
  await page.goto('/');
  const check = async work => page.evaluate(async work => {
    const pdf = await (await fetch('/test-page.pdf')).arrayBuffer();
    const iframe = document.createElement('iframe');
    iframe.src = '/app/?reviewSheet=1';
    return new Promise(resolve => {
      iframe.onload = () => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => {
          if (data === 'ready') port1.postMessage({ pdf, sheet: 'P101', work }, [pdf]);
          else {
            const state = iframe.contentWindow.App.state;
            resolve([data, state.currentProjectName, !!state.currentProjectId, state.canCheckOut,
              state.pages[0]?.canvases[0].annotations.counterMarkers.mark?.length]);
          }
        };
        iframe.contentWindow.postMessage('clicktooling:takeoff:1', location.origin, [port2]);
      };
      document.body.appendChild(iframe);
    });
  }, work);
  const work = { side: 'Astra', points: [[50, 60]], lines: [[100, 200, 300, 200]], scale: [0, 0, 100, 0, 10] };
  const [receipt, name, saved, editable, count] = await check(work);
  expect(receipt.feet).toBeCloseTo(20);
  expect([name, saved, editable, count]).toEqual(['Astra · P101', false, false, 1]);
  const [other, second] = await check({ ...work, side: 'Fable', points: [], scale: null });
  expect(second).toBe('Fable · P101');
  expect(other).toMatchObject({ points: 0, lines: 1, feet: null, ppu: null });
  expect((await check({ ...work, points: [[1001, 0]] }))[0]).toBe('failed');
  expect((await check({ ...work, scale: [0,0,0,0,3] }))[0]).toBe('failed');
  expect(writes).toEqual([]);
});
