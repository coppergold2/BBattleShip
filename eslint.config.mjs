import js from '@eslint/js';
import globals from 'globals';
import reactX from 'eslint-plugin-react-x';
import reactDom from 'eslint-plugin-react-dom';
import reactJsx from 'eslint-plugin-react-jsx';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import importX from 'eslint-plugin-import-x';
import testingLibrary from 'eslint-plugin-testing-library';
import vitest from '@vitest/eslint-plugin';

const noDuplicateJsxProps = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { duplicate: 'Duplicate JSX property "{{name}}".' },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const names = new Set();
        for (const attribute of node.attributes) {
          if (attribute.type !== 'JSXAttribute') continue;
          const name = context.sourceCode.getText(attribute.name);
          if (names.has(name)) context.report({ node: attribute, messageId: 'duplicate', data: { name } });
          names.add(name);
        }
      },
    };
  },
};

export default [
  {
    files: ['src/**/*.{js,jsx}', 'server/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      ...js.configs.recommended.rules,
      'default-case': 'error',
      eqeqeq: ['error', 'smart'],
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-prototype-builtins': 'off',
      'no-useless-assignment': 'off',
    },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: { globals: globals.browser },
    plugins: {
      'react-x': reactX,
      'react-dom': reactDom,
      'react-jsx': reactJsx,
      'react-hooks': reactHooks,
      'jsx-a11y-x': jsxA11y,
      'import-x': importX,
      local: { rules: { 'no-duplicate-jsx-props': noDuplicateJsxProps } },
    },
    rules: {
      ...reactX.configs.recommended.rules,
      ...reactDom.configs.recommended.rules,
      ...reactJsx.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,
      ...importX.flatConfigs.recommended.rules,
      'import-x/first': 'error',
      'import-x/no-amd': 'error',
      'import-x/no-anonymous-default-export': 'error',
      'import-x/no-webpack-loader-syntax': 'error',
      'react-dom/no-string-style-prop': 'error',
      'react-dom/no-unsafe-target-blank': 'error',
      'local/no-duplicate-jsx-props': 'error',
      'react-x/exhaustive-deps': 'off',
      'react-x/no-array-index-key': 'off',
      'react-x/rules-of-hooks': 'off',
      'react-x/set-state-in-effect': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
    settings: {
      react: { version: 'detect' },
      'import-x/resolver': { node: { extensions: ['.js', '.jsx', '.json'] } },
    },
  },
  {
    files: ['src/**/*.jsx'],
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^React$' }],
    },
  },
  {
    // The dialog handles Escape and provides keyboard-accessible action buttons.
    files: ['src/components/HomeConfirmationDialog.jsx'],
    rules: {
      'jsx-a11y-x/click-events-have-key-events': 'off',
      'jsx-a11y-x/no-noninteractive-element-interactions': 'off',
    },
  },
  {
    files: ['src/**/*.test.{js,jsx}'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
    plugins: { 'testing-library': testingLibrary, vitest },
    rules: {
      ...testingLibrary.configs['flat/react'].rules,
      ...vitest.configs.recommended.rules,
    },
  },
  {
    files: ['server/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
];
