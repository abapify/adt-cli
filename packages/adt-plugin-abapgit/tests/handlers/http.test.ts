import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { httpServiceHandler } from '../../src/lib/handlers/objects/http.ts';

/**
 * R3TR HTTP (HTTP service / UCON) serialization tests: handler order parity
 * between `serviceOrder` and the ADK SICF-style `handlerOrder`/`order`
 * evidence.
 */
describe('HTTP handler', () => {
  it('falls back from serviceOrder to the SICF-style handlerOrder evidence', async () => {
    const handler = httpServiceHandler;

    const files = await handler.serialize({
      name: 'Z_DEMO_HTTP_SERVICE',
      description: 'HTTP service snapshot',
      handlerClass: 'ZCL_DEMO_HANDLER',
      handlerOrder: '7',
    });

    const content = files[0]!.content;
    assert.match(content, /<SERVICEORDER>7<\/SERVICEORDER>/);
    assert.match(content, /<SERVICEHANDLER>ZCL_DEMO_HANDLER<\/SERVICEHANDLER>/);
  });

  it('prefers explicit serviceOrder over handlerOrder', async () => {
    const handler = httpServiceHandler;

    const files = await handler.serialize({
      name: 'Z_DEMO_HTTP_SERVICE',
      handlerClass: 'ZCL_DEMO_HANDLER',
      serviceOrder: '3',
      handlerOrder: '7',
    });

    assert.match(files[0]!.content, /<SERVICEORDER>3<\/SERVICEORDER>/);
  });

  it('maps handler rows through order or serviceOrder evidence with positional fallback', async () => {
    const handler = httpServiceHandler;

    const files = await handler.serialize({
      name: 'Z_DEMO_HTTP_SERVICE',
      handlers: [
        { handler: 'ZCL_DEMO_HANDLER_A', order: '7' },
        { handler: 'ZCL_DEMO_HANDLER_B', serviceOrder: '2' },
        { handler: 'ZCL_DEMO_HANDLER_C' },
      ],
    });

    const content = files[0]!.content;
    const orders = [
      ...content.matchAll(/<SERVICEORDER>([^<]*)<\/SERVICEORDER>/g),
    ].map((match) => match[1]);
    assert.deepEqual(orders, ['7', '2', '03']);
    assert.match(
      content,
      /<SERVICEHANDLER>ZCL_DEMO_HANDLER_A<\/SERVICEHANDLER>/,
    );
    assert.match(
      content,
      /<SERVICEHANDLER>ZCL_DEMO_HANDLER_B<\/SERVICEHANDLER>/,
    );
    assert.match(
      content,
      /<SERVICEHANDLER>ZCL_DEMO_HANDLER_C<\/SERVICEHANDLER>/,
    );
  });

  it('parses handler rows back with service order evidence', () => {
    const handler = httpServiceHandler;
    assert.ok(handler.fromAbapGit);

    const data = handler.fromAbapGit({
      HTTPID: 'Z_DEMO_HTTP_SERVICE',
      HTTPHDL: {
        UCONSERVHANDLER: [
          {
            ID: 'Z_DEMO_HTTP_SERVICE',
            VERSION: 'A',
            SERVICEORDER: '7',
            SERVICEHANDLER: 'ZCL_DEMO_HANDLER',
          },
        ],
      },
    });

    assert.equal(data.handlerClass, 'ZCL_DEMO_HANDLER');
    assert.equal(data.serviceOrder, '7');
    assert.deepEqual(data.handlers, [
      { handler: 'ZCL_DEMO_HANDLER', serviceOrder: '7' },
    ]);
  });
});
