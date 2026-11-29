import DairyCart from '../models/DairyCart.js';
import DairyProduct from '../models/DairyProduct.js';

import { MAX_CART_ITEMS } from '../data/dairyOptions.js';
import { DairyError, handleDairy } from '../utils/dairyError.js';
import { readQuantity } from '../utils/dairyValidation.js';
import { PUBLIC_SELLER_FIELDS, assertId, notFound, userIdOf } from './dairyShared.js';

/*
 * Why a cart line cannot be ordered right now, or null.
 */
export const lineProblem = (product, quantity) => {
  if (!product || product.status !== 'ACTIVE' || product.seller?.status !== 'ACTIVE') {
    return 'unavailable';
  }
  if (!product.seller.isOpen) return 'shop_closed';
  if (product.stock <= 0) return 'out_of_stock';
  if (quantity > product.stock) return 'not_enough';
  if (quantity < Math.min(product.minOrder, product.stock)) return 'below_minimum';
  return null;
};

/*
 * The cart grouped by seller, priced from the products (never from the
 * app).
 */
export const buildCartView = async (userId) => {
  const cart = await DairyCart.findOne({ user: userId })
    .populate({
      path: 'items.product',
      populate: { path: 'seller', select: PUBLIC_SELLER_FIELDS },
    })
    .lean();

  const groups = new Map();

  for (const item of cart?.items || []) {
    const product = item.product;

    // the product or its shop no longer exists
    if (!product?.seller) continue;

    const key = String(product.seller._id);

    if (!groups.has(key)) groups.set(key, { seller: product.seller, items: [], subtotal: 0 });

    const group = groups.get(key);
    const { seller, ...plain } = product;
    const problem = lineProblem(product, item.quantity);
    const total = Math.round(product.price * item.quantity * 100) / 100;

    group.items.push({ product: plain, quantity: item.quantity, total, problem });

    if (!problem) group.subtotal += total;
  }

  const sellers = [...groups.values()];

  return {
    sellers,
    itemCount: sellers.reduce((sum, group) => sum + group.items.length, 0),
    subtotal: sellers.reduce((sum, group) => sum + group.subtotal, 0),
  };
};

const respond = async (res, userId, status = 200) =>
  res.status(status).json({ success: true, cart: await buildCartView(userId) });

export const getCart = handleDairy('GET DAIRY CART', async (req, res) =>
  respond(res, userIdOf(req))
);

const loadBuyable = async (productId, userId) => {
  assertId(productId);

  const product = await DairyProduct.findById(productId).populate('seller', PUBLIC_SELLER_FIELDS);

  if (!product || product.status !== 'ACTIVE' || product.seller?.status !== 'ACTIVE') {
    notFound('This product is not available');
  }

  if (String(product.user) === String(userId)) {
    throw new DairyError('own_product', 'You cannot buy your own product');
  }

  if (!product.seller.isOpen) {
    throw new DairyError('shop_closed', 'This shop is not taking orders right now');
  }

  return product;
};

const assertInStock = (product, quantity) => {
  const params = { name: product.name, stock: product.stock, unit: product.unit };

  if (product.stock <= 0) {
    throw new DairyError('out_of_stock', `${product.name} is out of stock`, { params });
  }

  if (quantity > product.stock) {
    throw new DairyError('not_enough', `Only ${product.stock} ${product.unit} left`, { params });
  }

  if (quantity < Math.min(product.minOrder, product.stock)) {
    throw new DairyError('below_minimum', `Minimum order is ${product.minOrder} ${product.unit}`, {
      params: { ...params, min: product.minOrder },
    });
  }
};

/* POST /api/dairy/cart  { productId, quantity }  -> adds to what is there */
export const addToCart = handleDairy('ADD DAIRY CART', async (req, res) => {
  const userId = userIdOf(req);
  const product = await loadBuyable(req.body?.productId, userId);
  const added = readQuantity(req.body?.quantity, product.unit);

  await DairyCart.updateOne(
    { user: userId },
    { $setOnInsert: { user: userId, items: [] } },
    { upsert: true }
  );

  const cart = await DairyCart.findOne({ user: userId });
  const line = cart.items.find((item) => String(item.product) === String(product._id));

  if (!line && cart.items.length >= MAX_CART_ITEMS) {
    throw new DairyError('cart_full', 'Your cart is full');
  }

  const quantity = (line?.quantity || 0) + added;
  assertInStock(product, quantity);

  if (line) line.quantity = quantity;
  else cart.items.push({ product: product._id, quantity });

  await cart.save();
  await respond(res, userId, 201);
});

/* PUT /api/dairy/cart/:productId  { quantity } */
export const updateCartItem = handleDairy('UPDATE DAIRY CART', async (req, res) => {
  const userId = userIdOf(req);
  const product = await loadBuyable(req.params.productId, userId);
  const quantity = readQuantity(req.body?.quantity, product.unit);

  assertInStock(product, quantity);

  const result = await DairyCart.updateOne(
    { user: userId, 'items.product': product._id },
    { $set: { 'items.$.quantity': quantity } }
  );

  if (!result.matchedCount) notFound('This product is not in your cart');

  await respond(res, userId);
});

export const removeCartItem = handleDairy('REMOVE DAIRY CART', async (req, res) => {
  const userId = userIdOf(req);
  assertId(req.params.productId);

  await DairyCart.updateOne(
    { user: userId },
    { $pull: { items: { product: req.params.productId } } }
  );

  await respond(res, userId);
});

export const clearCart = handleDairy('CLEAR DAIRY CART', async (req, res) => {
  const userId = userIdOf(req);

  await DairyCart.updateOne({ user: userId }, { $set: { items: [] } });
  await respond(res, userId);
});
