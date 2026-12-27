import FinanceProduct from '../models/FinanceProduct.js';
import FinanceApplication from '../models/FinanceApplication.js';

import { ACTIVE_STATUSES, CONTACT_STATUSES, APPLICATION_STATUSES } from '../data/financeOptions.js';
import { calcLoanQuote, calcPremium } from '../utils/financeMath.js';
import { ApiError, handleApi } from '../utils/apiError.js';
import { isValidId } from './financeController.js';

const APPLICANT_FIELDS = 'fullName phoneNumber village taluka district state';
const OWNER_FIELDS = 'fullName phoneNumber village district state';

const getUserId = (req) => req.user?.userId || null;
const trimString = (value) => (typeof value === 'string' ? value.trim() : '');
const toNum = (value) => (value === undefined || value === null || value === '' ? null : Number(value));
const roundMoney = (value) => Math.round(value * 100) / 100;

/*
 * Works out what an application would cost and checks it fits the product.
 * Loans: quote at the lowest and highest rate (EMI range).
 * Insurance: premium for the cover and term.
 */
export const planApplication = (product, body) => {
  const amount = toNum(body.requestedAmount);
  const months = toNum(body.tenureMonths);

  if (!Number.isFinite(amount) || amount <= 0) throw new ApiError('Enter a valid amount');
  if (!Number.isInteger(months) || months <= 0) throw new ApiError('Enter a valid duration in months');

  if (product.kind === 'loan') {
    const l = product.loan;

    if (amount < l.minAmount || amount > l.maxAmount) {
      throw new ApiError(`Loan amount must be between ₹${l.minAmount} and ₹${l.maxAmount}`);
    }

    if (months < l.tenureMinMonths || months > l.tenureMaxMonths) {
      throw new ApiError(`Tenure must be between ${l.tenureMinMonths} and ${l.tenureMaxMonths} months`);
    }

    const low = calcLoanQuote(amount, l.interestMin, months, l.processingFeePercent);
    const high = calcLoanQuote(amount, l.interestMax, months, l.processingFeePercent);

    return { kind: 'loan', amount, months, low, high, estimate: low };
  }

  const i = product.insurance;

  if (amount < i.minCover || amount > i.maxCover) {
    throw new ApiError(`Cover must be between ₹${i.minCover} and ₹${i.maxCover}`);
  }

  if (months < i.termMinMonths || months > i.termMaxMonths) {
    throw new ApiError(`Policy term must be between ${i.termMinMonths} and ${i.termMaxMonths} months`);
  }

  const premium = calcPremium(amount, i.premiumRatePercent, months, i.minPremium);

  return {
    kind: 'insurance',
    amount,
    months,
    premium,
    estimate: { rate: i.premiumRatePercent, premium },
  };
};

const getRole = (application, userId) => {
  const applicantId = String(application.applicant?._id || application.applicant);
  const owner = application.product?.owner;
  const ownerId = owner ? String(owner._id || owner) : '';

  if (applicantId === String(userId)) return 'applicant';
  if (ownerId && ownerId === String(userId)) return 'provider';
  return null;
};

/* Phone numbers are shared once the provider has taken the application up. */
const formatApplication = (application, userId) => {
  const plain = typeof application.toObject === 'function' ? application.toObject() : application;
  const share = CONTACT_STATUSES.includes(plain.status);

  const withoutPhone = (party) => {
    if (!party || typeof party !== 'object' || share) return party;
    const { phoneNumber, ...rest } = party;
    return rest;
  };

  return {
    ...plain,
    applicant: withoutPhone(plain.applicant),
    product: plain.product ? { ...plain.product, owner: withoutPhone(plain.product.owner) } : plain.product,
    myRole: getRole(plain, userId),
  };
};

const PRODUCT_FIELDS =
  'owner providerName providerType kind category name description loan insurance documents highlights state district';

const populateApplication = (query) =>
  query.populate('applicant', APPLICANT_FIELDS).populate({
    path: 'product',
    select: PRODUCT_FIELDS,
    populate: { path: 'owner', select: OWNER_FIELDS },
  });

const respondWith = async (res, id, userId, status, message) => {
  const application = await populateApplication(FinanceApplication.findById(id)).lean();
  res.status(status).json({ success: true, message, application: formatApplication(application, userId) });
};

const loadForUser = async (req) => {
  const { id } = req.params;
  if (!isValidId(id)) throw new ApiError('Invalid application ID');

  const application = await FinanceApplication.findById(id).populate('product', 'owner kind loan insurance');

  if (!application) throw new ApiError('Application not found', 404);

  const userId = getUserId(req);
  const role = getRole(application, userId);

  if (!role) throw new ApiError('You are not part of this application', 403);

  return { application, role, userId };
};

const loadForProvider = async (req) => {
  const loaded = await loadForUser(req);
  if (loaded.role !== 'provider') throw new ApiError('Only the provider can do this', 403);
  return loaded;
};

const paginate = (query) => {
  const currentPage = Math.max(parseInt(query.page, 10) || 1, 1);
  const perPage = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  return { currentPage, perPage, skip: (currentPage - 1) * perPage };
};

const statusFilter = (value, fallback) => {
  if (value === 'all') return undefined;
  if (APPLICATION_STATUSES.includes(value)) return value;
  return fallback;
};

const pageInfo = (currentPage, perPage, total) => ({
  page: currentPage,
  limit: perPage,
  total,
  totalPages: Math.ceil(total / perPage),
  hasMore: currentPage * perPage < total,
});

/*
|--------------------------------------------------------------------------
| QUOTE
|--------------------------------------------------------------------------
*/

const loadApplyableProduct = async (productId) => {
  if (!isValidId(productId)) throw new ApiError('Invalid product ID');

  const product = await FinanceProduct.findById(productId);

  if (!product || !product.isActive) throw new ApiError('Product not found', 404);
  if (product.availability !== 'open') throw new ApiError('This provider is not taking applications right now');

  return product;
};

export const quoteApplication = handleApi('Failed to calculate quote', async (req, res) => {
  const product = await loadApplyableProduct(req.body.productId);
  const plan = planApplication(product, req.body);

  res.status(200).json({ success: true, quote: plan });
});

/*
|--------------------------------------------------------------------------
| APPLY
|--------------------------------------------------------------------------
*/

export const createApplication = handleApi('Failed to submit application', async (req, res) => {
  const userId = getUserId(req);
  const product = await loadApplyableProduct(req.body.productId);

  if (String(product.owner) === String(userId)) {
    throw new ApiError('You cannot apply to your own product');
  }

  const states = product.serviceStates || [];
  const stateName = trimString(req.body.state);

  if (states.length && stateName && !states.some((s) => s.toLowerCase() === stateName.toLowerCase())) {
    throw new ApiError(`This product is only available in: ${states.join(', ')}`);
  }

  const existing = await FinanceApplication.findOne({
    applicant: userId,
    product: product._id,
    status: { $in: ACTIVE_STATUSES },
  }).select('_id');

  if (existing) throw new ApiError('You already have an open application for this product');

  const plan = planApplication(product, req.body);

  const income = toNum(req.body.annualIncome);
  const acres = toNum(req.body.landAcres);

  if ((income !== null && (!Number.isFinite(income) || income < 0)) || (acres !== null && (!Number.isFinite(acres) || acres < 0))) {
    throw new ApiError('Land or income value is not valid');
  }

  const documents = Array.isArray(req.body.documentsAvailable)
    ? req.body.documentsAvailable.filter((d) => typeof d === 'string').map((d) => d.trim()).filter(Boolean).slice(0, 20)
    : [];

  const estimate =
    plan.kind === 'loan'
      ? { ...plan.low }
      : { rate: plan.estimate.rate, premium: plan.premium };

  const application = await FinanceApplication.create({
    applicant: userId,
    product: product._id,
    provider: product.owner,
    kind: product.kind,
    requestedAmount: plan.amount,
    tenureMonths: plan.months,
    purpose: trimString(req.body.purpose).slice(0, 300),
    crop: trimString(req.body.crop),
    landAcres: acres || 0,
    annualIncome: income || 0,
    state: stateName,
    district: trimString(req.body.district),
    village: trimString(req.body.village),
    documentsAvailable: documents,
    notes: trimString(req.body.notes).slice(0, 500),
    estimate,
  });

  await FinanceProduct.updateOne({ _id: product._id }, { $inc: { totalApplications: 1 } });

  await respondWith(res, application._id, userId, 201, 'Application sent to the provider');
});

/*
|--------------------------------------------------------------------------
| LISTS
|--------------------------------------------------------------------------
*/

export const getMyApplications = handleApi('Failed to fetch applications', async (req, res) => {
  const userId = getUserId(req);
  const filter = { applicant: userId };

  const status = statusFilter(req.query.status, undefined);
  if (status) filter.status = status;
  if (req.query.kind === 'loan' || req.query.kind === 'insurance') filter.kind = req.query.kind;

  const { currentPage, perPage, skip } = paginate(req.query);

  const [applications, total] = await Promise.all([
    populateApplication(FinanceApplication.find(filter)).sort({ createdAt: -1 }).skip(skip).limit(perPage).lean(),
    FinanceApplication.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    count: applications.length,
    total,
    pagination: pageInfo(currentPage, perPage, total),
    applications: applications.map((a) => formatApplication(a, userId)),
  });
});

/* Provider inbox. Default: pending + in review + approved. status=all for everything. */
export const getProviderRequests = handleApi('Failed to fetch requests', async (req, res) => {
  const ownerId = getUserId(req);
  const { productId } = req.query;

  const ownedFilter = { owner: ownerId };

  if (productId) {
    if (!isValidId(productId)) throw new ApiError('Invalid product ID');
    ownedFilter._id = productId;
  }

  const products = await FinanceProduct.find(ownedFilter).select('_id');

  if (products.length === 0) {
    return res.status(200).json({ success: true, count: 0, total: 0, requests: [] });
  }

  const filter = { product: { $in: products.map((p) => p._id) } };

  const status = statusFilter(req.query.status, { $in: ACTIVE_STATUSES });
  if (status) filter.status = status;
  if (req.query.kind === 'loan' || req.query.kind === 'insurance') filter.kind = req.query.kind;

  const { currentPage, perPage, skip } = paginate(req.query);

  const [requests, total] = await Promise.all([
    populateApplication(FinanceApplication.find(filter)).sort({ createdAt: -1 }).skip(skip).limit(perPage).lean(),
    FinanceApplication.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    count: requests.length,
    total,
    pagination: pageInfo(currentPage, perPage, total),
    requests: requests.map((a) => formatApplication(a, ownerId)),
  });
});

export const getApplicationById = handleApi('Failed to fetch application', async (req, res) => {
  const { application, userId } = await loadForUser(req);
  await respondWith(res, application._id, userId, 200, 'Application fetched');
});

/*
|--------------------------------------------------------------------------
| PROVIDER ACTIONS
|--------------------------------------------------------------------------
*/

/* pending -> in_review */
export const reviewApplication = handleApi('Failed to update application', async (req, res) => {
  const { application, userId } = await loadForProvider(req);

  if (application.status !== 'pending') throw new ApiError('Only new applications can be taken up for review');

  application.status = 'in_review';
  application.reviewedAt = new Date();
  application.providerNotes = trimString(req.body?.providerNotes).slice(0, 500) || application.providerNotes;
  await application.save();

  await respondWith(res, application._id, userId, 200, 'Application is in review. You can now see each other’s phone numbers.');
});

/* pending | in_review -> approved, with the provider's offer */
export const approveApplication = handleApi('Failed to approve application', async (req, res) => {
  const { application, userId } = await loadForProvider(req);

  if (!['pending', 'in_review'].includes(application.status)) {
    throw new ApiError('This application can no longer be approved');
  }

  const product = application.product;
  const amount = toNum(req.body?.approvedAmount) ?? application.requestedAmount;
  const months = toNum(req.body?.approvedTenureMonths) ?? application.tenureMonths;

  if (!Number.isFinite(amount) || amount <= 0 || amount > application.requestedAmount) {
    throw new ApiError('Approved amount must be above 0 and not more than what was requested');
  }

  if (!Number.isInteger(months) || months <= 0) throw new ApiError('Approved tenure is not valid');

  if (application.kind === 'loan') {
    const rate = toNum(req.body?.approvedRate) ?? product.loan.interestMin;

    if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new ApiError('Approved interest rate is not valid');

    application.approvedRate = rate;
    application.estimate = { ...calcLoanQuote(amount, rate, months, product.loan.processingFeePercent) };
  } else {
    const premium =
      toNum(req.body?.approvedPremium) ??
      calcPremium(amount, product.insurance.premiumRatePercent, months, product.insurance.minPremium);

    if (!Number.isFinite(premium) || premium < 0) throw new ApiError('Approved premium is not valid');

    application.approvedPremium = roundMoney(premium);
    application.approvedRate = product.insurance.premiumRatePercent;
  }

  application.approvedAmount = amount;
  application.approvedTenureMonths = months;
  application.providerNotes = trimString(req.body?.providerNotes).slice(0, 500);
  application.status = 'approved';
  application.approvedAt = new Date();
  application.reviewedAt = application.reviewedAt || application.approvedAt;
  await application.save();

  await FinanceProduct.updateOne({ _id: product._id }, { $inc: { totalApproved: 1 } });

  await respondWith(res, application._id, userId, 200, 'Application approved');
});

/* pending | in_review -> rejected */
export const rejectApplication = handleApi('Failed to reject application', async (req, res) => {
  const { application, userId } = await loadForProvider(req);

  if (!['pending', 'in_review'].includes(application.status)) {
    throw new ApiError('This application can no longer be rejected');
  }

  const reason = trimString(req.body?.reason);
  if (!reason) throw new ApiError('Please give a reason for rejecting');

  application.status = 'rejected';
  application.rejectionReason = reason.slice(0, 300);
  application.rejectedAt = new Date();
  await application.save();

  await respondWith(res, application._id, userId, 200, 'Application rejected');
});

/* approved -> completed (loan disbursed / policy issued) */
export const completeApplication = handleApi('Failed to complete application', async (req, res) => {
  const { application, userId } = await loadForProvider(req);

  if (application.status !== 'approved') throw new ApiError('Only approved applications can be completed');

  application.status = 'completed';
  application.completedAt = new Date();
  await application.save();

  await FinanceProduct.updateOne({ _id: application.product._id }, { $inc: { totalCompleted: 1 } });

  await respondWith(res, application._id, userId, 200, application.kind === 'loan' ? 'Loan marked as disbursed' : 'Policy marked as issued');
});

/*
|--------------------------------------------------------------------------
| APPLICANT - WITHDRAW
|--------------------------------------------------------------------------
*/

export const withdrawApplication = handleApi('Failed to withdraw application', async (req, res) => {
  const { application, role, userId } = await loadForUser(req);

  if (role !== 'applicant') throw new ApiError('Only the applicant can withdraw', 403);

  if (!ACTIVE_STATUSES.includes(application.status)) throw new ApiError('This application is already closed');

  application.status = 'withdrawn';
  application.withdrawnAt = new Date();
  await application.save();

  await respondWith(res, application._id, userId, 200, 'Application withdrawn');
});
