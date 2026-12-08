import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { setContactsDown } from '#/test/fake-core.ts';
import { addProgram, loyalty } from '#/test/fake-loyalty.ts';
import { pointsOf } from '../../__tests__/helpers.ts';
import { customersIn, drain, pointsTo, segmentOf, tick } from './helpers.ts';

// Core signs each job; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

afterEach(() => {
  vi.useRealTimers();
});

const HOUR = 60 * 60 * 1000;
const start = new Date('2026-12-01T09:00:00Z');

/** The clock reads `hours` after the start from now on. */
const clockAt = (hours: number) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(start.getTime() + hours * HOUR));
};

/** Core's hourly delivery at `hours` after the start, and the runs it leaves. */
const tickAt = async (
  client: ReturnType<typeof clientAs>,
  org: string,
  id: string,
  hours: number,
) => {
  clockAt(hours);
  expect(await tick(app, org)).toBe(204);
  await drain(app, org);

  return (await client.loyaltyAssignments.runs({ assignmentId: id })).items;
};

describe('loyalty assignment schedules', () => {
  it('runs a daily one once a day for the segment’s newcomers, until its end', async () => {
    const org = 'org-asc1';
    const client = clientAs(org);
    const program = await addProgram(org);
    const [first, second, third] = customersIn(org, 3);
    const segment = segmentOf(org, first ? [first] : []);

    clockAt(0);

    const { id } = await client.loyaltyAssignments.create(
      pointsTo(segment.id, program.id, {
        schedule: 'daily',
        endsAt: new Date(start.getTime() + 49 * HOUR),
      }),
    );

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);
    segment.ids.push(second?.id ?? '');

    // An hour later it has run today.
    expect(await tickAt(client, org, id, 1)).toHaveLength(1);

    const [today] = await tickAt(client, org, id, 23);

    expect(today).toMatchObject({ status: 'done', awarded: 1, startedBy: null });
    segment.ids.push(third?.id ?? '');
    expect(await tickAt(client, org, id, 47)).toHaveLength(3);

    // Past its end it is done, and runs no more.
    expect(await tickAt(client, org, id, 50)).toHaveLength(3);
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({
      status: 'done',
      awarded: 3,
      lastRunAt: new Date(start.getTime() + 47 * HOUR),
    });
    await expect(client.loyaltyAssignments.activate({ id })).rejects.toThrow(
      'Its end date has passed',
    );

    expect(
      [first, second, third].map((customer) => pointsOf(org, customer ?? { id: '' }, program.id)),
    ).toEqual([500, 500, 500]);
  });

  it('waits for its time, then runs once', async () => {
    const org = 'org-asc2';
    const client = clientAs(org);
    const program = await addProgram(org);
    const segment = segmentOf(org, customersIn(org, 2));

    clockAt(0);

    const { id } = await client.loyaltyAssignments.create(
      pointsTo(segment.id, program.id, { runAt: new Date(start.getTime() + 2 * HOUR) }),
    );

    expect(await client.loyaltyAssignments.activate({ id })).toMatchObject({
      status: 'active',
      lastRunAt: null,
    });
    expect(await tickAt(client, org, id, 1)).toEqual([]);
    expect(await tickAt(client, org, id, 3)).toMatchObject([{ status: 'done', awarded: 2 }]);
    expect(await tickAt(client, org, id, 30)).toHaveLength(1);
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ status: 'done' });
  });

  it('ends a run with why when its reward can no longer be given', async () => {
    const org = 'org-asc3';
    const client = clientAs(org);
    const program = await addProgram(org);
    const segment = segmentOf(org, customersIn(org, 2));
    const fields = pointsTo(segment.id, program.id, { runAt: new Date(start.getTime() + HOUR) });

    clockAt(0);

    const { id } = await client.loyaltyAssignments.create(fields);
    const later = await client.loyaltyAssignments.create(fields);

    await client.loyaltyAssignments.activate({ id });
    // A member archives the programme in core.
    await loyalty.forOrg(org, { member: 'member-1' }).loyaltyPrograms.archive({ id: program.id });

    const why = `Loyalty programme "${program.name}" is archived`;

    expect(await tickAt(client, org, id, 2)).toMatchObject([
      { status: 'failed', awarded: 0, error: why },
    ]);
    await expect(client.loyaltyAssignments.activate({ id: later.id })).rejects.toThrow(why);
    await expect(client.loyaltyAssignments.runNow({ id })).rejects.toThrow(why);
  });

  it('carries on once core answers again, and ends the run when its segment is gone', async () => {
    const org = 'org-asc4';
    const client = clientAs(org);
    const program = await addProgram(org);
    const segment = segmentOf(org, customersIn(org, 2));
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, program.id));

    setContactsDown(org, true);
    await client.loyaltyAssignments.activate({ id });

    // Core out of reach: the job fails, so core delivers it again.
    expect(await drain(app, org)).toEqual([500]);
    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'running', awarded: 0 },
    ]);

    setContactsDown(org, false);
    expect(await drain(app, org)).toEqual([204]);
    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'done', awarded: 2 },
    ]);

    const gone = await client.loyaltyAssignments.create(pointsTo('no-longer-shared', program.id));

    await client.loyaltyAssignments.activate({ id: gone.id });
    await drain(app, org);
    expect((await client.loyaltyAssignments.runs({ assignmentId: gone.id })).items).toMatchObject([
      { status: 'failed', error: 'The segment is no longer shared in Contacts' },
    ]);
  });
});
