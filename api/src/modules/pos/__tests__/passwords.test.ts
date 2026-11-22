import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { clientAs } from '#/test/client.ts';
import { startApp } from '#/test/app.ts';
import { addUser } from '#/test/fake-core.ts';

const app = await startApp();

afterAll(app.close);

const Config = z
  .object({
    users: z.array(
      z.object({ id: z.string(), email: z.string().nullable(), isAdmin: z.boolean() }).loose(),
    ),
  })
  .loose();

const Hash = z.object({ users: z.array(z.object({ passwordHash: z.string() }).loose()) }).loose();

describe('till passwords', () => {
  it('sends the POS’s admins and cashiers with a password to the till, hashed', async () => {
    const client = clientAs('org-tp1');

    addUser('org-tp1', 'u-admin', 'admin@shop.test');
    addUser('org-tp1', 'u-cashier', 'cashier@shop.test');
    addUser('org-tp1', 'u-none', 'none@shop.test');

    const created = await client.pos.create({
      name: 'Bar',
      adminIds: ['u-admin'],
      cashierIds: ['u-cashier', 'u-none'],
    });

    await client.posPasswords.set({ userId: 'u-admin', password: 'Admin-pass-1' });
    await client.posPasswords.set({ userId: 'u-cashier', password: 'Cashier-pass-1' });

    const { json } = await app.callPos(created.token, '/config');

    expect(Config.parse(json).users.toSorted((a, b) => a.id.localeCompare(b.id))).toMatchObject([
      { id: 'u-admin', email: 'admin@shop.test', isAdmin: true },
      { id: 'u-cashier', email: 'cashier@shop.test', isAdmin: false },
    ]);
    expect(Hash.parse(json).users.every((user) => user.passwordHash.startsWith('scrypt$'))).toBe(
      true,
    );
    expect(JSON.stringify(json)).not.toContain('Cashier-pass-1');
  });

  it('lists who has one, and forgets a removed one', async () => {
    const client = clientAs('org-tp2');

    await client.posPasswords.set({ userId: 'u-1', password: 'First-pass-1' });
    await client.posPasswords.set({ userId: 'u-1', password: 'Second-pass-1' });
    await client.posPasswords.set({ userId: 'u-2', password: 'Other-pass-1' });
    await client.posPasswords.remove({ userId: 'u-2' });

    expect(await client.posPasswords.list({ userIds: ['u-1', 'u-2'] })).toMatchObject([
      { userId: 'u-1' },
    ]);
  });

  it('keeps each organisation’s passwords to itself', async () => {
    await clientAs('org-tp3').posPasswords.set({ userId: 'u-1', password: 'Their-pass-1' });

    expect(await clientAs('org-tp4').posPasswords.list({ userIds: ['u-1'] })).toEqual([]);
  });

  it('refuses a short password and a member without pos.manage', async () => {
    await expect(
      clientAs('org-tp5').posPasswords.set({ userId: 'u-1', password: 'short' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      clientAs('org-tp5', ['sales.pos.view']).posPasswords.set({
        userId: 'u-1',
        password: 'Long-enough-1',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
