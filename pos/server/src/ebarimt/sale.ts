import { type BuildConfig, buildReceipts, type Buyer, type ProductInfo } from '@sales/api/ebarimt';
import type { ClientConfig, ReceiptTax } from '@sales/api/pos-client';
import type { OrderDetail } from '#/orders/queries.ts';

// What the hub's receipt holds, built from the paid order and the POS's config with the builder
// sales uses for its own receipts (`@sales/api/ebarimt`), so the two tax a sale alike.

type Taxpayer = NonNullable<ClientConfig['ebarimt']>;

/** Each product the POS sells, as the receipt names it. */
const productsOf = (config: ClientConfig) => {
  const products = [
    ...config.productGroups.flatMap((group) => group.products),
    ...config.extraProducts,
  ];

  return new Map<string, ProductInfo>(
    products.map((product) => [
      product.id,
      { code: product.code, barcode: product.barcode, unit: product.unit },
    ]),
  );
};

/** What was paid, by payment type: cash, mobile and the rest. */
const paymentsOf = (order: OrderDetail) => {
  const payments: Record<string, number> = {};

  const add = (type: string, amount: number) => {
    if (amount > 0) payments[type] = (payments[type] ?? 0) + amount;
  };

  add('cash', order.cashAmount);
  add('mobile', order.mobileAmount);

  for (const paid of order.paidAmounts) add(paid.type, paid.amount);

  return payments;
};

/** The merchant from core's config; every payment but cash is by card, as before. */
const configOf = (taxpayer: Taxpayer, payments: Record<string, number>): BuildConfig => ({
  merchantTin: taxpayer.merchantTin,
  districtCode: taxpayer.districtCode,
  branchNo: taxpayer.branchNo,
  posNo: taxpayer.posNo,
  classificationCode: taxpayer.classificationCode,
  paymentCodes: Object.fromEntries(
    Object.keys(payments)
      .filter((type) => type !== 'cash')
      .map((type) => [type, 'PAYMENT_CARD' as const]),
  ),
  preTaxPaymentTypes: [],
});

/**
 * The order's tax: as it was paid, else (paid before the hub took core's taxes) the POS's now.
 * A line keeps its exception to it.
 */
const taxOf = (order: OrderDetail, tax: ReceiptTax) => ({
  taxInfo: order.taxInfo ?? tax.taxInfo,
  lineTax: (item: OrderDetail['items'][number]) =>
    order.taxInfo ? item.taxInfo : (tax.products[item.productId] ?? null),
});

/** The receipt PosAPI gets for the paid order, and its lines taxed NOT_SEND kept apart. */
export const buildSale = (
  config: ClientConfig,
  { taxpayer, tax }: { taxpayer: Taxpayer; tax: ReceiptTax },
  order: OrderDetail,
  buyer: Buyer,
) => {
  const payments = paymentsOf(order);
  const { taxInfo, lineTax } = taxOf(order, tax);

  return buildReceipts({
    content: {
      number: order.number,
      date: order.paidAt ?? new Date(),
      lines: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discount: item.discount,
        amount: Math.round(item.quantity * item.unitPrice) - item.discount,
        taxInfo: lineTax(item),
      })),
      payments,
      unreceipted: config.pos.paymentTypes
        .filter((type) => type.skipEbarimt)
        .map((type) => type.type),
    },
    config: configOf(taxpayer, payments),
    taxInfo,
    groups: tax.groups,
    products: productsOf(config),
    buyer,
    inactiveId: null,
  });
};
