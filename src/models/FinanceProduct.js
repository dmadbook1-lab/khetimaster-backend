import mongoose from 'mongoose';
import {
  FINANCE_KINDS,
  PROVIDER_TYPES,
  AVAILABILITY_OPTIONS,
} from '../data/financeOptions.js';

/*
|--------------------------------------------------------------------------
| FINANCE PRODUCT
|--------------------------------------------------------------------------
| A loan or insurance offering listed by a provider (bank, NBFC,
| cooperative, insurer, agent or an individual lender). Farmers apply to
| it; the provider reviews and approves.
*/

const loanSchema = new mongoose.Schema(
  {
    interestMin: { type: Number, min: 0, max: 100, default: 0 },
    interestMax: { type: Number, min: 0, max: 100, default: 0 },
    minAmount: { type: Number, min: 0, default: 0 },
    maxAmount: { type: Number, min: 0, default: 0 },
    tenureMinMonths: { type: Number, min: 1, default: 6 },
    tenureMaxMonths: { type: Number, min: 1, default: 60 },
    processingFeePercent: { type: Number, min: 0, max: 100, default: 0 },
    collateralRequired: { type: Boolean, default: false },
    collateralNote: { type: String, default: '', trim: true, maxlength: 300 },
  },
  { _id: false }
);

const insuranceSchema = new mongoose.Schema(
  {
    /* Premium as % of the sum insured, per year */
    premiumRatePercent: { type: Number, min: 0, max: 100, default: 0 },
    minPremium: { type: Number, min: 0, default: 0 },
    minCover: { type: Number, min: 0, default: 0 },
    maxCover: { type: Number, min: 0, default: 0 },
    termMinMonths: { type: Number, min: 1, default: 12 },
    termMaxMonths: { type: Number, min: 1, default: 12 },
    claimSettlementDays: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const financeProductSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },

    providerName: { type: String, required: true, trim: true, maxlength: 100 },
    providerType: { type: String, enum: PROVIDER_TYPES, required: true },

    kind: { type: String, enum: FINANCE_KINDS, required: true, index: true },
    category: { type: String, required: true, trim: true, index: true },

    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', trim: true, maxlength: 800 },

    eligibility: { type: [String], default: [] },
    documents: { type: [String], default: [] },
    highlights: { type: [String], default: [] },
    subsidyNote: { type: String, default: '', trim: true, maxlength: 300 },

    loan: { type: loanSchema, default: undefined },
    insurance: { type: insuranceSchema, default: undefined },

    /* Empty = serves all India */
    serviceStates: { type: [String], default: [] },
    state: { type: String, default: '', trim: true },
    district: { type: String, default: '', trim: true },
    village: { type: String, default: '', trim: true },

    availability: { type: String, enum: AVAILABILITY_OPTIONS, default: 'open', index: true },
    ownerNotes: { type: String, default: '', trim: true },
    isActive: { type: Boolean, default: true, index: true },

    totalApplications: { type: Number, min: 0, default: 0 },
    totalApproved: { type: Number, min: 0, default: 0 },
    totalCompleted: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);

financeProductSchema.index({ name: 'text', providerName: 'text', description: 'text' });
financeProductSchema.index({ isActive: 1, kind: 1, category: 1, availability: 1 });

export default mongoose.model('FinanceProduct', financeProductSchema);
