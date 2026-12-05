import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createTransportService } from '../src/services/transports';

function serviceReturning(response: unknown) {
  const list = vi.fn().mockResolvedValue(response);
  const adt = {
    cts: { transportrequests: { list } },
  } as unknown as AdtClientType;
  return { service: createTransportService(adt), list };
}

describe('TransportService.list response extraction', () => {
  it('preserves direct array responses in order', async () => {
    const first = { number: 'DEVK900001', owner: 'DEVELOPER', status: 'D' };
    const second = { number: 'DEVK900002', owner: 'DEVELOPER', status: 'D' };
    const { service } = serviceReturning([first, second]);

    const result = await service.list();

    expect(result.map((transport) => transport.number)).toEqual([
      'DEVK900001',
      'DEVK900002',
    ]);
  });

  it('collects nested schema container requests in document order', async () => {
    const response = {
      root: {
        workbench: {
          modifiable: {
            request: [
              { number: 'DEVK900001', owner: 'DEVELOPER', status: 'D' },
              { number: 'DEVK900002', owner: 'DEVELOPER', status: 'D' },
            ],
          },
        },
      },
    };
    const { service } = serviceReturning(response);

    const result = await service.list();

    expect(result.map((transport) => transport.number)).toEqual([
      'DEVK900001',
      'DEVK900002',
    ]);
  });
});
