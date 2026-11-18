import { createApp } from '#/server.ts';

/** The API on a free port, and a call as a POS client signed with `token`. */
export const startApp = async () => {
  const server = await new Promise<ReturnType<ReturnType<typeof createApp>['listen']>>(
    (resolve) => {
      const listening = createApp().listen(0, '127.0.0.1', () => resolve(listening));
    },
  );

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  const url = `http://127.0.0.1:${address.port}`;

  return {
    url,
    close: () => {
      server.close();
    },
    callPos: async (token: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}/pos-client${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      const json: unknown = await response.json();

      return { status: response.status, json };
    },
  };
};
