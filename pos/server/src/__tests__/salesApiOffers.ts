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

const PricingCheck = z.object({
  orderCreatedAt: z.string().optional(),
  totalAmount: z.number(),
  items: z.array(
    z.object({
      itemId: z.string(),
      productId: z.string(),
      quantity: z.number(),
      price: z.number(),
    }),
  ),
});

/**
 * The plans `/pos-client/pricing` applies, by product: what each takes off a unit, and the
 * products it gives one of per line; tests set them. `down` answers 503, as when offline.
 */
export const pricing: {
  plans: Map<string, { name: string; value: number; bonusProductIds?: string[] }>;
  down: boolean;
  checks: z.infer<typeof PricingCheck>[];
} = { plans: new Map(), down: false, checks: [] };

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

/** What the set plan gives an item, as `/pos-client/pricing` answers a line. */
const planLine = (item: z.infer<typeof PricingCheck>['items'][number]) => {
  const plan = pricing.plans.get(item.productId);

  return plan
    ? [
        {
          itemId: item.itemId,
          type: 'subtraction',
          value: plan.value,
          bonusProductIds: plan.bonusProductIds ?? [],
          reasons: [
            {
              planId: `plan-${item.productId}`,
              planName: plan.name,
              kind: 'discount',
              value: plan.value,
              posBase: false,
              window: null,
              matchedMoment: null,
            },
          ],
        },
      ]
    : [];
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
    const body = PricingCheck.parse(req.body);

    pricing.checks.push(body);

    if (pricing.down) {
      res.status(503).json({ message: 'Pricing is down' });

      return;
    }

    res.json({ lines: body.items.flatMap(planLine) });
  });

  app.post('/pos-client/pricing/schedule', (req, res) => {
    const { productIds } = z.object({ productIds: z.array(z.string()) }).parse(req.body);

    res.json({ plans: productIds.includes('p1') ? [HAPPY_HOUR] : [] });
  });
};
