import {
  DAIRY_CATEGORIES,
  MAX_PRICE,
  MAX_PRODUCT_IMAGES,
  MAX_STOCK,
  MILK_TYPES,
  SELLER_TYPES,
  UNIT_STEPS,
} from '../data/dairyOptions.js';
import { DairyError } from './dairyError.js';

/*
|--------------------------------------------------------------------------
| DAIRY INPUT VALIDATION (pure: no database)
|--------------------------------------------------------------------------
*/

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

const bad = (code, message, params) => {
  throw new DairyError(code, message, { params });
};

const number = (value, { code, message, min, max, optional = false }) => {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    bad(code, message);
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < min || parsed > max) bad(code, message);

  return parsed;
};

export const isStep = (quantity, unit) => {
  const steps = quantity / UNIT_STEPS[unit];
  return Number.isInteger(steps);
};

/*
 * A quantity someone wants to buy.
 */
export const readQuantity = (value, unit) => {
  const quantity = Number(value);

  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_STOCK) {
    bad('quantity', 'Enter a valid quantity');
  }

  if (!isStep(quantity, unit)) {
    bad('quantity_step', `Quantity must be in steps of ${UNIT_STEPS[unit]} ${unit}`, {
      step: UNIT_STEPS[unit],
      unit,
    });
  }

  return quantity;
};

export const PHONE_PATTERN = /^(\+91)?[6-9]\d{9}$/;

export const normalizePhone = (value) => String(value || '').replace(/[\s-]/g, '');

/*
 * Seller registration / profile. body is the whole profile: the app sends
 * every field on edit too.
 */
export const readSellerProfile = (body = {}) => {
  const profile = {
    businessName: text(body.businessName, 100),
    ownerName: text(body.ownerName, 100),
    phoneNumber: normalizePhone(body.phoneNumber),
    sellerType: body.sellerType,
    description: text(body.description, 1000),
    milkSources: Array.isArray(body.milkSources)
      ? [...new Set(body.milkSources.filter((s) => MILK_TYPES.includes(s)))]
      : [],
    fssaiNumber: String(body.fssaiNumber || '').replace(/\s/g, ''),
    location: {
      address: text(body.location?.address, 300),
      village: text(body.location?.village, 100),
      taluka: text(body.location?.taluka, 100),
      district: text(body.location?.district, 100),
      state: text(body.location?.state, 100),
      pincode: text(body.location?.pincode, 6),
    },
    pickupAvailable: Boolean(body.pickupAvailable),
    deliveryAvailable: Boolean(body.deliveryAvailable),
    deliveryAreas: text(body.deliveryAreas, 300),
    photo: text(body.photo, 1000),
  };

  if (profile.businessName.length < 3) bad('business_name', 'Enter your dairy or shop name');
  if (!profile.ownerName) bad('owner_name', 'Enter your name');

  if (!PHONE_PATTERN.test(profile.phoneNumber)) {
    bad('phone', 'Enter a valid 10 digit mobile number');
  }

  if (!SELLER_TYPES.includes(profile.sellerType)) bad('seller_type', 'Choose the seller type');

  if (profile.fssaiNumber && !/^\d{14}$/.test(profile.fssaiNumber)) {
    bad('fssai', 'FSSAI number must be 14 digits');
  }

  if (!profile.location.district) bad('district', 'Enter your district');

  if (profile.location.pincode && !/^\d{6}$/.test(profile.location.pincode)) {
    bad('pincode', 'Pincode must be 6 digits');
  }

  if (!profile.pickupAvailable && !profile.deliveryAvailable) {
    bad('fulfilment_required', 'Offer pickup, delivery or both');
  }

  const money = (value, code) =>
    profile.deliveryAvailable
      ? number(value, { code, message: 'Enter a valid amount', min: 0, max: MAX_PRICE, optional: true })
      : null;

  profile.deliveryFee = money(body.deliveryFee, 'delivery_fee') ?? 0;
  profile.freeDeliveryAbove = money(body.freeDeliveryAbove, 'delivery_fee');

  profile.minOrderAmount =
    number(body.minOrderAmount, {
      code: 'min_order_amount',
      message: 'Enter a valid minimum order amount',
      min: 0,
      max: MAX_PRICE,
      optional: true,
    }) ?? 0;

  return profile;
};

/*
 * Create or update a product. On update, fields that were not sent keep
 * their current value, and the result is validated as a whole.
 */
export const readProduct = (body = {}, existing = null) => {
  const pick = (key) => (body[key] !== undefined ? body[key] : existing?.[key]);

  const category = pick('category');
  const units = Object.hasOwn(DAIRY_CATEGORIES, category) ? DAIRY_CATEGORIES[category] : null;

  if (!units) bad('category', 'Choose a product category');

  const unit = pick('unit') || units[0];

  if (!units.includes(unit)) bad('unit', 'This product cannot be sold in that unit');

  const milkType = pick('milkType') || null;

  if (milkType && !MILK_TYPES.includes(milkType)) bad('milk_type', 'Choose the milk type');
  if (!milkType && category !== 'other') bad('milk_type', 'Choose the milk type');

  const name = text(pick('name'), 100);

  if (name.length < 2) bad('product_name', 'Enter a product name');

  const packSize = unit === 'packet' ? text(pick('packSize'), 40) : '';

  if (unit === 'packet' && !packSize) bad('pack_size', 'Enter the packet size, e.g. 500 ml');

  const price = number(pick('price'), {
    code: 'price',
    message: 'Enter a valid price',
    min: 1,
    max: MAX_PRICE,
  });

  const stock = number(pick('stock'), {
    code: 'stock',
    message: 'Enter the quantity you have',
    min: 0,
    max: MAX_STOCK,
  });

  if (!isStep(stock, unit)) {
    bad('quantity_step', `Quantity must be in steps of ${UNIT_STEPS[unit]} ${unit}`, {
      step: UNIT_STEPS[unit],
      unit,
    });
  }

  if (!existing && stock === 0) bad('stock', 'Enter the quantity you have');

  const minOrder =
    number(pick('minOrder'), {
      code: 'min_order',
      message: 'Enter a valid minimum order',
      min: UNIT_STEPS[unit],
      max: MAX_STOCK,
      optional: true,
    }) ?? UNIT_STEPS[unit];

  if (!isStep(minOrder, unit)) {
    bad('quantity_step', `Quantity must be in steps of ${UNIT_STEPS[unit]} ${unit}`, {
      step: UNIT_STEPS[unit],
      unit,
    });
  }

  const shelfLifeDays = number(pick('shelfLifeDays'), {
    code: 'shelf_life',
    message: 'Shelf life must be 1 to 730 days',
    min: 1,
    max: 730,
    optional: true,
  });

  if (shelfLifeDays !== null && !Number.isInteger(shelfLifeDays)) {
    bad('shelf_life', 'Shelf life must be 1 to 730 days');
  }

  const images = pick('images') || [];

  if (
    !Array.isArray(images) ||
    images.length > MAX_PRODUCT_IMAGES ||
    images.some((image) => typeof image !== 'string' || !/^https:\/\//.test(image))
  ) {
    bad('images', `Add up to ${MAX_PRODUCT_IMAGES} photos`);
  }

  return {
    category,
    unit,
    milkType,
    name,
    packSize,
    price: Math.round(price * 100) / 100,
    stock,
    minOrder,
    shelfLifeDays,
    description: text(pick('description'), 1000),
    images: [...images],
  };
};

export const readDeliveryAddress = (body = {}, { needsDelivery }) => {
  const address = {
    fullName: text(body.fullName, 100),
    phoneNumber: normalizePhone(body.phoneNumber),
    address: text(body.address, 300),
    village: text(body.village, 100),
    district: text(body.district, 100),
    state: text(body.state, 100),
    pincode: text(body.pincode, 6),
  };

  if (!address.fullName) bad('owner_name', 'Enter your name');

  if (!PHONE_PATTERN.test(address.phoneNumber)) {
    bad('phone', 'Enter a valid 10 digit mobile number');
  }

  // pickup only needs to say who is coming
  if (needsDelivery) {
    if (!address.address) bad('address', 'Enter the delivery address');
    if (!/^\d{6}$/.test(address.pincode)) bad('pincode', 'Pincode must be 6 digits');
  }

  return address;
};
