import mongoose from 'mongoose';

import { AGRI_CATEGORY_KEYS } from '../data/agriOptions.js';

/*
 * One pack size of a product ("50 kg bag"). Price and stock live here.
 * Variants are never removed, only switched off, so carts, orders and
 * the stock history can keep pointing at them.
 */
const variantSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 40 },
  sku: { type: String, default: '', trim: true, maxlength: 40 },
  price: { type: Number, required: true, min: 1 },
  mrp: { type: Number, required: true, min: 1 },
  stock: { type: Number, required: true, min: 0, default: 0 },
  lowStockAt: { type: Number, min: 0, default: 5 },
  isActive: { type: Boolean, default: true },
});

const agriProductSchema = new mongoose.Schema(
  {
    // the admin panel account that sells this product
    partner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    name: { type: String, required: true, trim: true, maxlength: 120 },
    brand: { type: String, default: '', trim: true, maxlength: 80 },
    category: { type: String, enum: AGRI_CATEGORY_KEYS, required: true },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    composition: { type: String, default: '', trim: true, maxlength: 200 },
    images: { type: [String], default: [] },

    highlights: { type: [String], default: [] },
    suitableCrops: { type: [String], default: [] },
    usage: {
      dosage: { type: String, default: '', maxlength: 300 },
      method: { type: String, default: '', maxlength: 300 },
      cropStage: { type: String, default: '', maxlength: 300 },
      safety: { type: String, default: '', maxlength: 300 },
    },

    variants: { type: [variantSchema], default: [] },

    isActive: { type: Boolean, default: true },
    isFeatured: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },

    // kept in sync from delivered order reviews
    rating: { type: Number, default: 0, min: 0, max: 5 },
    totalReviews: { type: Number, default: 0, min: 0 },
    totalSold: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

agriProductSchema.index({ isDeleted: 1, isActive: 1, category: 1, createdAt: -1 });
agriProductSchema.index({ partner: 1, createdAt: -1 });

export default mongoose.model('AgriProduct', agriProductSchema);
