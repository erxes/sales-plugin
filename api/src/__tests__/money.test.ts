import { describe, expect, it } from 'vite-plus/test';
import { convertAmount, inBase } from '#/money.ts';

describe('money between currencies', () => {
  it('converts between smallest units of currencies with different decimals', () => {
    // $12.50 at ₮3,450 is ₮43,125.00.
    expect(convertAmount(1_250, 3450, 'USD', 'MNT')).toBe(4_312_500);
    // ¥1,000 at ₮22.50 is ₮22,500.00.
    expect(convertAmount(1_000, 22.5, 'JPY', 'MNT')).toBe(2_250_000);
    // 1.000 KWD at ₮11,200 is ₮11,200.00.
    expect(convertAmount(1_000, 11_200, 'KWD', 'MNT')).toBe(1_120_000);
  });

  it('rounds half away from zero, even where floating point falls short of the half', () => {
    // $1.00 at ¥150.50 is ¥150.5: ¥151, and a refund of it ¥-151.
    expect(convertAmount(100, 150.5, 'USD', 'JPY')).toBe(151);
    expect(convertAmount(-100, 150.5, 'USD', 'JPY')).toBe(-151);
    // 100 × 1.005 is 100.49999999999999 in floating point, and 100.5 in money.
    expect(convertAmount(100, 1.005, 'USD', 'EUR')).toBe(101);
    expect(convertAmount(0, 3450, 'USD', 'MNT')).toBe(0);
  });

  it('puts an amount in the deal’s currency at the rate the deal holds, or none without one', () => {
    const rates = [{ currency: 'USD', rate: 3450.5 }];

    expect(inBase(500_000, 'MNT', 'MNT', rates)).toBe(500_000);
    expect(inBase(10_000, 'USD', 'MNT', rates)).toBe(34_505_000);
    expect(inBase(10_000, 'EUR', 'MNT', rates)).toBeNull();
  });
});
