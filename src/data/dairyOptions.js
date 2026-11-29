/*
|--------------------------------------------------------------------------
| DAIRY OPTIONS
|--------------------------------------------------------------------------
|
| Keep in sync with the app's src/utils/dairyData.js.
|
*/

// category -> the units it can be sold in (the first is the default)
export const DAIRY_CATEGORIES = {
  milk: ['litre', 'packet'],
  curd: ['kg', 'packet'],
  buttermilk: ['litre', 'packet'],
  ghee: ['kg', 'litre', 'packet'],
  butter: ['kg', 'packet'],
  paneer: ['kg', 'packet'],
  cheese: ['kg', 'packet'],
  khoa: ['kg', 'packet'],
  other: ['kg', 'litre', 'packet'],
};

/*
 * Quantities move in these steps. All are exact in binary floating point,
 * so stock arithmetic never leaves leftovers like 0.30000000000000004.
 */
export const UNIT_STEPS = { litre: 0.5, kg: 0.25, packet: 1 };

export const MILK_TYPES = ['cow', 'buffalo', 'goat', 'mixed'];

export const SELLER_TYPES = ['farmer', 'dairy_farm', 'cooperative', 'shop'];

export const FULFILMENTS = ['DELIVERY', 'PICKUP'];

export const ORDER_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'OUT_FOR_DELIVERY',
  'READY_FOR_PICKUP',
  'COMPLETED',
  'CANCELLED',
];

/*
 * What a seller may move an order to. Orders only move forward; the
 * middle step depends on how the buyer gets the goods and may be skipped.
 */
export const nextSellerStatuses = (status, fulfilment) => {
  const ready = fulfilment === 'DELIVERY' ? 'OUT_FOR_DELIVERY' : 'READY_FOR_PICKUP';

  return (
    {
      PENDING: ['CONFIRMED', 'CANCELLED'],
      CONFIRMED: [ready, 'COMPLETED', 'CANCELLED'],
      [ready]: ['COMPLETED'],
    }[status] || []
  );
};

// the buyer may cancel until the goods are on the way or packed for pickup
export const BUYER_CANCELLABLE = ['PENDING', 'CONFIRMED'];

export const MAX_PRODUCT_IMAGES = 4;
export const MAX_STOCK = 100000;
export const MAX_PRICE = 100000;
export const MAX_CART_ITEMS = 30;

export const calculateSellerDeliveryFee = (seller, subtotal, fulfilment) => {
  if (fulfilment !== 'DELIVERY') return 0;
  if (seller.freeDeliveryAbove && subtotal >= seller.freeDeliveryAbove) return 0;
  return seller.deliveryFee || 0;
};
