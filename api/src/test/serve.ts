import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Starts `server` on a free port and answers its URL at `host`. Loopback listens on loopback
 * only; any other host, as a container sees this machine, on every interface.
 */
export const listen = async (server: Server, host: string) => {
  const local = host === '127.0.0.1';

  await new Promise<void>((resolve) => server.listen(0, local ? host : '0.0.0.0', resolve));

  const address: AddressInfo | string | null = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return `http://${host}:${String(port)}`;
};

/** Stops `server`, dropping the connections a client kept open. */
export const close = (server: Server) =>
  new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
