/*
|--------------------------------------------------------------------------
| AGRI SHOP (the app)
|--------------------------------------------------------------------------
|
| Products, cart and cash-on-delivery orders for farmers. Prices and
| stock always come from the database, never from the app.
|
*/

import crypto from 'crypto';
import mongoose from 'mongoose';

import AgriProduct from '../models/AgriProduct.js';
import AgriCart from '../models/AgriCart.js';
import AgriOrder from '../models/AgriOrder.js';
import User from '../models/User.js';
import {
  AGRI_CANCELLABLE,
  AGRI_CATEGORIES,
  AGRI_CATEGORY_KEYS,
  DELIVERY_FEE,
  FREE_DELIVERY_THRESHOLD,
  MAX_CART_LINES,
  MAX_QUANTITY_PER_LINE,
  calculateDeliveryFee,
} from '../data/agriOptions.js';
import { moveStock, restoreOrderStock } from '../services/agriStockService.js';
import { changeOrderStatus } from '../services/agriOrderService.js';
import { ApiError, handleApi } from '../utils/apiError.js';

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const isId = (id) => mongoose.isObjectIdOrHexString(id);

const assertId = (id, what = 'item') => {
  if (!isId(id)) throw new ApiError(`Invalid ${what}`, 404);
};

const paginate = (query, fallback = 20) => {
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || fallback, 1), 50);
  return { page, limit, skip: (page - 1) * limit };
};

const pageInfo = (page, limit, total) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

const LIVE = { isActive: true, isDeleted: false, 'variants.isActive': true };

const discountOf = (variant) =>
  variant.mrp > variant.price ? Math.round(((variant.mrp - variant.price) / variant.mrp) * 100) : 0;

const sellerName = (user) => user?.fullName || 'KhetiMaster Partner';

/*
 * What a buyer sees: switched-off pack sizes are hidden. price / mrp /
 * discount come from the cheapest pack that is in stock.
 */
const toPublicProduct = (product) => {
  const variants = product.variants
    .filter((v) => v.isActive)
    .map((v) => ({
      _id: v._id,
      label: v.label,
      price: v.price,
      mrp: v.mrp,
      stock: v.stock,
      discount: discountOf(v),
    }));

  const inStock = variants.filter((v) => v.stock > 0);
  const display = [...(inStock.length ? inStock : variants)].sort((a, b) => a.price - b.price)[0];

  const { partner, isDeleted, isActive, ...rest } = product;

  return {
    ...rest,
    seller: { _id: partner?._id || partner, name: sellerName(partner) },
    variants,
    defaultVariantId: display?._id || null,
    price: display?.price ?? 0,
    mrp: display?.mrp ?? 0,
    discount: display?.discount ?? 0,
    inStock: inStock.length > 0,
  };
};

const findProducts = (filter, sort, skip = 0, limit = 20) =>
  AgriProduct.find(filter)
    .sort(sort)
    .skip(skip)
    .limit(limit)
    .populate('partner', 'fullName')
    .lean();

/* GET /api/agri-products/meta */
export const getMeta = handleApi('Failed to load the shop', async (req, res) => {
  const [counts, total] = await Promise.all([
    AgriProduct.aggregate([{ $match: LIVE }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    AgriProduct.countDocuments(LIVE),
  ]);

  const byKey = new Map(counts.map((c) => [c._id, c.count]));

  res.json({
    success: true,
    categories: AGRI_CATEGORIES.map((c) => ({ ...c, count: byKey.get(c.key) || 0 })),
    total,
    freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
    deliveryFee: DELIVERY_FEE,
  });
});

const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  popular: { totalSold: -1, createdAt: -1, _id: -1 },
  rating: { rating: -1, totalReviews: -1, _id: -1 },
  price_asc: { 'variants.price': 1, _id: 1 },
  price_desc: { 'variants.price': -1, _id: -1 },
};

/* GET /api/agri-products/products?search&category&featured&sort&page&limit */
export const listProducts = handleApi('Failed to load products', async (req, res) => {
  const { search, category, featured, sort } = req.query;
  const filter = { ...LIVE };

  if (AGRI_CATEGORY_KEYS.includes(category)) filter.category = category;
  if (featured === 'true') filter.isFeatured = true;

  if (text(search, 80)) {
    const pattern = new RegExp(escapeRegex(text(search, 80)), 'i');
    filter.$or = ['name', 'brand', 'composition', 'suitableCrops'].map((f) => ({ [f]: pattern }));
  }

  const { page, limit, skip } = paginate(req.query);

  const [products, total] = await Promise.all([
    findProducts(filter, SORTS[sort] || SORTS.popular, skip, limit),
    AgriProduct.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: products.map(toPublicProduct),
    pagination: pageInfo(page, limit, total),
  });
});

/* GET /api/agri-products/products/:id  (+ reviews and similar products) */
export const getProduct = handleApi('Failed to load the product', async (req, res) => {
  const { id } = req.params;
  assertId(id, 'product');

  const product = await AgriProduct.findOne({ _id: id, ...LIVE })
    .populate('partner', 'fullName')
    .lean();

  if (!product) throw new ApiError('This product is no longer available', 404);

  const productId = new mongoose.Types.ObjectId(String(id));

  const [similar, reviews] = await Promise.all([
    findProducts({ ...LIVE, category: product.category, _id: { $ne: id } }, SORTS.popular, 0, 6),
    AgriOrder.aggregate([
      { $match: { 'items.product': productId } },
      { $unwind: '$items' },
      { $match: { 'items.product': productId, 'items.review.rating': { $ne: null } } },
      { $sort: { 'items.review.createdAt': -1 } },
      { $limit: 10 },
      {
        $project: {
          _id: '$items._id',
          rating: '$items.review.rating',
          comment: '$items.review.comment',
          createdAt: '$items.review.createdAt',
          name: '$deliveryAddress.fullName',
          district: '$deliveryAddress.district',
        },
      },
    ]),
  ]);

  res.json({
    success: true,
    data: toPublicProduct(product),
    reviews,
    similar: similar.map(toPublicProduct),
  });
});

/*
|--------------------------------------------------------------------------
| CART
|--------------------------------------------------------------------------
|
| Every call returns the whole cart with live prices and stock.
|
*/

async function buildCartView(userId) {
  const cart = await AgriCart.findOne({ user: userId }).lean();
  const lines = cart?.items || [];

  const products = await AgriProduct.find({ _id: { $in: lines.map((l) => l.product) } })
    .populate('partner', 'fullName')
    .lean();

  const byId = new Map(products.map((p) => [String(p._id), p]));
  const items = [];
  const unavailableItems = [];
  const sellerSubtotals = new Map();

  for (const line of lines) {
    const product = byId.get(String(line.product));
    const variant = product?.variants.find((v) => String(v._id) === String(line.variantId));
    const available =
      product && product.isActive && !product.isDeleted && variant?.isActive && variant.stock > 0;

    if (!available) {
      unavailableItems.push({
        _id: line._id,
        name: product?.name || '',
        variantLabel: variant?.label || '',
      });
      continue;
    }

    const quantity = Math.min(line.quantity, variant.stock);
    const sellerId = String(product.partner?._id || product.partner);
    const total = variant.price * quantity;

    sellerSubtotals.set(sellerId, (sellerSubtotals.get(sellerId) || 0) + total);

    items.push({
      _id: line._id,
      productId: product._id,
      variantId: variant._id,
      name: product.name,
      brand: product.brand,
      image: product.images[0] || '',
      variantLabel: variant.label,
      price: variant.price,
      mrp: variant.mrp,
      stock: variant.stock,
      quantity,
      quantityAdjusted: quantity !== line.quantity,
      total,
      seller: { _id: sellerId, name: sellerName(product.partner) },
    });
  }

  const subtotal = items.reduce((sum, i) => sum + i.total, 0);
  const mrpTotal = items.reduce((sum, i) => sum + i.mrp * i.quantity, 0);
  const deliveryFee = [...sellerSubtotals.values()].reduce(
    (sum, value) => sum + calculateDeliveryFee(value),
    0
  );

  return {
    items,
    unavailableItems,
    totalItems: items.reduce((sum, i) => sum + i.quantity, 0),
    mrpTotal,
    savings: Math.max(mrpTotal - subtotal, 0),
    subtotal,
    deliveryFee,
    total: subtotal + deliveryFee,
    shipments: sellerSubtotals.size,
    freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
  };
}

const sendCart = async (res, userId, message) =>
  res.json({ success: true, message, data: await buildCartView(userId) });

export const getCart = handleApi('Failed to load your cart', async (req, res) =>
  sendCart(res, req.user.userId)
);

const readQuantity = (value) => {
  const quantity = Number(value);

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_LINE) {
    throw new ApiError(`Quantity must be from 1 to ${MAX_QUANTITY_PER_LINE}`);
  }

  return quantity;
};

async function buyableVariant(productId, variantId, userId) {
  assertId(productId, 'product');
  assertId(variantId, 'pack size');

  const product = await AgriProduct.findOne({ _id: productId, isActive: true, isDeleted: false });
  const variant = product?.variants.id(variantId);

  if (!variant?.isActive) throw new ApiError('This product is no longer available', 404);

  if (String(product.partner) === String(userId)) {
    throw new ApiError('You cannot buy your own product');
  }

  if (variant.stock < 1) throw new ApiError(`${product.name} is out of stock`);

  return { product, variant };
}

const ensureStock = (variant, quantity) => {
  if (quantity > variant.stock) {
    throw new ApiError(`Only ${variant.stock} left in stock`);
  }
};

/* POST /api/agri-products/cart  { productId, variantId, quantity } (adds to the line) */
export const addToCart = handleApi('Failed to add to cart', async (req, res) => {
  const userId = req.user.userId;
  const quantity = readQuantity(req.body?.quantity ?? 1);
  const { product, variant } = await buyableVariant(
    req.body?.productId,
    req.body?.variantId,
    userId
  );

  const cart =
    (await AgriCart.findOne({ user: userId })) || new AgriCart({ user: userId, items: [] });

  const line = cart.items.find((l) => String(l.variantId) === String(variant._id));

  if (line) {
    const next = Math.min(line.quantity + quantity, MAX_QUANTITY_PER_LINE);
    ensureStock(variant, next);
    line.quantity = next;
  } else {
    if (cart.items.length >= MAX_CART_LINES) {
      throw new ApiError(`Your cart can hold ${MAX_CART_LINES} different items`);
    }
    ensureStock(variant, quantity);
    cart.items.push({ product: product._id, variantId: variant._id, quantity });
  }

  await cart.save();
  await sendCart(res, userId, 'Added to cart');
});

/* PUT /api/agri-products/cart/:itemId  { quantity } */
export const updateCartItem = handleApi('Failed to update your cart', async (req, res) => {
  const userId = req.user.userId;
  const quantity = readQuantity(req.body?.quantity);
  assertId(req.params.itemId);

  const cart = await AgriCart.findOne({ user: userId });
  const line = cart?.items.id(req.params.itemId);
  if (!line) throw new ApiError('Item not found in your cart', 404);

  const { variant } = await buyableVariant(line.product, line.variantId, userId);
  ensureStock(variant, quantity);

  line.quantity = quantity;
  await cart.save();
  await sendCart(res, userId);
});

export const removeCartItem = handleApi('Failed to remove the item', async (req, res) => {
  assertId(req.params.itemId);

  await AgriCart.updateOne(
    { user: req.user.userId },
    { $pull: { items: { _id: req.params.itemId } } }
  );

  await sendCart(res, req.user.userId, 'Removed from cart');
});

export const clearCart = handleApi('Failed to clear your cart', async (req, res) => {
  await AgriCart.updateOne({ user: req.user.userId }, { $set: { items: [] } });
  await sendCart(res, req.user.userId);
});

/*
|--------------------------------------------------------------------------
| ORDERS
|--------------------------------------------------------------------------
*/

function readAddress(input = {}) {
  const address = {
    fullName: text(input.fullName, 100),
    phoneNumber: text(input.phoneNumber, 20),
    address: text(input.address, 300),
    village: text(input.village, 100),
    taluka: text(input.taluka, 100),
    district: text(input.district, 100),
    state: text(input.state, 100),
    pincode: text(input.pincode, 10),
  };

  if (!address.fullName || !address.phoneNumber || !address.address || !address.pincode) {
    throw new ApiError('Full name, phone number, address and pincode are required');
  }
  if (!/^\+?[0-9\s-]{10,15}$/.test(address.phoneNumber)) {
    throw new ApiError('Invalid phone number');
  }
  if (!/^\d{6}$/.test(address.pincode)) throw new ApiError('Pincode must be 6 digits');

  return address;
}

const newOrderNumber = () =>
  `KM${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

/*
 * Sellers' phone numbers are shared once they have confirmed the order.
 */
async function toBuyerOrder(order) {
  const plain = typeof order.toObject === 'function' ? order.toObject() : order;
  let sellerPhone = '';

  if (!['PENDING', 'CANCELLED'].includes(plain.status)) {
    const seller = await User.findById(plain.partner).select('phoneNumber').lean();
    sellerPhone = seller?.phoneNumber || '';
  }

  return {
    ...plain,
    sellerPhone,
    canCancel: AGRI_CANCELLABLE.includes(plain.status),
    items: plain.items.map((item) => ({
      ...item,
      canReview: plain.status === 'DELIVERED' && !item.review?.rating,
    })),
  };
}

/*
 * POST /api/agri-products/orders  { deliveryAddress }
 *
 * Orders the whole cart, cash on delivery, one order per seller. If any
 * item can't be ordered, nothing is: reserved stock goes back and the
 * cart is restored.
 */
export const placeOrder = handleApi('Failed to place your order', async (req, res) => {
  const userId = req.user.userId;
  const address = readAddress(req.body?.deliveryAddress);

  // Empty the cart atomically so a double tap can't order it twice
  const claimed = await AgriCart.findOneAndUpdate(
    { user: userId, 'items.0': { $exists: true } },
    { $set: { items: [] } },
    { returnDocument: 'before' }
  ).lean();

  if (!claimed) throw new ApiError('Your cart is empty');

  const reserved = [];
  const checkoutId = crypto.randomUUID();
  let orders = [];

  try {
    const bySeller = new Map();

    for (const line of claimed.items) {
      const { product, variant } = await buyableVariant(line.product, line.variantId, userId);

      const updated = await moveStock({
        productId: product._id,
        variantId: variant._id,
        change: -line.quantity,
        reason: 'ORDER',
        by: userId,
        mustBeBuyable: true,
      });

      if (!updated) {
        throw new ApiError(
          `Only ${variant.stock} of ${product.name} (${variant.label}) left. Please update your cart.`
        );
      }

      reserved.push({ product: product._id, variantId: variant._id, quantity: line.quantity });

      // price as it was when the stock was taken
      const sold = updated.variants.id(variant._id);
      const sellerId = String(updated.partner);

      if (!bySeller.has(sellerId)) bySeller.set(sellerId, []);

      bySeller.get(sellerId).push({
        product: updated._id,
        variantId: sold._id,
        name: updated.name,
        brand: updated.brand,
        variantLabel: sold.label,
        image: updated.images[0] || '',
        price: sold.price,
        mrp: sold.mrp,
        quantity: line.quantity,
        total: sold.price * line.quantity,
      });
    }

    const sellers = await User.find({ _id: { $in: [...bySeller.keys()] } })
      .select('fullName')
      .lean();
    const names = new Map(sellers.map((s) => [String(s._id), sellerName(s)]));

    orders = await AgriOrder.insertMany(
      [...bySeller.entries()].map(([sellerId, items]) => {
        const subtotal = items.reduce((sum, i) => sum + i.total, 0);
        const deliveryFee = calculateDeliveryFee(subtotal);

        return {
          orderNumber: newOrderNumber(),
          checkoutId,
          user: userId,
          partner: sellerId,
          partnerName: names.get(sellerId) || sellerName(),
          items,
          deliveryAddress: address,
          subtotal,
          deliveryFee,
          total: subtotal + deliveryFee,
          history: [{ status: 'PENDING', by: 'BUYER' }],
        };
      })
    );
  } catch (error) {
    await AgriOrder.deleteMany({ checkoutId });
    await restoreOrderStock(reserved, null, userId);
    await AgriCart.updateOne({ user: userId }, { $push: { items: { $each: claimed.items } } });
    throw error;
  }

  const data = await Promise.all(orders.map(toBuyerOrder));

  res.status(201).json({
    success: true,
    message: 'Order placed successfully',
    data,
    total: data.reduce((sum, o) => sum + o.total, 0),
  });
});

/* GET /api/agri-products/orders?status=active|all|<STATUS> */
export const getMyOrders = handleApi('Failed to load your orders', async (req, res) => {
  const filter = { user: req.user.userId };
  const status = String(req.query.status || 'all');

  if (status === 'active') filter.status = { $nin: ['DELIVERED', 'CANCELLED'] };
  else if (status !== 'all') filter.status = status.toUpperCase();

  const { page, limit, skip } = paginate(req.query);

  const [orders, total] = await Promise.all([
    AgriOrder.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    AgriOrder.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: await Promise.all(orders.map(toBuyerOrder)),
    pagination: pageInfo(page, limit, total),
  });
});

async function ownOrder(req) {
  assertId(req.params.id, 'order');
  const order = await AgriOrder.findOne({ _id: req.params.id, user: req.user.userId });
  if (!order) throw new ApiError('Order not found', 404);
  return order;
}

export const getOrder = handleApi('Failed to load the order', async (req, res) => {
  res.json({ success: true, data: await toBuyerOrder(await ownOrder(req)) });
});

/* PUT /api/agri-products/orders/:id/cancel  { reason } */
export const cancelOrder = handleApi('Failed to cancel the order', async (req, res) => {
  const updated = await changeOrderStatus(await ownOrder(req), 'CANCELLED', {
    by: 'BUYER',
    userId: req.user.userId,
    reason: req.body?.reason,
  });

  res.json({ success: true, message: 'Order cancelled', data: await toBuyerOrder(updated) });
});

/* POST /api/agri-products/orders/:id/items/:itemId/review  { rating, comment } */
export const reviewItem = handleApi('Failed to save your review', async (req, res) => {
  const order = await ownOrder(req);
  const { itemId } = req.params;
  assertId(itemId);

  const rating = Number(req.body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ApiError('Rating must be a whole number from 1 to 5');
  }

  const item = order.items.id(itemId);
  if (!item) throw new ApiError('Order item not found', 404);
  if (order.status !== 'DELIVERED') {
    throw new ApiError('You can review a product only after it is delivered');
  }

  const updated = await AgriOrder.findOneAndUpdate(
    { _id: order._id, items: { $elemMatch: { _id: itemId, 'review.rating': null } } },
    {
      $set: {
        'items.$.review': {
          rating,
          comment: text(req.body?.comment, 500),
          createdAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) throw new ApiError('You have already reviewed this product');

  const [stats] = await AgriOrder.aggregate([
    { $match: { 'items.product': item.product } },
    { $unwind: '$items' },
    { $match: { 'items.product': item.product, 'items.review.rating': { $ne: null } } },
    { $group: { _id: null, average: { $avg: '$items.review.rating' }, count: { $sum: 1 } } },
  ]);

  await AgriProduct.updateOne(
    { _id: item.product },
    {
      $set: {
        rating: stats ? Math.round(stats.average * 10) / 10 : 0,
        totalReviews: stats?.count || 0,
      },
    }
  );

  res.json({ success: true, message: 'Thank you for your review', data: await toBuyerOrder(updated) });
});
