import type { Express } from 'express';
import { z } from 'zod';

// The stand-in sales API's coupons, loyalty and pricing plans, which the hub asks while pricing.

/** The one coupon the stand-in sales API knows: 10% off lattes. */
export const COUPON = { code: 'SAVE10', title: 'Ten off', productId: 'p1', percent: 10 };

const CouponCheck = z.object({
  code: z.string(),
  orderId: z.string().nullish(),
  lines: z.array(z.object({ productId: z.string(), quantity: z.number(), unitPrice: z.number() })),
});

/** What the hub asked `/pos-client/coupons/check`, in order. */
export const couponChecks: z.infer<typeof CouponCheck>[] = [];

/** The buyer's account: points in one wallet, a tier, some pending and some expiring soon. */
export const ACCOUNT = {
  status: 'active',
  balances: [
    {
      walletId: 'wallet-1',
      walletName: 'Points',
      balance: 120,
      pending: 8,
      tierName: 'Gold',
      archived: false,
      expiringSoon: 20,
      expiringAt: '2026-12-01T00:00:00.000Z',
    },
  ],
};

const EarnPreview = z.object({
  ownerId: z.string(),
  lines: z.array(z.object({ productId: z.string(), discount: z.number() })),
  totalAmount: z.number(),
});

/** What the hub asked `/pos-client/loyalty/earn-preview`, in order. */
export const earnPreviews: z.infer<typeof EarnPreview>[] = [];

/** A pricing plan on a product: `value` off each unit, and a free unit of each bonus id. */
interface Plan {
  name: string;
  value?: number;
  bonusProductIds?: string[];
}

const PricingQuery = z.looseObject({
  items: z.array(z.looseObject({ itemId: z.string(), productId: z.string() })),
});

/**
 * The plans `/pos-client/pricing` applies, by product, and what it was asked; `failure` makes it
 * drop the connection, as with no internet, or fail. Tests change them.
 */
export const pricing: {
  plans: Map<string, Plan>;
  asked: z.infer<typeof PricingQuery>[];
  failure: 'down' | 'error' | null;
} = { plans: new Map(), asked: [], failure: null };

const reasonOf = (plan: Plan, kind: 'discount' | 'bonus', value: number) => ({
  planId: `plan-${plan.name}`,
  planName: plan.name,
  kind,
  value,
  posBase: false,
  window: null,
  matchedMoment: null,
});

/** What the set plan gives an item, as `/pos-client/pricing` answers a line. */
const planLine = ({ itemId, productId }: z.infer<typeof PricingQuery>['items'][number]) => {
  const plan = pricing.plans.get(productId);
  const value = plan?.value ?? 0;
  const bonusProductIds = plan?.bonusProductIds ?? [];

  return {
    itemId,
    type: value ? 'subtraction' : '',
    value,
    bonusProductIds,
    reasons: plan
      ? [
          ...(value ? [reasonOf(plan, 'discount', value)] : []),
          ...(bonusProductIds.length ? [reasonOf(plan, 'bonus', 0)] : []),
        ]
      : [],
  };
};

/** What `/pos-client/pricing/schedule` answers: Happy hour on lattes, open until 17:00. */
export const HAPPY_HOUR = {
  planId: 'plan-happy',
  planName: 'Happy hour',
  scheduleMoment: 'checkout',
  active: true,
  matchedMoment: 'checkout',
  window: { type: 'daily', startTime: '15:00', endTime: '17:00' },
  endsAt: '2026-11-22T09:00:00.000Z',
  startsAt: null,
  endedAt: null,
};

/** Registers the routes on the stand-in sales API; `buyerId` is the customer with an account. */
export const offerRoutes = (app: Express, buyerId: string) => {
  app.post('/pos-client/coupons/check', (req, res) => {
    const body = CouponCheck.parse(req.body);

    couponChecks.push(body);

    if (body.code !== COUPON.code) {
      res.status(400).json({ message: `No coupon ${body.code}` });

      return;
    }

    res.json({
      code: COUPON.code,
      title: COUPON.title,
      kind: 'percent',
      value: COUPON.percent,
      discounts: body.lines.some((line) => line.productId === COUPON.productId)
        ? [{ productId: COUPON.productId, discountPercent: COUPON.percent }]
        : [],
    });
  });

  app.post('/pos-client/loyalty/owner', (req, res) => {
    const { ownerId } = z.object({ ownerId: z.string() }).parse(req.body);

    res.json({ account: ownerId === buyerId ? ACCOUNT : null });
  });

  app.post('/pos-client/loyalty/earn-preview', (req, res) => {
    const body = EarnPreview.parse(req.body);

    earnPreviews.push(body);
    res.json({
      earn: {
        campaignTitle: 'Earn 1%',
        walletName: 'Points',
        points: Math.floor(body.totalAmount / 10_000),
        skips: [],
        error: null,
      },
    });
  });

  app.post('/pos-client/pricing', (req, res) => {
    if (pricing.failure === 'down') {
      req.socket.destroy();

      return;
    }

    if (pricing.failure === 'error') {
      res.status(500).json({ message: 'Something went wrong' });

      return;
    }

    const query = PricingQuery.parse(req.body);

    pricing.asked.push(query);
    res.json({ lines: query.items.map(planLine) });
  });

  app.post('/pos-client/pricing/schedule', (req, res) => {
    const { productIds } = z.object({ productIds: z.array(z.string()) }).parse(req.body);

    res.json({ plans: productIds.includes('p1') ? [HAPPY_HOUR] : [] });
  });
};
