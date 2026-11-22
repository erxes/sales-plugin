import type { Inputs, Outputs } from '@sales/pos-server';

export type Config = Outputs['configs']['current'];

export type Product = Config['extraProducts'][number];

export type Order = Outputs['orders']['detail'];

export type OrderRow = Outputs['orders']['list']['orders'][number];

export type OrderItem = Order['items'][number];

export type OrderType = Order['type'];

export type OrderStatus = Order['status'];

export type ItemStatus = OrderItem['status'];

export type BillType = Inputs['orders']['settle']['billType'];

export type Cover = Outputs['covers']['detail'];

export type CoverDetail = Cover['details'][number];

/** One cashier's part of the daily report. */
export type ReportPart = Outputs['report']['daily'][number];

/** Which of an order's dates the report's range is of. */
export type ReportDateType = NonNullable<Inputs['report']['daily']['dateType']>;

/** What the order history asks the hub for. */
export type OrderListInput = Inputs['orders']['list'];
