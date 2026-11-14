import { core } from '#/core.ts';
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

/**
 * A company receipt when a deal property says so (an unknown registration
 * number then fails the receipt) or the deal's company has a known one;
 * otherwise a receipt for a person.
 */
export const findBuyer = async (
  orgId: string,
  config: ReceiptConfig,
  source: BuyerSource,
): Promise<Buyer> => {
  const rules = config.buyer;
  const billType = rules.billTypeField ? textOf(source.properties[rules.billTypeField]) : '';

  if (COMPANY_VALUES.includes(billType)) {
    const regNo = rules.regNoField ? textOf(source.properties[rules.regNoField]) : '';

    return company(config.checkTaxpayerUrl, regNo, null);
  }

  if (!PERSON_VALUES.includes(billType) && rules.useDealCompany !== false && source.companyId) {
    const found = await dealCompany(orgId, config, source.companyId);

    if (found) return found;
  }

  return person(orgId, source.customerId);
};
