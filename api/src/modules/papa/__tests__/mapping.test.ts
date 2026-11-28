import { describe, expect, it } from 'vite-plus/test';
import { PapaOrder } from '../answers.ts';
import {
  autoSendPlan,
  carTypesOf,
  dealStepOf,
  driverNote,
  fromPapaOrder,
  fromTugrik,
  mnPhone,
  movesDeal,
} from '../mapping.ts';

// What Papa's answers mean for erxes, without Papa.

const NOW = new Date('2026-11-27T05:00:00Z');

/** Papa's order as it answers it, `fields` over a delivered one with a driver. */
const papaOrder = (fields: Record<string, unknown> = {}) =>
  PapaOrder.parse({
    id: 'po-1',
    code: 'PO1',
    pincode: '1234',
    amount: 5_000,
    unpaid_amount: 5_000,
    parcel_order_status: 'END',
    parcel_order_status_date: '2026-11-27T10:00:00+08:00',
    driver_info: {
      firstname: 'Bat',
      lastname: 'D',
      phone: '99112233',
      latitude: 47.9,
      longitude: 106.9,
      heading: 90,
    },
    car_info: { type: 'MOPED', plate: '1234УБА' },
    cargo: { id: 'cargo-1', shipping_id: 'ship-1', user_price: 4_000 },
    ...fields,
  });

describe('papa mapping', () => {
  it('moves the deal for what Papa did, forward only within one Papa order', () => {
    expect(dealStepOf('NEW')).toBeUndefined();
    expect(dealStepOf('QUOTED')).toBeUndefined();
    expect(dealStepOf('CONFIRM')).toBe('sent');
    expect(dealStepOf('CREATING_SHIPPING')).toBe('inTransit');
    expect(dealStepOf('START')).toBe('inTransit');
    expect(dealStepOf('END')).toBe('delivered');
    expect(dealStepOf('COMPLETED')).toBe('delivered');
    expect(dealStepOf('USER_CANCELLED')).toBe('cancelled');
    expect(dealStepOf('CANCELLED')).toBe('failed');
    expect(dealStepOf('EXPIRED')).toBe('failed');

    const inTransit: Parameters<typeof movesDeal>[0] = {
      dealStep: 'inTransit',
      dealPapaOrderId: 'po-1',
    };

    expect(movesDeal({ dealStep: null, dealPapaOrderId: null }, 'sent', 'po-1')).toBe(true);
    expect(movesDeal(inTransit, 'sent', 'po-1')).toBe(false);
    expect(movesDeal(inTransit, 'inTransit', 'po-1')).toBe(false);
    expect(movesDeal(inTransit, 'delivered', 'po-1')).toBe(true);
    expect(movesDeal(inTransit, 'failed', 'po-1')).toBe(true);
    // A resend starts over.
    expect(movesDeal(inTransit, 'sent', 'po-2')).toBe(true);
  });

  it("asks for the POS's vehicle groups, every group when none is picked", () => {
    const every = ['PASSANGER_CAR', 'ON_FOOT', 'MOPED', 'BICYCLE'];

    expect(carTypesOf(undefined)).toEqual(every);
    expect(carTypesOf([])).toEqual(every);
    expect(carTypesOf(['car'])).toEqual(['PASSANGER_CAR']);
    expect(carTypesOf(['light'])).toEqual(['ON_FOOT', 'MOPED', 'BICYCLE']);
    expect(carTypesOf(['car', 'car'])).toEqual(['PASSANGER_CAR']);
  });

  it('keeps tögrög in the smallest unit, and nothing as nothing', () => {
    expect(fromTugrik(5_000)).toBe(500_000);
    expect(fromTugrik(0)).toBe(0);
    expect(fromTugrik(12.345)).toBe(1_235);
    expect(fromTugrik(null)).toBeNull();
    expect(fromTugrik(undefined)).toBeNull();
  });

  it('sends Papa an 8-digit Mongolian number', () => {
    expect(mnPhone('99112233')).toBe('99112233');
    expect(mnPhone('+976 9911-2233')).toBe('99112233');
    expect(mnPhone('97699112233')).toBe('99112233');
    expect(mnPhone('12399112233')).toBeNull();
    expect(mnPhone('976991122')).toBeNull();
    expect(mnPhone('991122334')).toBeNull();
    expect(mnPhone('9911223')).toBeNull();
    expect(mnPhone('')).toBeNull();
    expect(mnPhone(null)).toBeNull();
    expect(mnPhone(undefined)).toBeNull();
  });

  it('writes the driver the receiver, the note and the goods, cutting the goods first', () => {
    const tea = { name: 'Tea', quantity: 2 };

    expect(
      driverNote({
        receiverName: '  Saraa ',
        note: ' Call first ',
        items: [
          tea,
          { name: '', quantity: 1 },
          { name: 'Cake', quantity: 0 },
          { name: 'Milk', quantity: 1 },
        ],
      }),
    ).toBe('Хүлээн авагч: Saraa\nCall first\nБараа: Tea ×2, Milk ×1');
    expect(driverNote({ receiverName: '   ', note: null, items: [] })).toBe('');
    expect(driverNote({ note: 'Call first', items: [] })).toBe('Call first');
    expect(driverNote({ items: [tea] })).toBe('Бараа: Tea ×2');

    // `abcdefghij`, a line break, then the 13 characters of `Бараа: Tea ×2` when they fit.
    expect(driverNote({ note: 'abcdefghij', items: [tea] }, 24)).toBe('abcdefghij\nБараа: Tea ×2');
    expect(driverNote({ note: 'abcdefghij', items: [tea] }, 23)).toBe('abcdefghij\nБараа: Tea …');
    expect(driverNote({ note: 'abcdefghij', items: [tea] }, 22)).toBe('abcdefghij');
    expect(driverNote({ items: [tea] }, 12)).toBe('Бараа: Tea …');
    expect(driverNote({ note: 'x'.repeat(600), items: [tea] })).toBe('x'.repeat(500));
  });

  it("reads Papa's order into the delivery's columns", () => {
    expect(fromPapaOrder(undefined, papaOrder(), NOW)).toEqual({
      status: 'END',
      papaOrderId: 'po-1',
      code: 'PO1',
      pincode: '1234',
      price: 500_000,
      isPaid: false,
      unpaidAmount: 500_000,
      cargoId: 'cargo-1',
      shippingId: 'ship-1',
      driverName: 'D Bat',
      driverPhone: '99112233',
      driverLatitude: 47.9,
      driverLongitude: 106.9,
      driverHeading: 90,
      carType: 'MOPED',
      carPlate: '1234УБА',
      deliveredAt: new Date('2026-11-27T02:00:00Z'),
      closedAt: null,
      checkedAt: NOW,
    });
  });

  it("takes Papa's time only when it states its zone, and paid only when nothing is left to pay", () => {
    const at = (date: string | null) =>
      fromPapaOrder(undefined, papaOrder({ parcel_order_status_date: date }), NOW);

    expect(at('2026-11-27T10:00:00Z').deliveredAt).toEqual(new Date('2026-11-27T10:00:00Z'));
    expect(at('2026-11-27T10:00').deliveredAt).toEqual(NOW);
    expect(at('2026-11-27 10:00:00').deliveredAt).toEqual(NOW);
    expect(at('2026-13-45T99:99Z').deliveredAt).toEqual(NOW);
    expect(at(null).deliveredAt).toEqual(NOW);

    const read = (fields: Record<string, unknown>) =>
      fromPapaOrder(undefined, papaOrder(fields), NOW);

    expect(read({ parcel_order_status: 'COMPLETED' }).isPaid).toBe(true);
    expect(read({ parcel_order_status: 'START', unpaid_amount: 0 })).toMatchObject({
      isPaid: true,
      deliveredAt: null,
    });
    expect(read({ unpaid_amount: null })).toMatchObject({ isPaid: false, unpaidAmount: null });
    expect(read({ parcel_order_status: 'EXPIRED' })).toMatchObject({
      deliveredAt: null,
      closedAt: new Date('2026-11-27T02:00:00Z'),
    });
    expect(read({ amount: null }).price).toBe(400_000);
    expect(read({ amount: null, cargo: null })).toMatchObject({
      price: null,
      cargoId: null,
      shippingId: null,
    });
    expect(read({ driver_info: { firstname: 'Bat' } })).toMatchObject({
      driverName: 'Bat',
      driverPhone: null,
      driverLatitude: null,
      driverLongitude: null,
      driverHeading: null,
    });
    expect(read({ driver_info: null, car_info: null, code: null, pincode: null })).toMatchObject({
      driverName: null,
      carType: null,
      carPlate: null,
      code: null,
      pincode: null,
    });
  });

  it("takes an automatic send from the till's delivery, and says what it lacks", () => {
    expect(autoSendPlan(null)).toEqual({
      address: '',
      pin: null,
      phone: null,
      note: null,
      missing: ['address', 'pin', 'phone'],
    });
    expect(
      autoSendPlan({
        address: '  Zaisan  ',
        location: { lat: 47.9, lng: 106.9 },
        phone: '+976 9911-2233',
        description: 'Call first',
      }),
    ).toEqual({
      address: 'Zaisan',
      pin: { lat: 47.9, lng: 106.9 },
      phone: '99112233',
      note: 'Call first',
      missing: [],
    });
    expect(autoSendPlan({ address: ' ', phone: '123' }).missing).toEqual([
      'address',
      'pin',
      'phone',
    ]);
  });
});
