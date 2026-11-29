import mongoose from 'mongoose';

import DairySeller from '../models/DairySeller.js';
import { DairyError } from '../utils/dairyError.js';

/*
 * Small helpers shared by the dairy controllers.
 */

export const userIdOf = (req) => req.user?.userId || null;

export const assertId = (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new DairyError('not_found', 'Not found', { status: 404 });
  }
};

export const notFound = (message = 'Not found') => {
  throw new DairyError('not_found', message, { status: 404 });
};

export const paginate = (query) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 50);
  return { page, limit, skip: (page - 1) * limit };
};

export const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/*
 * Seller details anyone may see. The phone number and licence number are
 * shared only with buyers who have a confirmed order (phone) or on the
 * shop page (licence).
 */
export const PUBLIC_SELLER_FIELDS =
  'user businessName ownerName sellerType description milkSources fssaiNumber photo location.village location.taluka location.district location.state pickupAvailable deliveryAvailable deliveryAreas deliveryFee freeDeliveryAbove minOrderAmount isOpen status rating totalReviews completedOrders createdAt';

// the signed in user's seller profile, or an error
export const requireSeller = async (userId) => {
  const seller = await DairySeller.findOne({ user: userId });

  if (!seller) {
    throw new DairyError('not_seller', 'Register as a dairy seller first', { status: 403 });
  }

  if (seller.status === 'SUSPENDED') {
    throw new DairyError('suspended', 'Your dairy shop has been suspended', { status: 403 });
  }

  return seller;
};
