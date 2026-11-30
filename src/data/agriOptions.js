/*
|--------------------------------------------------------------------------
| AGRI PRODUCTS OPTIONS
|--------------------------------------------------------------------------
|
| The admin panel and the app read these from the API (/meta).
|
*/

export const AGRI_CATEGORIES = [
  { key: 'seeds', label: 'Seeds' },
  { key: 'fertilizers', label: 'Fertilizers' },
  { key: 'pesticides', label: 'Pesticides' },
  { key: 'tools', label: 'Tools' },
  { key: 'irrigation', label: 'Irrigation' },
  { key: 'organic', label: 'Organic' },
  { key: 'animal_feed', label: 'Animal feed' },
  { key: 'other', label: 'Other' },
];

export const AGRI_CATEGORY_KEYS = AGRI_CATEGORIES.map((c) => c.key);

/*
 * An order is fulfilled by one seller and only moves forward. It can be
 * cancelled while PENDING / CONFIRMED (stock goes back).
 */
export const AGRI_ORDER_FLOW = [
  'PENDING',
  'CONFIRMED',
  'DISPATCHED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const AGRI_ORDER_STATUSES = [...AGRI_ORDER_FLOW, 'CANCELLED'];

export const AGRI_CANCELLABLE = ['PENDING', 'CONFIRMED'];

export const STOCK_REASONS = ['INITIAL', 'RESTOCK', 'CORRECTION', 'DAMAGED', 'ORDER', 'CANCEL'];

export const MANUAL_STOCK_REASONS = ['RESTOCK', 'CORRECTION', 'DAMAGED'];

// Delivery is charged once per seller order
export const FREE_DELIVERY_THRESHOLD = 500;
export const DELIVERY_FEE = 50;

export const calculateDeliveryFee = (subtotal) =>
  subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;

export const MAX_CART_LINES = 30;
export const MAX_QUANTITY_PER_LINE = 100;
export const MAX_VARIANTS = 12;
export const MAX_IMAGES = 6;
