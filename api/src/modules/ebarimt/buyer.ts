import { core } from '#/core.ts';
import type { BillTo } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import type { Buyer } from './build.ts';
import type { ReceiptConfig } from './config.ts';
import { findCompany, looksLikeCompanyNo } from './posapi.ts';

const COMPANY_VALUES = ['Байгууллага', 'Company', 'B2B', 'B2B_RECEIPT', '3'];
const PERSON_VALUES = ['Хувь хүн', 'Customer', 'B2C', 'B2C_RECEIPT', '1'];

/** Who bought: core's customer and company, and the sale's own properties. */
export interface BuyerSource {
  customerId: string | null;
  companyId: string | null;
  properties: Record<string, unknown>;
  /** What the sale says outright (a POS order); otherwise read from `properties`. */
  billTo?: BillTo | null;
}

const textOf = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

const company = async (checkTaxpayerUrl: string, no: string, name: string | null) => {
  const found = await findCompany(checkTaxpayerUrl, no);

  return {
    type: 'B2B_RECEIPT' as const,
    customerTin: found.tin,
    customerName: found.name ?? name,
    consumerNo: null,
  };
};

/** The deal's company, when its code is a registration number the tax office knows. */
const dealCompany = async (orgId: string, config: ReceiptConfig, companyId: string) => {
  try {
    const found = await core.forOrg(orgId).companies.get({ id: companyId });
    const code = found.code?.trim() ?? '';

    return looksLikeCompanyNo(code)
      ? await company(config.checkTaxpayerUrl, code, found.primaryName)
      : null;
  } catch (error) {
    logger.warn({ err: error, orgId, companyId }, 'eBarimt: no tax number for the company');

    return null;
  }
};

/** A person: a code of 8 digits is their eBarimt consumer number. */
const person = async (orgId: string, customerId: string | null): Promise<Buyer> => {
  const buyer: Buyer = {
    type: 'B2C_RECEIPT',
    customerTin: null,
    customerName: null,
    consumerNo: null,
  };

  if (!customerId) return buyer;

  try {
    const customer = await core.forOrg(orgId).customers.get({ id: customerId });
    const name = [customer.firstName, customer.lastName].filter(Boolean).join(' ');

    return {
      ...buyer,
      customerName: name || customer.primaryEmail || customer.primaryPhone,
      consumerNo: customer.code && /^\d{8}$/.test(customer.code) ? customer.code : null,
    };
  } catch (error) {
    logger.warn({ err: error, orgId, customerId }, 'eBarimt: could not read the customer');

    return buyer;
  }
};

/** What the deal's properties ask for, under the field names the settings give. */
const askedIn = (
  rules: ReceiptConfig['buyer'],
  properties: Record<string, unknown>,
): BillTo | null => {
  const billType = rules.billTypeField ? textOf(properties[rules.billTypeField]) : '';

  if (COMPANY_VALUES.includes(billType)) {
    return { type: 'company', regNo: rules.regNoField ? textOf(properties[rules.regNoField]) : '' };
  }

  return PERSON_VALUES.includes(billType) ? { type: 'person' } : null;
};

/**
 * A company receipt when the sale says so (an unknown registration
 * number then fails the receipt) or the deal's company has a known one;
 * otherwise a receipt for a person.
 */
export const findBuyer = async (
  orgId: string,
  config: ReceiptConfig,
  source: BuyerSource,
): Promise<Buyer> => {
  const asked = source.billTo ?? askedIn(config.buyer, source.properties);

  if (asked?.type === 'company') return company(config.checkTaxpayerUrl, asked.regNo, null);

  if (asked?.type !== 'person' && config.buyer.useDealCompany !== false && source.companyId) {
    const found = await dealCompany(orgId, config, source.companyId);

    if (found) return found;
  }

  return person(orgId, source.customerId);
};
