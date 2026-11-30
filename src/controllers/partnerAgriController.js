/*
|--------------------------------------------------------------------------
| AGRI PRODUCTS (admin panel)
|--------------------------------------------------------------------------
|
| A partner manages only their own products, stock and orders. The super
| admin sees and manages everyone's (see ownedBy).
|
*/

import mongoose from 'mongoose';

import AgriProduct from '../models/AgriProduct.js';
import AgriOrder from '../models/AgriOrder.js';
import AgriCart from '../models/AgriCart.js';
import AgriStockLog from '../models/AgriStockLog.js';
import {
  AGRI_CATEGORIES,
  AGRI_CATEGORY_KEYS,
  AGRI_ORDER_STATUSES,
  MANUAL_STOCK_REASONS,
  MAX_IMAGES,
  MAX_VARIANTS,
} from '../data/agriOptions.js';
import { logStock, moveStock } from '../services/agriStockService.js';
import { changeOrderStatus } from '../services/agriOrderService.js';
import { ownedBy } from '../utils/partnerScope.js';
import { ApiError, handleApi } from '../utils/apiError.js';

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

const assertId = (id, what = 'record') => {
  if (!mongoose.isObjectIdOrHexString(id)) throw new ApiError(`Invalid ${what} id.`, 404);
};

const paginate = (query) => {
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 1000);
  return { page, limit, skip: (page - 1) * limit };
};

const pageInfo = (page, limit, total) => ({
  page,
  limit,
  total,
  pages: Math.max(Math.ceil(total / limit), 1),
});

const PARTNER_FIELDS = 'fullName email phoneNumber';

/*
|--------------------------------------------------------------------------
| VALIDATION
|--------------------------------------------------------------------------
*/

const number = (value, label, { min = 0, max = 1000000, integer = false } = {}) => {
  const parsed = Number(value);

  if (value === '' || value === null || value === undefined || !Number.isFinite(parsed)) {
    throw new ApiError(`${label} is required`);
  }
  if (parsed < min || parsed > max) throw new ApiError(`${label} must be from ${min} to ${max}`);
  if (integer && !Number.isInteger(parsed)) throw new ApiError(`${label} must be a whole number`);

  return parsed;
};

const list = (value, label, max = 12) => {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new ApiError(`${label} must be a list`);
  }
  return [...new Set(value.map((v) => v.trim().slice(0, 120)).filter(Boolean))].slice(0, max);
};

function readDetails(body, { isCreate }) {
  const fields = {};
  const has = (key) => body[key] !== undefined;

  if (isCreate || has('name')) {
    fields.name = text(body.name, 120);
    if (fields.name.length < 2) throw new ApiError('Product name is required');
  }

  if (isCreate || has('category')) {
    if (!AGRI_CATEGORY_KEYS.includes(body.category)) throw new ApiError('Choose a category');
    fields.category = body.category;
  }

  for (const [key, max] of [['brand', 80], ['description', 2000], ['composition', 200]]) {
    if (has(key)) fields[key] = text(body[key], max);
  }

  if (has('images')) {
    const images = list(body.images, 'Images', MAX_IMAGES);
    if (images.some((url) => !/^https:\/\//.test(url))) {
      throw new ApiError('Image links must start with https://');
    }
    fields.images = images;
  }

  if (has('highlights')) fields.highlights = list(body.highlights, 'Highlights', 8);
  if (has('suitableCrops')) fields.suitableCrops = list(body.suitableCrops, 'Suitable crops', 20);

  if (has('usage')) {
    fields.usage = Object.fromEntries(
      ['dosage', 'method', 'cropStage', 'safety'].map((k) => [k, text(body.usage?.[k], 300)])
    );
  }

  for (const key of ['isActive', 'isFeatured']) {
    if (has(key)) fields[key] = Boolean(body[key]);
  }

  return fields;
}

// pack size fields other than stock
function readVariant(input) {
  const label = text(input?.label, 40);
  if (!label) throw new ApiError('Every pack size needs a name, e.g. "50 kg bag"');

  const price = number(input.price, `Price of ${label}`, { min: 1 });
  const mrp = input.mrp === '' || input.mrp == null ? price : number(input.mrp, `MRP of ${label}`, { min: 1 });

  if (price > mrp) throw new ApiError(`Selling price of ${label} cannot be more than its MRP`);

  return {
    label,
    sku: text(input.sku, 40),
    price,
    mrp,
    lowStockAt: number(input.lowStockAt ?? 5, `Low stock alert of ${label}`, { integer: true }),
    isActive: input.isActive === undefined ? true : Boolean(input.isActive),
  };
}

const readStock = (value, label) =>
  number(value ?? 0, `Stock of ${label}`, { integer: true, max: 1000000 });

function assertVariantList(variants) {
  if (!Array.isArray(variants) || !variants.length) {
    throw new ApiError('Add at least one pack size');
  }
  if (variants.length > MAX_VARIANTS) {
    throw new ApiError(`A product can have at most ${MAX_VARIANTS} pack sizes`);
  }

  const labels = variants.map((v) => text(v?.label, 40).toLowerCase());
  if (new Set(labels).size !== labels.length) throw new ApiError('Pack size names must be different');
}

/*
|--------------------------------------------------------------------------
| PRODUCTS
|--------------------------------------------------------------------------
*/

export const getAgriMeta = (req, res) =>
  res.json({
    success: true,
    categories: AGRI_CATEGORIES,
    orderStatuses: AGRI_ORDER_STATUSES,
    stockReasons: MANUAL_STOCK_REASONS,
    maxImages: MAX_IMAGES,
  });

const LOW_STOCK = {
  $expr: {
    $anyElementTrue: {
      $map: {
        input: '$variants',
        as: 'v',
        in: { $and: ['$$v.isActive', { $lte: ['$$v.stock', '$$v.lowStockAt'] }] },
      },
    },
  },
};

export const listAgriProducts = handleApi('Failed to load products', async (req, res) => {
  const { search, category, status, stock } = req.query;
  const filter = { ...ownedBy(req, 'partner'), isDeleted: false };

  if (AGRI_CATEGORY_KEYS.includes(category)) filter.category = category;
  if (status === 'active') filter.isActive = true;
  if (status === 'hidden') filter.isActive = false;
  if (stock === 'low') Object.assign(filter, LOW_STOCK);

  if (text(search, 80)) {
    const pattern = new RegExp(escapeRegex(text(search, 80)), 'i');
    filter.$or = ['name', 'brand', 'composition', 'variants.sku'].map((f) => ({ [f]: pattern }));
  }

  const { page, limit, skip } = paginate(req.query);
  const sortable = ['createdAt', 'name', 'totalSold', 'rating'];
  const requested = String(req.query.sort || '-createdAt');
  const field = requested.replace(/^-/, '');
  const sort = sortable.includes(field)
    ? { [field]: requested.startsWith('-') ? -1 : 1, _id: -1 }
    : { createdAt: -1 };

  const [items, total] = await Promise.all([
    AgriProduct.find(filter).sort(sort).skip(skip).limit(limit).populate('partner', PARTNER_FIELDS).lean(),
    AgriProduct.countDocuments(filter),
  ]);

  res.json({ success: true, items, pagination: pageInfo(page, limit, total) });
});

async function ownProduct(req) {
  assertId(req.params.id, 'product');
  const product = await AgriProduct.findOne({
    _id: req.params.id,
    ...ownedBy(req, 'partner'),
    isDeleted: false,
  });
  if (!product) throw new ApiError('Product not found', 404);
  return product;
}

const sendProduct = async (res, id, status = 200) => {
  const item = await AgriProduct.findById(id).populate('partner', PARTNER_FIELDS).lean();
  res.status(status).json({ success: true, item });
};

export const getAgriProduct = handleApi('Failed to load the product', async (req, res) => {
  await sendProduct(res, (await ownProduct(req))._id);
});

export const createAgriProduct = handleApi('Failed to add the product', async (req, res) => {
  const fields = readDetails(req.body, { isCreate: true });
  assertVariantList(req.body.variants);

  const variants = req.body.variants.map((input) => {
    const variant = readVariant(input);
    return { ...variant, stock: readStock(input.stock, variant.label) };
  });

  const product = await AgriProduct.create({ ...fields, variants, partner: req.user.userId });

  for (const variant of product.variants) {
    if (variant.stock > 0) {
      await logStock({ product, variant, change: variant.stock, reason: 'INITIAL', by: req.user.userId });
    }
  }

  await sendProduct(res, product._id, 201);
});

/*
 * Edits details and pack sizes. Stock of an existing pack size is never
 * written here (orders may be changing it); use the stock endpoint.
 */
export const updateAgriProduct = handleApi('Failed to save the product', async (req, res) => {
  const product = await ownProduct(req);
  const fields = readDetails(req.body, { isCreate: false });
  const added = [];
  const edits = [];

  if (req.body.variants !== undefined) {
    assertVariantList(req.body.variants);

    const sent = new Set(req.body.variants.map((v) => String(v._id || '')));
    if (product.variants.some((v) => !sent.has(String(v._id)))) {
      throw new ApiError('Pack sizes cannot be removed. Switch one off instead.');
    }

    for (const input of req.body.variants) {
      const variant = readVariant(input);

      if (input._id) {
        if (!product.variants.id(input._id)) throw new ApiError('Unknown pack size');
        edits.push({ id: input._id, variant });
      } else {
        added.push({
          _id: new mongoose.Types.ObjectId(),
          ...variant,
          stock: readStock(input.stock, variant.label),
        });
      }
    }
  }

  if (Object.keys(fields).length) {
    await AgriProduct.updateOne({ _id: product._id }, { $set: fields }, { runValidators: true });
  }

  for (const { id, variant } of edits) {
    await AgriProduct.updateOne(
      { _id: product._id, 'variants._id': id },
      { $set: Object.fromEntries(Object.entries(variant).map(([k, v]) => [`variants.$.${k}`, v])) }
    );
  }

  if (added.length) {
    const updated = await AgriProduct.findByIdAndUpdate(
      product._id,
      { $push: { variants: { $each: added } } },
      { returnDocument: 'after' }
    );

    for (const { _id, stock } of added) {
      if (stock > 0) {
        await logStock({
          product: updated,
          variant: updated.variants.id(_id),
          change: stock,
          reason: 'INITIAL',
          by: req.user.userId,
        });
      }
    }
  }

  await sendProduct(res, product._id);
});

/* soft delete: past orders keep their own copy of the item */
export const deleteAgriProduct = handleApi('Failed to delete the product', async (req, res) => {
  const product = await ownProduct(req);

  await AgriProduct.updateOne({ _id: product._id }, { $set: { isDeleted: true, isActive: false } });
  await AgriCart.updateMany({}, { $pull: { items: { product: product._id } } });

  res.json({ success: true, deletedId: product._id });
});

/*
 * POST /agri/products/:id/stock
 *   { variantId, change: +/-n, reason: RESTOCK|CORRECTION|DAMAGED, note }
 */
export const adjustStock = handleApi('Failed to update stock', async (req, res) => {
  const product = await ownProduct(req);
  const { variantId, reason, note } = req.body || {};
  assertId(variantId, 'pack size');

  if (!product.variants.id(variantId)) throw new ApiError('Unknown pack size', 404);

  const change = number(req.body.change, 'Quantity', { min: -1000000, integer: true });
  if (change === 0) throw new ApiError('Enter how many units to add or remove');

  if (!MANUAL_STOCK_REASONS.includes(reason)) throw new ApiError('Choose a reason');
  if (reason === 'RESTOCK' && change < 0) throw new ApiError('A restock adds units');
  if (reason === 'DAMAGED' && change > 0) throw new ApiError('Damaged stock removes units');

  const updated = await moveStock({
    productId: product._id,
    variantId,
    change,
    reason,
    note: text(note, 200),
    by: req.user.userId,
  });

  if (!updated) throw new ApiError('You cannot remove more units than are in stock', 409);

  await sendProduct(res, product._id);
});

export const getStockHistory = handleApi('Failed to load stock history', async (req, res) => {
  const product = await ownProduct(req);

  const items = await AgriStockLog.find({ product: product._id })
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .populate('order', 'orderNumber')
    .lean();

  res.json({ success: true, items });
});

/*
|--------------------------------------------------------------------------
| ORDERS
|--------------------------------------------------------------------------
|
| The seller needs the delivery address and phone to fulfil an order.
| The buyer's account (email, profile) is never sent.
|
*/

export const listAgriOrders = handleApi('Failed to load orders', async (req, res) => {
  const { status, search, from, to } = req.query;
  const filter = { ...ownedBy(req, 'partner') };

  if (AGRI_ORDER_STATUSES.includes(status)) filter.status = status;

  const range = {};
  if (from && !Number.isNaN(Date.parse(from))) range.$gte = new Date(`${from}T00:00:00+05:30`);
  if (to && !Number.isNaN(Date.parse(to))) range.$lte = new Date(`${to}T23:59:59.999+05:30`);
  if (Object.keys(range).length) filter.createdAt = range;

  if (text(search, 80)) {
    const pattern = new RegExp(escapeRegex(text(search, 80)), 'i');
    filter.$or = [
      'orderNumber',
      'deliveryAddress.fullName',
      'deliveryAddress.phoneNumber',
      'items.name',
    ].map((f) => ({ [f]: pattern }));
  }

  const { page, limit, skip } = paginate(req.query);
  const oldestFirst = req.query.sort === 'createdAt';

  const [items, total] = await Promise.all([
    AgriOrder.find(filter)
      .select('-user')
      .sort({ createdAt: oldestFirst ? 1 : -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AgriOrder.countDocuments(filter),
  ]);

  res.json({ success: true, items, pagination: pageInfo(page, limit, total) });
});

export const updateAgriOrderStatus = handleApi('Failed to update the order', async (req, res) => {
  assertId(req.params.id, 'order');

  const order = await AgriOrder.findOne({ _id: req.params.id, ...ownedBy(req, 'partner') });
  if (!order) throw new ApiError('Order not found', 404);

  const status = String(req.body?.status || '').toUpperCase();
  if (!AGRI_ORDER_STATUSES.includes(status)) throw new ApiError('Invalid order status');

  const reason = text(req.body?.reason, 500);
  if (status === 'CANCELLED' && !reason) {
    throw new ApiError('Tell the customer why the order is cancelled');
  }

  const updated = await changeOrderStatus(order, status, {
    by: 'SELLER',
    userId: req.user.userId,
    reason,
  });

  const { user, ...item } = updated.toObject();

  res.json({ success: true, item });
});
