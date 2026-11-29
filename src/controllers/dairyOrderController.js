import DairyCart from '../models/DairyCart.js';
import DairyOrder from '../models/DairyOrder.js';
import DairyProduct from '../models/DairyProduct.js';
import DairySeller from '../models/DairySeller.js';

import {
  BUYER_CANCELLABLE,
  FULFILMENTS,
  calculateSellerDeliveryFee,
  nextSellerStatuses,
} from '../data/dairyOptions.js';
import { DairyError, handleDairy } from '../utils/dairyError.js';
import { readDeliveryAddress } from '../utils/dairyValidation.js';
import { lineProblem } from './dairyCartController.js';
import { assertId, notFound, paginate, userIdOf } from './dairyShared.js';

const SELLER_SUMMARY =
  'businessName phoneNumber photo location rating totalReviews deliveryAreas';

const roundMoney = (value) => Math.round(value * 100) / 100;

const restoreStock = (items) =>
  Promise.all(
    items.map((item) =>
      DairyProduct.updateOne(
        { _id: item.product, status: { $ne: 'DELETED' } },
        { $inc: { stock: item.quantity } }
      )
    )
  );

/*
 * What one side of an order sees. Phone numbers (and the seller's street
 * address) are shared once the seller has confirmed the order.
 */
const toView = (order, userId) => {
  const plain = typeof order.toObject === 'function' ? order.toObject() : order;
  const role = String(plain.sellerUser) === String(userId) ? 'SELLER' : 'BUYER';
  const confirmed = !['PENDING', 'CANCELLED'].includes(plain.status);

  let seller = plain.seller;

  if (seller?.businessName && role === 'BUYER' && !confirmed) {
    const { phoneNumber, location, ...rest } = seller;
    const { address, ...area } = location || {};
    seller = { ...rest, location: area };
  }

  let deliveryAddress = plain.deliveryAddress;

  if (role === 'SELLER' && !confirmed) {
    deliveryAddress = { ...deliveryAddress, phoneNumber: '' };
  }

  return {
    ...plain,
    seller,
    deliveryAddress,
    myRole: role,
    nextStatuses: role === 'SELLER' ? nextSellerStatuses(plain.status, plain.fulfilment) : [],
    canCancel: role === 'BUYER' && BUYER_CANCELLABLE.includes(plain.status),
    canReview: role === 'BUYER' && plain.status === 'COMPLETED' && !plain.review?.rating,
  };
};

const respondWithOrder = async (res, id, userId, message) => {
  const order = await DairyOrder.findById(id).populate('seller', SELLER_SUMMARY).lean();

  res.json({ success: true, message, order: toView(order, userId) });
};

/*
 * POST /api/dairy/orders
 *   { deliveryAddress, fulfilments: { sellerId: DELIVERY | PICKUP },
 *     notes: { sellerId: text } }
 *
 * Orders the whole cart, one order per seller. If any line cannot be
 * ordered, nothing is: reserved stock goes back and the cart is kept.
 */
export const createOrders = handleDairy('CREATE DAIRY ORDER', async (req, res) => {
  const userId = userIdOf(req);
  const fulfilments = req.body?.fulfilments || {};
  const notes = req.body?.notes || {};

  const needsDelivery = Object.values(fulfilments).includes('DELIVERY');
  const deliveryAddress = readDeliveryAddress(req.body?.deliveryAddress, { needsDelivery });

  // claim the cart so a double tap cannot order it twice
  const claimed = await DairyCart.findOneAndUpdate(
    { user: userId, 'items.0': { $exists: true } },
    { $set: { items: [] } },
    { returnDocument: 'before' }
  ).lean();

  if (!claimed) throw new DairyError('cart_empty', 'Your cart is empty');

  const reserved = [];

  try {
    const groups = new Map();

    for (const line of claimed.items) {
      const product = await DairyProduct.findById(line.product).populate('seller');
      const name = product?.name || '';

      if (product && String(product.user) === String(userId)) {
        throw new DairyError('own_product', 'You cannot buy your own product');
      }

      const problem = lineProblem(product, line.quantity);

      if (problem) {
        throw new DairyError(`line_${problem}`, `${name || 'A product'} cannot be ordered now`, {
          params: { name, stock: product?.stock, unit: product?.unit, min: product?.minOrder },
        });
      }

      // atomic: two buyers can never both get the last litre
      const updated = await DairyProduct.findOneAndUpdate(
        { _id: product._id, status: 'ACTIVE', stock: { $gte: line.quantity } },
        { $inc: { stock: -line.quantity } },
        { returnDocument: 'after' }
      );

      if (!updated) {
        throw new DairyError('line_not_enough', `Not enough ${name} left`, {
          params: { name, stock: product.stock, unit: product.unit },
        });
      }

      reserved.push({ product: product._id, quantity: line.quantity });

      const key = String(product.seller._id);

      if (!groups.has(key)) groups.set(key, { seller: product.seller, items: [] });

      groups.get(key).items.push({
        product: product._id,
        name: updated.name,
        category: updated.category,
        unit: updated.unit,
        packSize: updated.packSize,
        image: updated.images[0] || '',
        price: updated.price,
        quantity: line.quantity,
        total: roundMoney(updated.price * line.quantity),
      });
    }

    const documents = [...groups.entries()].map(([sellerId, { seller, items }]) => {
      const fulfilment = fulfilments[sellerId];
      const params = { shop: seller.businessName };

      if (!FULFILMENTS.includes(fulfilment)) {
        throw new DairyError('choose_fulfilment', 'Choose delivery or pickup', { params });
      }

      const offered =
        fulfilment === 'DELIVERY' ? seller.deliveryAvailable : seller.pickupAvailable;

      if (!offered) {
        throw new DairyError(
          fulfilment === 'DELIVERY' ? 'no_delivery' : 'no_pickup',
          `${seller.businessName} does not offer this`,
          { params }
        );
      }

      const subtotal = roundMoney(items.reduce((sum, item) => sum + item.total, 0));

      if (subtotal < seller.minOrderAmount) {
        throw new DairyError(
          'min_amount',
          `${seller.businessName} takes orders from ₹${seller.minOrderAmount}`,
          { params: { ...params, amount: seller.minOrderAmount } }
        );
      }

      const deliveryFee = calculateSellerDeliveryFee(seller, subtotal, fulfilment);

      return {
        buyer: userId,
        seller: seller._id,
        sellerUser: seller.user,
        items,
        fulfilment,
        deliveryAddress,
        note: String(notes[sellerId] || '').trim().slice(0, 300),
        subtotal,
        deliveryFee,
        total: roundMoney(subtotal + deliveryFee),
        history: [{ status: 'PENDING', by: 'BUYER' }],
      };
    });

    const orders = await DairyOrder.insertMany(documents);

    res.status(201).json({
      success: true,
      message: 'Order placed',
      orders: orders.map((order) => toView(order, userId)),
    });
  } catch (error) {
    await restoreStock(reserved);

    // put the claimed lines back without losing anything added meanwhile
    await DairyCart.updateOne({ user: userId }, { $push: { items: { $each: claimed.items } } });

    throw error;
  }
});

/*
 * GET /api/dairy/orders?role=buying|selling&status=active|past|all
 */
export const listOrders = handleDairy('LIST DAIRY ORDERS', async (req, res) => {
  const userId = userIdOf(req);
  const filter = req.query.role === 'selling' ? { sellerUser: userId } : { buyer: userId };

  if (req.query.status === 'active') filter.status = { $nin: ['COMPLETED', 'CANCELLED'] };
  else if (req.query.status === 'past') filter.status = { $in: ['COMPLETED', 'CANCELLED'] };

  const { page, limit, skip } = paginate(req.query);

  const [orders, total] = await Promise.all([
    DairyOrder.find(filter)
      .populate('seller', SELLER_SUMMARY)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    DairyOrder.countDocuments(filter),
  ]);

  res.json({
    success: true,
    orders: orders.map((order) => toView(order, userId)),
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

// an order the signed in user is the buyer or seller of
const loadOrder = async (req) => {
  assertId(req.params.id);

  const userId = userIdOf(req);

  const order = await DairyOrder.findOne({
    _id: req.params.id,
    $or: [{ buyer: userId }, { sellerUser: userId }],
  });

  if (!order) notFound('Order not found');

  return { order, userId };
};

export const getOrder = handleDairy('GET DAIRY ORDER', async (req, res) => {
  const { order, userId } = await loadOrder(req);
  await respondWithOrder(res, order._id, userId);
});

const cancel = (order, by, reason) => {
  order.status = 'CANCELLED';
  order.cancelledBy = by;
  order.cancellationReason = String(reason || '').trim().slice(0, 500);
};

/* PATCH /api/dairy/orders/:id/status  { status, reason }  (seller) */
export const updateOrderStatus = handleDairy('DAIRY ORDER STATUS', async (req, res) => {
  const { order, userId } = await loadOrder(req);

  if (String(order.sellerUser) !== String(userId)) {
    throw new DairyError('not_allowed', 'Only the seller can do this', { status: 403 });
  }

  const status = String(req.body?.status || '').toUpperCase();

  if (!nextSellerStatuses(order.status, order.fulfilment).includes(status)) {
    throw new DairyError('order_changed', 'This order can no longer be changed that way', {
      status: 409,
    });
  }

  if (status === 'CANCELLED') cancel(order, 'SELLER', req.body?.reason);
  else order.status = status;

  if (status === 'COMPLETED') order.paymentStatus = 'PAID';

  order.history.push({ status, by: 'SELLER' });

  // throws VersionError if the buyer changed the order meanwhile
  await order.save();

  if (status === 'CANCELLED') await restoreStock(order.items);

  if (status === 'COMPLETED') {
    await DairySeller.updateOne({ _id: order.seller }, { $inc: { completedOrders: 1 } });
  }

  await respondWithOrder(res, order._id, userId, 'Order updated');
});

/* PUT /api/dairy/orders/:id/cancel  { reason }  (buyer) */
export const cancelOrder = handleDairy('CANCEL DAIRY ORDER', async (req, res) => {
  const { order, userId } = await loadOrder(req);

  if (String(order.buyer) !== String(userId)) {
    throw new DairyError('not_allowed', 'Only the buyer can do this', { status: 403 });
  }

  if (!BUYER_CANCELLABLE.includes(order.status)) {
    throw new DairyError('cannot_cancel', 'This order can no longer be cancelled', {
      status: 409,
    });
  }

  cancel(order, 'BUYER', req.body?.reason);
  order.history.push({ status: 'CANCELLED', by: 'BUYER' });

  await order.save();
  await restoreStock(order.items);
  await respondWithOrder(res, order._id, userId, 'Order cancelled');
});

/* POST /api/dairy/orders/:id/review  { rating, comment }  (buyer, once) */
export const reviewOrder = handleDairy('REVIEW DAIRY ORDER', async (req, res) => {
  const { order, userId } = await loadOrder(req);
  const rating = Number(req.body?.rating);

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new DairyError('rating', 'Rating must be a whole number from 1 to 5');
  }

  const updated = await DairyOrder.findOneAndUpdate(
    { _id: order._id, buyer: userId, status: 'COMPLETED', 'review.rating': null },
    {
      $set: {
        'review.rating': rating,
        'review.comment': String(req.body?.comment || '').trim().slice(0, 500),
        'review.createdAt': new Date(),
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new DairyError('cannot_review', 'You can rate a completed order once');
  }

  const [stats] = await DairyOrder.aggregate([
    { $match: { seller: order.seller, 'review.rating': { $ne: null } } },
    { $group: { _id: null, average: { $avg: '$review.rating' }, count: { $sum: 1 } } },
  ]);

  await DairySeller.updateOne(
    { _id: order.seller },
    { $set: { rating: Math.round(stats.average * 10) / 10, totalReviews: stats.count } }
  );

  await respondWithOrder(res, order._id, userId, 'Thank you for your rating');
});
