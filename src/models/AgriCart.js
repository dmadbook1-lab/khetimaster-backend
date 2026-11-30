import mongoose from 'mongoose';

const cartLineSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'AgriProduct', required: true },
  variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
  quantity: { type: Number, required: true, min: 1 },
});

const agriCartSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: { type: [cartLineSchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('AgriCart', agriCartSchema);
