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
