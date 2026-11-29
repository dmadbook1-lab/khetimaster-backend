import mongoose from 'mongoose';

import { FULFILMENTS, ORDER_STATUSES } from '../data/dairyOptions.js';

/*
 * One order is bought from one seller. A cart with products from several
 * sellers becomes several orders. Payment is cash on delivery / pickup.
 */
const itemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'DairyProduct', required: true },
    // copied so the order still reads correctly after the product changes
    name: { type: String, required: true },
    category: { type: String, required: true },
    unit: { type: String, required: true },
    packSize: { type: String, default: '' },
    image: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const dairyOrderSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'DairySeller', required: true },
    sellerUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    items: { type: [itemSchema], required: true },

    fulfilment: { type: String, enum: FULFILMENTS, required: true },
    deliveryAddress: {
      fullName: { type: String, required: true },
      phoneNumber: { type: String, required: true },
      address: { type: String, default: '' },
      village: { type: String, default: '' },
      district: { type: String, default: '' },
      state: { type: String, default: '' },
      pincode: { type: String, default: '' },
    },
    note: { type: String, default: '', maxlength: 300 },

    subtotal: { type: Number, required: true, min: 0 },
    deliveryFee: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ['COD'], default: 'COD' },
    paymentStatus: { type: String, enum: ['PENDING', 'PAID'], default: 'PENDING' },

    status: { type: String, enum: ORDER_STATUSES, default: 'PENDING' },
    history: {
      type: [
        {
          _id: false,
          status: { type: String, enum: ORDER_STATUSES },
          by: { type: String, enum: ['BUYER', 'SELLER'] },
          at: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    cancelledBy: { type: String, enum: ['BUYER', 'SELLER', null], default: null },
    cancellationReason: { type: String, default: '', maxlength: 500 },

    review: {
      rating: { type: Number, min: 1, max: 5, default: null },
      comment: { type: String, default: '', maxlength: 500 },
      createdAt: { type: Date, default: null },
    },
  },
  // concurrent buyer / seller updates fail instead of overwriting
  { timestamps: true, optimisticConcurrency: true }
);

dairyOrderSchema.index({ buyer: 1, createdAt: -1 });
dairyOrderSchema.index({ sellerUser: 1, status: 1, createdAt: -1 });
dairyOrderSchema.index({ seller: 1, 'review.rating': 1 });

export default mongoose.model('DairyOrder', dairyOrderSchema);
