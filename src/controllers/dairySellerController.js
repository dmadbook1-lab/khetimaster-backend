import DairySeller from '../models/DairySeller.js';
import DairyProduct from '../models/DairyProduct.js';
import DairyOrder from '../models/DairyOrder.js';

import {
  DAIRY_CATEGORIES,
  MILK_TYPES,
  SELLER_TYPES,
  UNIT_STEPS,
} from '../data/dairyOptions.js';
import { DairyError, handleDairy } from '../utils/dairyError.js';
import { readSellerProfile } from '../utils/dairyValidation.js';
import {
  PUBLIC_SELLER_FIELDS,
  assertId,
  notFound,
  requireSeller,
  userIdOf,
} from './dairyShared.js';

export const getDairyMeta = (req, res) =>
  res.json({
    success: true,
    categories: DAIRY_CATEGORIES,
    unitSteps: UNIT_STEPS,
    milkTypes: MILK_TYPES,
    sellerTypes: SELLER_TYPES,
  });

const sellerStats = async (seller) => {
  const [activeProducts, orderCounts, earnings] = await Promise.all([
    DairyProduct.countDocuments({ seller: seller._id, status: 'ACTIVE' }),
    DairyOrder.aggregate([
      { $match: { seller: seller._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    DairyOrder.aggregate([
      { $match: { seller: seller._id, status: 'COMPLETED' } },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]),
  ]);

  const counts = Object.fromEntries(orderCounts.map((row) => [row._id, row.count]));

  return {
    activeProducts,
    newOrders: counts.PENDING || 0,
    openOrders:
      (counts.CONFIRMED || 0) + (counts.OUT_FOR_DELIVERY || 0) + (counts.READY_FOR_PICKUP || 0),
    completedOrders: counts.COMPLETED || 0,
    earnings: earnings[0]?.total || 0,
  };
};

/* GET /api/dairy/seller/me  -> seller is null when not registered */
export const getMySellerProfile = handleDairy('GET DAIRY SELLER', async (req, res) => {
  const seller = await DairySeller.findOne({ user: userIdOf(req) });

  res.json({
    success: true,
    seller,
    stats: seller ? await sellerStats(seller) : null,
  });
});

/* POST /api/dairy/seller */
export const registerSeller = handleDairy('REGISTER DAIRY SELLER', async (req, res) => {
  const profile = readSellerProfile(req.body);

  try {
    const seller = await DairySeller.create({ ...profile, user: userIdOf(req) });

    res.status(201).json({
      success: true,
      message: 'You are now a dairy seller',
      seller,
      stats: await sellerStats(seller),
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new DairyError('already_seller', 'You are already registered as a dairy seller', {
        status: 409,
      });
    }
    throw error;
  }
});

/* PUT /api/dairy/seller/me */
export const updateMySellerProfile = handleDairy('UPDATE DAIRY SELLER', async (req, res) => {
  const seller = await requireSeller(userIdOf(req));

  seller.set(readSellerProfile(req.body));
  await seller.save();

  res.json({ success: true, message: 'Profile updated', seller });
});

/* PATCH /api/dairy/seller/me/availability  { isOpen } */
export const setAvailability = handleDairy('DAIRY SELLER AVAILABILITY', async (req, res) => {
  if (typeof req.body?.isOpen !== 'boolean') {
    throw new DairyError('server', 'isOpen must be true or false');
  }

  const seller = await requireSeller(userIdOf(req));

  seller.isOpen = req.body.isOpen;
  await seller.save();

  res.json({ success: true, seller });
});

/* GET /api/dairy/sellers/:id  -> public shop page */
export const getShop = handleDairy('GET DAIRY SHOP', async (req, res) => {
  const { id } = req.params;
  assertId(id);

  const seller = await DairySeller.findOne({ _id: id, status: 'ACTIVE' })
    .select(PUBLIC_SELLER_FIELDS)
    .lean();

  if (!seller) notFound('This shop is not available');

  const [products, reviews] = await Promise.all([
    DairyProduct.find({ seller: id, status: 'ACTIVE' }).sort({ createdAt: -1 }).limit(100).lean(),
    DairyOrder.find({ seller: id, 'review.rating': { $ne: null } })
      .select('review buyer')
      .populate('buyer', 'fullName village district')
      .sort({ 'review.createdAt': -1 })
      .limit(20)
      .lean(),
  ]);

  res.json({
    success: true,
    seller,
    isMine: String(seller.user) === String(userIdOf(req)),
    products,
    reviews: reviews.map((order) => ({ ...order.review, buyer: order.buyer })),
  });
});
