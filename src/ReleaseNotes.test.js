import { readFileSync } from 'fs';
import path from 'path';
import packageJson from '../package.json';

test('release history includes notes for the current version first', () => {
  const html = readFileSync(path.join(process.cwd(), 'public', 'release-notes.html'), 'utf8');
  const page = new DOMParser().parseFromString(html, 'text/html');
  const releases = page.querySelectorAll('article.release');

  expect(page.querySelector('h1').textContent).toBe('Release history');
  expect(releases.length).toBeGreaterThan(0);
  expect(releases[0].querySelector('h2').textContent).toBe(`Version ${packageJson.version}`);
  expect(releases[0].querySelectorAll('li').length).toBeGreaterThan(0);
});
