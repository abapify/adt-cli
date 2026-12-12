/**
 * Regression coverage for evidenced XSLT collection-path recognition in `adt ls`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lsCommand } from '../src/lib/commands/ls';

describe('adt ls XSLT URI mapping', () => {
  let directory = '';

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'adt-ls-xslt-'));
    await mkdir(join(directory, 'src'), { recursive: true });
    await writeFile(join(directory, '.abapgit.xml'), '<abapgit/>\n', 'utf8');
    await writeFile(
      join(directory, 'src', 'zxslt_sample.xslt.xml'),
      '<abapgit><attributes /></abapgit>\n',
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zxslt_sample.xslt.source.xml'),
      '<tt:transform xmlns:tt="http://www.sap.com/transformation-templates"/>\n',
      'utf8',
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it('emits the evidenced /sap/bc/adt/xslt/transformations collection path', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await lsCommand.parseAsync(['--json', '--dir', directory], {
      from: 'user',
    });

    expect(log).toHaveBeenCalledTimes(1);
    const output = JSON.parse(String(log.mock.calls[0]?.[0])) as Array<{
      uri: string;
      type: string;
      name: string;
    }>;
    expect(output).toEqual([
      {
        uri: '/sap/bc/adt/xslt/transformations/zxslt_sample',
        type: 'XSLT',
        name: 'ZXSLT_SAMPLE',
        path: 'src/zxslt_sample.xslt.xml',
      },
    ]);
  });
});
