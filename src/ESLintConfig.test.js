import { ESLint } from 'eslint';

const eslint = new ESLint();

test.each([
  ['src/example.jsx', 'export function Example() { return <Missing />; }', 'no-undef'],
  ['src/example.jsx', 'export function Example() { return <img src="ship.png" />; }', 'jsx-a11y-x/alt-text'],
  [
    'src/example.jsx',
    'export function Example() { return <button disabled disabled>Play</button>; }',
    'local/no-duplicate-jsx-props',
  ],
  [
    'src/example.jsx',
    'import { useEffect } from "react"; export function Example({ active }) { if (active) useEffect(() => {}, []); return null; }',
    'react-hooks/rules-of-hooks',
  ],
  [
    'src/example.test.jsx',
    'import { render } from "@testing-library/react"; test("example", () => { const { container } = render(null); expect(container.firstChild).toBeNull(); });',
    'testing-library/no-node-access',
  ],
  ['server/example.js', 'const value = 1; if (value == 1) console.log(value);', 'eqeqeq'],
])('reports %s lint violations', async (filePath, code, ruleId) => {
  const [result] = await eslint.lintText(code, { filePath });
  expect(result.messages.map((message) => message.ruleId)).toContain(ruleId);
}, 30000);

test('accepts valid frontend and backend code', async () => {
  for (const [filePath, code] of [
    ['src/example.jsx', 'export function Example() { return <img src="ship.png" alt="Ship" />; }'],
    ['src/example.jsx', 'export function Example() { return <><button disabled>A</button><button disabled>B</button></>; }'],
    ['server/example.js', 'const value = 1; if (value === 1) console.log(value);'],
  ]) {
    const [result] = await eslint.lintText(code, { filePath });
    expect(result.messages).toEqual([]);
  }
}, 30000);
