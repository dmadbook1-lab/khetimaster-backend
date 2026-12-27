import mongoose from 'mongoose';

/*
 * One day of Knowledge Center content in one language.
 * The English document of a day is the master the other languages are
 * translated from; news is collected per language.
 */
const knowledgeDaySchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD, Indian time
    lang: { type: String, required: true },
    articles: [{ _id: false, category: String, title: String, summary: String, body: [String] }],
    tips: [{ _id: false, category: String, text: String }],
    facts: [{ _id: false, text: String }],
    news: [{ _id: false, title: String, source: String, url: String, publishedAt: Date }],
    newsFetchedAt: Date,
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

knowledgeDaySchema.index({ date: 1, lang: 1 }, { unique: true });
knowledgeDaySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('KnowledgeDay', knowledgeDaySchema);
