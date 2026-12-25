import js from '@eslint/js'
import globals from 'globals'

// .jsx 由 oxlint 檢查（.oxlintrc.json），這裡只看純 JavaScript
export default [
  { ignores: ['android/**', 'ios/**', 'dist/**', 'node_modules/**'] },
  js.configs.recommended,
  { files: ['src/**/*.js', 'tests/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['scripts/**/*.mjs'], languageOptions: { globals: globals.node } },
]
