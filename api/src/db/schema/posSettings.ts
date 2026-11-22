// The POS settings only the till reads, kept as JSON on `sales_pos` (pos.ts).

/** The kitchen screen: whether the till has one, when an order reaches it, and a ticket per order. */
export interface KitchenScreen {
  isActive?: boolean;
  /** `paid`: once paid; `click`: when the cashier presses Order; none: either. */
  showType?: 'paid' | 'click' | null;
  isPrint?: boolean;
}

/** The pick-up screen: how long a ready number stays up (`time`, minutes) or how many show (`count`). */
export interface WaitingScreen {
  isActive?: boolean;
  type?: 'time' | 'count' | null;
  value?: number | null;
  /** A page shown under the numbers, such as a menu or an ad. */
  contentUrl?: string;
}

/** The till's look: its logo, the receipt's icon and its main colour (`#5629b6`). */
export interface UiOptions {
  logo?: string;
  receiptIcon?: string;
  colors?: { primary?: string };
}

/** What cashiers may do beyond selling. */
export interface PermissionConfig {
  cashiers?: { seeReport?: boolean };
}
