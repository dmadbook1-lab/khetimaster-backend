import mongoose from 'mongoose';

import { MILK_TYPES, SELLER_TYPES } from '../data/dairyOptions.js';

/*
 * A user registered to sell dairy products. One per user.
 *
 * isOpen  -> the seller's own switch for "taking orders"
 * status  -> SUSPENDED is set by an admin and hides the shop
 */
const dairySellerSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },

    businessName: { type: String, required: true, trim: true, maxlength: 100 },
    ownerName: { type: String, required: true, trim: true, maxlength: 100 },
    phoneNumber: { type: String, required: true, trim: true },
    sellerType: { type: String, enum: SELLER_TYPES, required: true },
    description: { type: String, default: '', maxlength: 1000 },
    milkSources: { type: [{ type: String, enum: MILK_TYPES }], default: [] },

    // food licence number as typed by the seller; not verified
    fssaiNumber: { type: String, default: '' },

    photo: { type: String, default: '' },

    location: {
      address: { type: String, default: '' },
      village: { type: String, default: '' },
      taluka: { type: String, default: '' },
      district: { type: String, required: true },
      state: { type: String, default: '' },
      pincode: { type: String, default: '' },
    },

    pickupAvailable: { type: Boolean, default: true },
    deliveryAvailable: { type: Boolean, default: false },
    deliveryAreas: { type: String, default: '', maxlength: 300 },
    deliveryFee: { type: Number, default: 0, min: 0 },
    freeDeliveryAbove: { type: Number, default: null, min: 0 },
    minOrderAmount: { type: Number, default: 0, min: 0 },

    isOpen: { type: Boolean, default: true },
    status: { type: String, enum: ['ACTIVE', 'SUSPENDED'], default: 'ACTIVE' },

    rating: { type: Number, default: 0, min: 0, max: 5 },
    totalReviews: { type: Number, default: 0, min: 0 },
    completedOrders: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

dairySellerSchema.index({ status: 1, isOpen: 1, 'location.district': 1 });

export default mongoose.model('DairySeller', dairySellerSchema);
