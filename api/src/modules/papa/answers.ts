import { z } from 'zod';

// What Papa answers, parsed at the edge. Papa sends numbers as numbers or strings, so they
// are read either way.

const Num = z.union([z.number(), z.string()]).transform(Number).pipe(z.number());

const Text = z.union([z.string(), z.number()]).transform(String);

export const ClientInfo = z.looseObject({
  staff_id: z.string().nullish(),
  owner_id: z.string().nullish(),
});

export const Staff = z.looseObject({
  id: Text,
  role: z.string().nullish(),
  is_active: z.boolean().nullish(),
});

export const StaffList = z.looseObject({ staffs: z.array(Staff).nullish() });

export const PapaAddress = z.looseObject({
  id: Text,
  address: z.string().nullish(),
  location_id: Text.nullish(),
  latitude: Num.nullish(),
  longitude: Num.nullish(),
});

export type PapaAddress = z.infer<typeof PapaAddress>;

export const AddressPage = z.looseObject({
  count: Num.nullish(),
  rows: z.array(PapaAddress).nullish(),
});

export const Points = z.array(z.looseObject({ id: Text })).nullable();

export const Quote = z.looseObject({
  id: Text,
  distance: Text.nullish(),
  duration: Num.nullish(),
  user_price: Num,
  expire_timestamp: Num.nullish(),
});

const Person = z.looseObject({
  firstname: z.string().nullish(),
  lastname: z.string().nullish(),
  phone: Text.nullish(),
  latitude: Num.nullish(),
  longitude: Num.nullish(),
  heading: Num.nullish(),
});

const Car = z.looseObject({ type: z.string().nullish(), plate: z.string().nullish() });

const Cargo = z.looseObject({
  id: Text,
  shipping_id: Text.nullish(),
  user_price: Num.nullish(),
});

export const PapaOrder = z.looseObject({
  id: Text,
  code: Text.nullish(),
  reference_id: z.string().nullish(),
  pincode: Text.nullish(),
  amount: Num.nullish(),
  unpaid_amount: Num.nullish(),
  parcel_order_status: z.string(),
  parcel_order_status_date: z.string().nullish(),
  driver_info: Person.nullish(),
  car_info: Car.nullish(),
  cargo: Cargo.nullish(),
});

export type PapaOrder = z.infer<typeof PapaOrder>;

export const OrderList = z.looseObject({
  rows: z
    .array(
      z.looseObject({
        id: Text,
        name: z.string().nullish(),
        parcel_order_status: z.string().nullish(),
        created_at: z.string().nullish(),
      }),
    )
    .nullish(),
});

export const ParcelOrder = z.looseObject({ cargos: z.array(Cargo).nullish() });

export const Shipping = z.looseObject({
  end_pincode: Text.nullish(),
  is_approve_image: z.boolean().nullish(),
});

export const PapaPhoto = z.looseObject({
  id: Text,
  image: z.string().nullish(),
  other_receive_name: z.string().nullish(),
  other_receive_phone: Text.nullish(),
  description: z.string().nullish(),
});

export const Wallet = z.looseObject({
  code: z.string().nullish(),
  balance: Num.nullish(),
  hold: Num.nullish(),
  allow_negative: z.boolean().nullish(),
});

/** Papa's lists: districts, cargo categories, conditions. */
export const References = z.looseObject({
  locations: z.array(z.unknown()).nullish(),
  categories: z.array(z.unknown()).nullish(),
  conditions: z.array(z.unknown()).nullish(),
});

export type References = z.infer<typeof References>;
