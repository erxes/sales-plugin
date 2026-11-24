import { EbarimtSettings, PaymentGateway } from '@erxes/core-contract';
import { z } from 'zod';
import { Id } from '#/modules/shared.ts';

/** A payment gateway as a seller offers it: core's connection, and what payers know it as. */
export const OfferedGateway = PaymentGateway.pick({
  id: true,
  key: true,
  name: true,
  integrationName: true,
  pays: true,
});

export type OfferedGateway = z.infer<typeof OfferedGateway>;

/** An eBarimt config as the payments card lists it. */
export const EbarimtChoice = EbarimtSettings.pick({
  id: true,
  name: true,
  isDefault: true,
  status: true,
});

/** Where a seller's receipts go: core's eBarimt config's PosAPI and the merchant it issues for. */
export const EbarimtTaxpayer = EbarimtSettings.pick({
  id: true,
  name: true,
  posApiUrl: true,
  companyName: true,
  merchantTin: true,
  posNo: true,
  districtCode: true,
  branchNo: true,
  vatPercent: true,
  cityTaxPercent: true,
  classificationCode: true,
});

/** What the payments card offers: core's active gateways and every eBarimt config. */
export const PaymentOptions = z.object({
  gateways: z.array(OfferedGateway),
  ebarimtConfigs: z.array(EbarimtChoice),
});

/** A seller's choice: the gateways it offers, first shown first, and its eBarimt config. */
export const PaymentChoice = z.object({
  id: Id,
  gatewayIds: z
    .array(Id)
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length, 'A gateway is listed twice'),
  /** Null: the organisation's default config. */
  ebarimtId: Id.nullable(),
});

/** A seller's choice as saved. */
export const SavedChoice = z.object({
  id: z.string(),
  paymentGatewayIds: z.array(z.string()),
  ebarimtId: z.string().nullable(),
});
