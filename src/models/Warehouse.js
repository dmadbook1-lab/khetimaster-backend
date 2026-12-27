import mongoose from 'mongoose';

/*
 * A private warehouse listed by a user. The government and published
 * directory ships with the app; only these are stored here.
 */
const warehouseSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    operator: { type: String, required: true, trim: true, maxlength: 120 },
    // shown to every user, so the warehouse can be called
    phone: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true, maxlength: 60 },
    district: { type: String, required: true, trim: true, maxlength: 60 },
    village: { type: String, default: '', trim: true, maxlength: 80 },
    address: { type: String, default: '', trim: true, maxlength: 300 },
    commodity: { type: String, required: true, trim: true, maxlength: 200 },
    // metric tonnes
    capacity: { type: Number, default: null, min: 1, max: 10000000 },
    lat: { type: Number, default: null, min: -90, max: 90 },
    lng: { type: Number, default: null, min: -180, max: 180 },
    images: { type: [String], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('Warehouse', warehouseSchema);
