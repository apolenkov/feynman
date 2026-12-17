// Connects shared Prettier settings while keeping single quotes and repo formatting options.
import type { Config } from 'prettier';

import sharedPrettier from './standards/prettier.json' with { type: 'json' };

const config: Config = {
  ...sharedPrettier,
  singleQuote: true,
  trailingComma: 'all',
  endOfLine: 'lf',
  embeddedLanguageFormatting: 'off',
};

export default config;
