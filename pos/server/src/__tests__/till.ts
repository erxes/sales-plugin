import { createRouterClient } from '@orpc/server';
import { router } from '#/router.ts';
import { answer, config, PASSWORD, TOKEN } from './salesApi.ts';

/** The hub as a device calls it, signed in with `token` or not. */
export const hub = (token?: string) =>
  createRouterClient(router, { context: { authorization: token ? `Bearer ${token}` : undefined } });

/** The hub set up with a POS whose settings `pos` changes, and a cashier signed in. */
export const till = async (pos: Record<string, unknown> = {}) => {
  const base = config();

  answer.body = { ...base, pos: { ...base.pos, ...pos } };
  await hub().configs.fetch({ token: TOKEN });

  const { token } = await hub().auth.login({
    posId: 'pos-1',
    email: 'cashier@shop.test',
    password: PASSWORD,
  });

  return hub(token);
};
