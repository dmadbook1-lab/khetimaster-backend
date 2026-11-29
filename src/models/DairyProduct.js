import mongoose from 'mongoose';

import { DAIRY_CATEGORIES, MILK_TYPES, UNIT_STEPS } from '../data/dairyOptions.js';

const dairyProductSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'DairySeller', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    category: { type: String, enum: Object.keys(DAIRY_CATEGORIES), required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 1000 },
    milkType: { type: String, enum: [...MILK_TYPES, null], default: null },
    unit: { type: String, enum: Object.keys(UNIT_STEPS), required: true },
    packSize: { type: String, default: '', maxlength: 40 },

    price: { type: Number, required: true, min: 1 },
    // what is left to sell
    stock: { type: Number, required: true, min: 0 },
    minOrder: { type: Number, required: true, min: 0 },

    shelfLifeDays: { type: Number, default: null, min: 1, max: 730 },
    images: { type: [String], default: [] },

    status: { type: String, enum: ['ACTIVE', 'PAUSED', 'DELETED'], default: 'ACTIVE' },
  },
  { timestamps: true }
);

dairyProductSchema.index({ status: 1, category: 1, createdAt: -1 });
dairyProductSchema.index({ seller: 1, status: 1 });
dairyProductSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model('DairyProduct', dairyProductSchema);
