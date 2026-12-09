import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdkTransport, type AdkContext } from '@abapify/adk';
import { CheckinService } from '../../../src/services/checkin/service';

describe('CheckinService request-scoped context', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses the explicit ADK context for transport validation', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'checkin-service-context-'));
    const adkContext = {
      client: {} as AdkContext['client'],
    } as AdkContext;
    const getTransport = vi
      .spyOn(AdkTransport, 'get')
      .mockResolvedValue({} as unknown as AdkTransport);

    try {
      const result = await new CheckinService().checkin({
        sourceDir: dir,
        format: 'abapgit',
        transport: 'DEVK900001',
        dryRun: false,
        adkContext,
      });

      expect(result.discovered).toBe(0);
      expect(getTransport).toHaveBeenCalledWith('DEVK900001', adkContext);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
