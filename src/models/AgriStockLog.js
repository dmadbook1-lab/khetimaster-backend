import mongoose from 'mongoose';

import { STOCK_REASONS } from '../data/agriOptions.js';

// every stock movement, for the seller's history
const agriStockLogSchema = new mongoose.Schema(
  {
    partner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'AgriProduct', required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    variantLabel: { type: String, default: '' },
    change: { type: Number, required: true },
    balance: { type: Number, required: true },
    reason: { type: String, enum: STOCK_REASONS, required: true },
    note: { type: String, default: '', maxlength: 200 },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'AgriOrder', default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

agriStockLogSchema.index({ product: 1, createdAt: -1 });

export default mongoose.model('AgriStockLog', agriStockLogSchema);
