// Contact sheet: composed in the browser (handles PNG decoding and text).
import fs from 'node:fs';

export async function contactSheet(browser, items, out, title) {
  const page = await browser.newPage({ viewport: { width: 1620, height: 400 } });
  const cells = items.map((it) => `<figure><img src="data:image/png;base64,${fs.readFileSync(it.file).toString('base64')}"><figcaption>${it.label}</figcaption></figure>`).join('');
  await page.setContent(`<style>body{margin:0;padding:6px;background:#0e1018;color:#dde;font:14px monospace}h1{font:18px monospace;margin:4px}main{display:grid;grid-template-columns:repeat(3,528px);gap:8px}figure{margin:0}img{width:528px;display:block}figcaption{padding:2px}</style><h1>${title}</h1><main>${cells}</main>`);
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
}
