/**
 * PageRenderer - Framework component that renders PageResult
 *
 * Handles:
 * - Header with title/icon
 * - Page content
 * - Menu navigation with keyboard
 * - Footer
 */

import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Box, Text, useInput, useStdout } from 'ink';
import type { PageResult, MenuItem } from './types';
import {
  MENU_PAGE_SIZE,
  PAGE_FRAME_RESERVE_ROWS,
  PageViewportBudgetContext,
  menuRowBudget,
} from './viewport-budget';

interface PageRendererProps {
  result: PageResult;
  onNavigate: (url: string) => void;
  onBack: () => void;
  onAction?: (key: string) => void;
}

/**
 * Render a single menu item
 */
export function menuWindow(
  length: number,
  selectedIndex: number,
  pageSize = MENU_PAGE_SIZE,
): [number, number] {
  const start = Math.max(
    0,
    Math.min(selectedIndex - Math.floor(pageSize / 2), length - pageSize),
  );
  return [start, Math.min(length, start + pageSize)];
}

function MenuItemRow({
  item,
  isSelected,
}: Readonly<{
  item: MenuItem;
  isSelected: boolean;
}>) {
  const prefix = isSelected ? '❯ ' : '  ';

  return (
    <Text color={isSelected ? 'cyan' : undefined}>
      {prefix}
      {item.icon && `${item.icon} `}
      {item.label}
      {item.status && (
        <Text
          color={item.status.color}
          dimColor={!isSelected}
        >
          {' '}
          [{item.status.text}]
        </Text>
      )}
      {item.info && <Text dimColor> {item.info}</Text>}
    </Text>
  );
}

function ScrollableMenu({
  menu,
  selectedIndex,
}: Readonly<{ menu: MenuItem[]; selectedIndex: number }>): React.ReactNode {
  const [start, end] = menuWindow(menu.length, selectedIndex);
  return (
    <>
      {start > 0 && <Text dimColor> ↑ {start} more</Text>}
      {menu.slice(start, end).map((item, offset) => (
        <MenuItemRow
          key={item.key}
          item={item}
          isSelected={start + offset === selectedIndex}
        />
      ))}
      {end < menu.length && <Text dimColor> ↓ {menu.length - end} more</Text>}
    </>
  );
}

/**
 * PageRenderer component
 */
export function PageRenderer({
  result,
  onNavigate,
  onBack,
  onAction,
}: Readonly<PageRendererProps>): React.ReactNode {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const { stdout } = useStdout();
  const viewportBudget = useMemo(
    () => ({
      reserveRows: PAGE_FRAME_RESERVE_ROWS + menuRowBudget(result.menu.length),
      terminalRows: stdout.rows,
    }),
    [result.menu.length, stdout.rows],
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [result]);

  // Handle keyboard input
  useInput((input, key) => {
    if (key.upArrow) {
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (key.downArrow) {
      setSelectedIndex((i) => Math.min(result.menu.length - 1, i + 1));
    } else if (key.return) {
      const item = result.menu[selectedIndex];
      if (item.isBack) {
        onBack();
      } else if (item.href) {
        onNavigate(item.href);
      } else if (onAction) {
        onAction(item.key);
      }
    } else if (input === 'o' || input === 'O') {
      // Open XML in VS Code
      onAction?.('openXml');
    } else if (input === 'e' || input === 'E') {
      // Open in Eclipse ADT
      onAction?.('openAdt');
    }
  });

  return (
    <Box
      flexDirection="column"
      padding={1}
    >
      {/* Header */}
      <Box
        borderStyle="round"
        borderColor={result.color || 'cyan'}
        paddingX={2}
        marginBottom={1}
      >
        <Text
          bold
          color={result.color || 'cyan'}
        >
          {result.icon && `${result.icon} `}
          {result.title}
        </Text>
        {result.subtitle && <Text dimColor> ({result.subtitle})</Text>}
      </Box>

      {/* Content */}
      <PageViewportBudgetContext.Provider value={viewportBudget}>
        <Box
          flexDirection="column"
          marginBottom={1}
        >
          {result.content}
        </Box>
      </PageViewportBudgetContext.Provider>

      {/* Menu */}
      <Box flexDirection="column">
        <ScrollableMenu
          menu={result.menu}
          selectedIndex={selectedIndex}
        />
      </Box>

      {/* Footer */}
      <Box marginTop={1}>
        <Text dimColor>
          {result.footer || '[↑↓] navigate | [Enter] select'}
        </Text>
      </Box>
    </Box>
  );
}
