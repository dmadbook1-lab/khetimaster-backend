import mongoose from 'mongoose';

// The day's scheme headlines in one language.
const schemeNewsSchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD, Indian time
    lang: { type: String, required: true },
    items: [{ _id: false, title: String, source: String, url: String, publishedAt: Date }],
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

schemeNewsSchema.index({ date: 1, lang: 1 }, { unique: true });
schemeNewsSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('SchemeNews', schemeNewsSchema);
