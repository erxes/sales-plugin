import { randomUUID } from 'node:crypto';
import type { Customer } from '@erxes/core-contract';

const now = () => new Date().toISOString();

/** A customer as core would return it; tests add them with `addCustomer`. */
export const blankCustomer = (fields: Partial<Customer>): Customer => ({
  id: randomUUID(),
  firstName: null,
  middleName: null,
  lastName: null,
  avatarUrl: null,
  primaryEmail: null,
  emails: [],
  primaryPhone: null,
  phones: [],
  sex: null,
  birthDate: null,
  position: null,
  department: null,
  code: null,
  description: null,
  ownerId: null,
  state: 'customer',
  leadStageId: null,
  leadStageChangedAt: null,
  disqualifyReason: null,
  source: 'manual',
  sourceDetails: {},
  convertedAt: null,
  lastActivityAt: now(),
  tagIds: [],
  customFields: {},
  createdAt: now(),
  updatedAt: now(),
  ...fields,
});
