import { readFileSync, existsSync } from 'fs';
import path from 'path';

const read = (...parts) => readFileSync(path.join(process.cwd(), ...parts), 'utf8');

test('publishes consistent, crawlable URLs and social previews', () => {
  const page = new DOMParser().parseFromString(read('index.html'), 'text/html');
  const canonical = page.querySelector('link[rel="canonical"]').href;
  const sitemap = new DOMParser().parseFromString(read('public', 'sitemap.xml'), 'application/xml');
  const releasePage = new DOMParser().parseFromString(read('public', 'release-notes.html'), 'text/html');
  const locations = Array.from(sitemap.getElementsByTagNameNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'loc'))
    .map((element) => element.textContent);

  expect(sitemap.querySelector('parsererror')).toBeNull();
  expect(locations).toEqual([canonical, releasePage.querySelector('link[rel="canonical"]').href]);
  expect(read('public', 'robots.txt')).toContain(`Sitemap: ${new URL('/sitemap.xml', canonical).href}`);
  expect(page.querySelector('meta[property="og:url"]').content).toBe(canonical);
  expect(page.querySelector('meta[property="og:title"]').content).toBe(page.title);
  expect(page.querySelector('meta[name="description"]').content).not.toBe('');
  expect(page.querySelector('#root h1').textContent).toBe('Play Battleship Online');
  expect(page.querySelector('#root a').getAttribute('href')).toBe('%BASE_URL%release-notes.html');

  const image = new URL(page.querySelector('meta[property="og:image"]').content);
  expect(image.origin).toBe(new URL(canonical).origin);
  expect(page.querySelector('meta[name="twitter:image"]').content).toBe(image.href);
  expect(existsSync(path.join(process.cwd(), 'public', path.basename(image.pathname)))).toBe(true);
});

test('describes account-free guest play in search and social previews', () => {
  const page = new DOMParser().parseFromString(read('index.html'), 'text/html');
  const description = page.querySelector('meta[name="description"]').content;
  const socialDescriptions = [
    page.querySelector('meta[property="og:description"]').content,
    page.querySelector('meta[name="twitter:description"]').content,
  ];

  expect(page.title).toMatch(/without an account/i);
  expect(description).toMatch(/without an account/i);
  expect(description).toMatch(/guest/i);
  expect(description).toMatch(/account to save match history/i);
  for (const socialDescription of socialDescriptions) {
    expect(socialDescription).toMatch(/no account.*guest/i);
  }
});
