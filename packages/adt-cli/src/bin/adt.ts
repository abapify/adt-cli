#!/usr/bin/env node

// Set CLI mode before importing any modules
process.env.ADT_CLI_MODE = 'true';

import { main } from '../lib/cli';
import { isCliWriteSafetyDenialError } from '../lib/write-safety';

try {
  await main();
} catch (error) {
  if (!isCliWriteSafetyDenialError(error)) {
    console.error('❌ CLI Error:', (error as Error).message);
  }
  process.exit(1);
}
