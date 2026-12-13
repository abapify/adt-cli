/**
 * ADT TUI - Terminal UI Framework
 *
 * Page-based navigation with Ink for ADT APIs.
 * Pages return PageResult, framework handles rendering.
 */

// Main entry point
export { run, type RunOptions } from './run';
export { App, type AppProps } from './App';

// Main component
export { Navigator } from './Navigator';

// Framework renderer
export { PageRenderer } from './lib/PageRenderer';

// Bounded content windowing for long read-only content
export {
  WindowedRows,
  useAdaptiveContentPageSize,
  useContentWindow,
  contentWindow,
  clampWindowOffset,
  pageWindowOffset,
  DEFAULT_CONTENT_PAGE_SIZE,
  type AdaptiveContentPageSizeOptions,
  type ContentWindow,
  type ContentWindowInput,
  type PageWindowOffsetInput,
  type UseContentWindowInput,
  type WindowOffsetInput,
} from './lib/content-window';
// Context
export { NavigationProvider, useNavigation } from './lib/context';

// Parser
export { parseResponse, getActionName, categorizeLinks } from './lib/parser';

// Pages
export { genericPage } from './pages';

// Types
export type {
  HypermediaLink,
  ParsedResponse,
  NavigationEntry,
  FetchFn,
  ReadVerifiedTransactionFn,
  VerifiedTransactionSnapshot,
  PageProps,
  PageResult,
  MenuItem,
  PageComponent,
  Route,
} from './lib/types';
