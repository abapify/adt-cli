import { request as httpsRequest } from 'node:https';

export function postFormForJson<T>(
  url: URL,
  headers: Record<string, string>,
  body: string,
): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  json(): Promise<T>;
}> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method: 'POST', headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on('error', reject);
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          ok:
            response.statusCode !== undefined &&
            response.statusCode >= 200 &&
            response.statusCode < 300,
          status: response.statusCode ?? 0,
          statusText: response.statusMessage ?? '',
          json() {
            return Promise.resolve(JSON.parse(text) as T);
          },
        });
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
