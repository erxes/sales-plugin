// What the POS hub issues its own receipts with: the builder and the PosAPI calls sales uses,
// written once. The hub imports them as `@sales/api/ebarimt`.

export { type BuildConfig, buildReceipts, type Buyer, type ProductInfo } from './build.ts';

export { deleteReceipt, putReceipt } from './posapi.ts';
