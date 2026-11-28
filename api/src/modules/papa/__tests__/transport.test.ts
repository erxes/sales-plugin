import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '#/config.ts';
import { FAKE_PAPA_SECRET } from '#/test/fake-papa-store.ts';
import { connect, isUncertain, PapaError, send } from '../transport.ts';

// Papa's envelope, its refusals, and signing in again when Papa turns a kept token down.

const url = config.papaUrls.test;

const ClientInfo = z.object({ owner_id: z.string() });

/** A connection whose token starts as `kept`, and the tokens it was given. */
const connection = (kept: string | null, clientSecret = FAKE_PAPA_SECRET) => {
  const given: string[] = [];
  let token = kept;

  const papa = connect(
    { url, clientId: 'client-1', clientSecret },
    {
      get: () => Promise.resolve(token),
      set: (fresh) => {
        token = fresh;
        given.push(fresh);

        return Promise.resolve();
      },
    },
  );

  return { papa, given };
};

describe('papa transport', () => {
  it('tells an answer Papa may have acted on from a refusal', () => {
    expect(isUncertain(new PapaError('no answer', 0))).toBe(true);
    expect(isUncertain(new PapaError('gateway', 503))).toBe(true);
    expect(isUncertain(new PapaError('server', 500))).toBe(true);
    expect(isUncertain(new PapaError('refused', 400))).toBe(false);
    expect(isUncertain(new PapaError('missing', 404))).toBe(false);
    expect(isUncertain(new Error('other'))).toBe(false);
  });

  it('signs in on first use, and once more when Papa turns the kept token down', async () => {
    const fresh = connection(null);

    await expect(fresh.papa.call('/client/get', {}, ClientInfo)).resolves.toEqual({
      owner_id: 'biz-1',
    });
    expect(fresh.given).toEqual(['token-client-1']);

    const stale = connection('stale');

    await expect(stale.papa.call('/client/get', {}, ClientInfo)).resolves.toEqual({
      owner_id: 'biz-1',
    });
    expect(stale.given).toEqual(['token-client-1']);

    const kept = connection('token-client-1');

    await kept.papa.call('/client/get', {}, ClientInfo);
    expect(kept.given).toEqual([]);
  });

  it("says Papa's refusal, an answer it does not know, and no answer at all", async () => {
    const wrong = connection(null, 'wrong').papa.authenticate();

    await expect(wrong).rejects.toMatchObject({ name: 'PapaError', status: 401 });
    await expect(wrong).rejects.toThrow(/^Papa \/auth\/token: .*client буруу/);

    const unknown = send(url, '/no-such-endpoint', {}, z.unknown());

    await expect(unknown).rejects.toMatchObject({ status: 404 });
    await expect(unknown).rejects.toThrow(/^Papa \/no-such-endpoint: .*no route/);
    await expect(send(url, '/app/init', {}, z.string())).rejects.toMatchObject({
      status: 502,
      message: 'Papa /app/init answered in a shape erxes does not know',
    });
    const gone = send('http://127.0.0.1:1', '/app/init', {}, z.unknown());

    await expect(gone).rejects.toMatchObject({ status: 0 });
    await expect(gone).rejects.toThrow(/^Papa could not be reached: /);
  });
});
