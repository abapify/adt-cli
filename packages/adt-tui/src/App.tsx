/**
 * Main App Component
 *
 * Entry point for the TUI application.
 */

import * as React from 'react';
import { useState, useEffect, useDebugValue } from 'react';
import { useStdout } from 'ink';
import { Navigator } from './Navigator';
import type { FetchFn, ReadVerifiedTransactionFn } from './lib/types';
import type { Router } from './lib/router';

export interface AppProps {
  /** Optional starting URL - if not provided, shows prompt */
  startUrl?: string;
  /** Fetch function for making HTTP requests */
  fetch: FetchFn;
  /** Optional service-backed transaction reader for narrow TRAN enrichment. */
  readVerifiedTransaction?: ReadVerifiedTransactionFn;
  /** Optional custom router */
  router?: Router;
  /** SAP system name for ADT links (e.g., 'TRL', 'NPL') */
  systemName?: string;
}

/**
 * Main TUI Application
 */
export function App({
  startUrl,
  fetch,
  readVerifiedTransaction,
  router: _router,
  systemName,
}: Readonly<AppProps>): React.ReactNode {
  // The counter value only exists to force a re-render on resize; reading it
  // via useDebugValue keeps the state consumed without touching the render
  // tree (useDebugValue is a no-op outside React DevTools).
  const [resizeKey, setResizeKey] = useState(0);
  useDebugValue(resizeKey);

  const { stdout } = useStdout();

  // Handle terminal resize - just trigger re-render, don't clear. Listen to
  // the stdout stream Ink was given rather than process.stdout so custom or
  // test stdout streams use the same resize path.
  useEffect(() => {
    const handleResize = () => {
      setResizeKey((k) => k + 1);
    };

    stdout.on('resize', handleResize);
    return () => {
      stdout.off('resize', handleResize);
    };
  }, [stdout]);

  return (
    <Navigator
      startUrl={startUrl}
      fetch={fetch}
      readVerifiedTransaction={readVerifiedTransaction}
      systemName={systemName}
    />
  );
}
