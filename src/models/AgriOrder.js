import mongoose from 'mongoose';

import { AGRI_ORDER_STATUSES } from '../data/agriOptions.js';

const itemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'AgriProduct', required: true },
  variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
  // copied at order time so later edits never change past orders
  name: { type: String, required: true },
  brand: { type: String, default: '' },
  variantLabel: { type: String, required: true },
  image: { type: String, default: '' },
  price: { type: Number, required: true, min: 0 },
  mrp: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 1 },
  total: { type: Number, required: true, min: 0 },
  review: {
    rating: { type: Number, min: 1, max: 5, default: null },
    comment: { type: String, default: '', maxlength: 500 },
    createdAt: { type: Date, default: null },
  },
});

const agriOrderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    // orders placed together (one per seller) share this
    checkoutId: { type: String, required: true },

    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    partner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    partnerName: { type: String, default: '' },

    items: { type: [itemSchema], required: true },

    deliveryAddress: {
      fullName: { type: String, required: true },
      phoneNumber: { type: String, required: true },
      address: { type: String, required: true },
      village: { type: String, default: '' },
      taluka: { type: String, default: '' },
      district: { type: String, default: '' },
      state: { type: String, default: '' },
      pincode: { type: String, required: true },
    },

    subtotal: { type: Number, required: true, min: 0 },
    deliveryFee: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },

    paymentMethod: { type: String, enum: ['COD'], default: 'COD' },
    paymentStatus: { type: String, enum: ['PENDING', 'PAID'], default: 'PENDING' },

    status: { type: String, enum: AGRI_ORDER_STATUSES, default: 'PENDING' },
    history: {
      type: [
        {
          _id: false,
          status: String,
          by: { type: String, enum: ['BUYER', 'SELLER'] },
          at: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    cancelledBy: { type: String, enum: ['BUYER', 'SELLER', null], default: null },
    cancellationReason: { type: String, default: '', maxlength: 500 },
    deliveredAt: { type: Date, default: null },
  },
  { timestamps: true, optimisticConcurrency: true }
);

agriOrderSchema.index({ user: 1, createdAt: -1 });
agriOrderSchema.index({ partner: 1, status: 1, createdAt: -1 });

export default mongoose.model('AgriOrder', agriOrderSchema);
