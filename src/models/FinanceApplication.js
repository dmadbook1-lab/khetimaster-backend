import mongoose from 'mongoose';
import { FINANCE_KINDS, APPLICATION_STATUSES } from '../data/financeOptions.js';

/*
|--------------------------------------------------------------------------
| FINANCE APPLICATION
|--------------------------------------------------------------------------
| A farmer's request for a loan or insurance cover from one product.
| pending -> in_review -> approved -> completed
|    (rejected / withdrawn can end it earlier)
*/

const financeApplicationSchema = new mongoose.Schema(
  {
    applicant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'FinanceProduct', required: true, index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },

    kind: { type: String, enum: FINANCE_KINDS, required: true },

    /* Loan amount asked for, or sum insured */
    requestedAmount: { type: Number, required: true, min: 1 },
    /* Loan tenure or insurance term */
    tenureMonths: { type: Number, required: true, min: 1 },

    purpose: { type: String, default: '', trim: true, maxlength: 300 },
    crop: { type: String, default: '', trim: true },
    landAcres: { type: Number, min: 0, default: 0 },
    annualIncome: { type: Number, min: 0, default: 0 },

    state: { type: String, default: '', trim: true },
    district: { type: String, default: '', trim: true },
    village: { type: String, default: '', trim: true },

    documentsAvailable: { type: [String], default: [] },
    notes: { type: String, default: '', trim: true, maxlength: 500 },

    /* Server-computed estimate at the time of applying */
    estimate: {
      rate: { type: Number, default: 0 },
      emi: { type: Number, default: 0 },
      totalInterest: { type: Number, default: 0 },
      totalPayable: { type: Number, default: 0 },
      processingFee: { type: Number, default: 0 },
      premium: { type: Number, default: 0 },
    },

    status: { type: String, enum: APPLICATION_STATUSES, default: 'pending', index: true },

    /* Provider's offer on approval */
    approvedAmount: { type: Number, min: 0, default: 0 },
    approvedRate: { type: Number, min: 0, default: 0 },
    approvedTenureMonths: { type: Number, min: 0, default: 0 },
    approvedPremium: { type: Number, min: 0, default: 0 },
    providerNotes: { type: String, default: '', trim: true, maxlength: 500 },
    rejectionReason: { type: String, default: '', trim: true, maxlength: 300 },

    reviewedAt: Date,
    approvedAt: Date,
    completedAt: Date,
    rejectedAt: Date,
    withdrawnAt: Date,
  },
  { timestamps: true }
);

financeApplicationSchema.index({ product: 1, status: 1 });
financeApplicationSchema.index({ applicant: 1, createdAt: -1 });

export default mongoose.model('FinanceApplication', financeApplicationSchema);
