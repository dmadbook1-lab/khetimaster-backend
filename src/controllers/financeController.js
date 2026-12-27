import mongoose from 'mongoose';

import FinanceProduct from '../models/FinanceProduct.js';
import FinanceApplication from '../models/FinanceApplication.js';
import User from '../models/User.js';

import {
  FINANCE_KINDS,
  CATEGORIES,
  PROVIDER_TYPES,
  PROVIDER_TYPES_BY_KIND,
  AVAILABILITY_OPTIONS,
  DOCUMENT_SUGGESTIONS,
  CROP_SUGGESTIONS,
  MAX_LOAN_AMOUNT,
  MAX_COVER_AMOUNT,
  MAX_TENURE_MONTHS,
} from '../data/financeOptions.js';

import { ApiError, handleApi } from '../utils/apiError.js';

/* Provider phone numbers are shared through an application once it is in review. */
export const PUBLIC_OWNER_FIELDS = 'fullName village district state';

const getUserId = (req) => req.user?.userId || null;

export const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactInsensitive = (value) => new RegExp(`^${escapeRegex(value.trim())}$`, 'i');
const containsInsensitive = (value) => new RegExp(escapeRegex(value.trim()), 'i');
const trimString = (value) => (typeof value === 'string' ? value.trim() : '');

const parseNumber = (value) => {
  if (value === undefined || value === null || value === '') return null;
  return Number(value);
};

const cleanList = (input, { max = 15, maxLength = 120, label }) => {
  if (!Array.isArray(input) || input.some((item) => typeof item !== 'string')) {
    throw new ApiError(`${label} must be a list of text`);
  }

  const seen = new Set();
  const out = [];

  for (const item of input) {
    const value = item.trim();
    if (!value) continue;
    if (value.length > maxLength) throw new ApiError(`${label}: each item must be at most ${maxLength} characters`);
    if (seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push(value);
  }

  if (out.length > max) throw new ApiError(`${label}: at most ${max} items are allowed`);

  return out;
};

const num = (body, key, label, { min = 0, max = Infinity, required = false } = {}) => {
  const value = parseNumber(body[key]);

  if (value === null) {
    if (required) throw new ApiError(`${label} is required`);
    return 0;
  }

  if (!Number.isFinite(value) || value < min || value > max) {
    throw new ApiError(`${label} is not valid`);
  }

  return value;
};

const buildLoan = (input = {}) => {
  const loan = {
    interestMin: num(input, 'interestMin', 'Minimum interest', { max: 100, required: true }),
    interestMax: num(input, 'interestMax', 'Maximum interest', { max: 100, required: true }),
    minAmount: num(input, 'minAmount', 'Minimum amount', { min: 1, max: MAX_LOAN_AMOUNT, required: true }),
    maxAmount: num(input, 'maxAmount', 'Maximum amount', { min: 1, max: MAX_LOAN_AMOUNT, required: true }),
    tenureMinMonths: num(input, 'tenureMinMonths', 'Minimum tenure', { min: 1, max: MAX_TENURE_MONTHS, required: true }),
    tenureMaxMonths: num(input, 'tenureMaxMonths', 'Maximum tenure', { min: 1, max: MAX_TENURE_MONTHS, required: true }),
    processingFeePercent: num(input, 'processingFeePercent', 'Processing fee', { max: 100 }),
    collateralRequired: Boolean(input.collateralRequired),
    collateralNote: trimString(input.collateralNote).slice(0, 300),
  };

  if (loan.interestMax < loan.interestMin) throw new ApiError('Maximum interest cannot be below the minimum');
  if (loan.maxAmount < loan.minAmount) throw new ApiError('Maximum amount cannot be below the minimum');
  if (loan.tenureMaxMonths < loan.tenureMinMonths) throw new ApiError('Maximum tenure cannot be below the minimum');

  return loan;
};

const buildInsurance = (input = {}) => {
  const insurance = {
    premiumRatePercent: num(input, 'premiumRatePercent', 'Premium rate', { min: 0.01, max: 100, required: true }),
    minPremium: num(input, 'minPremium', 'Minimum premium', { max: MAX_COVER_AMOUNT }),
    minCover: num(input, 'minCover', 'Minimum cover', { min: 1, max: MAX_COVER_AMOUNT, required: true }),
    maxCover: num(input, 'maxCover', 'Maximum cover', { min: 1, max: MAX_COVER_AMOUNT, required: true }),
    termMinMonths: num(input, 'termMinMonths', 'Minimum term', { min: 1, max: MAX_TENURE_MONTHS, required: true }),
    termMaxMonths: num(input, 'termMaxMonths', 'Maximum term', { min: 1, max: MAX_TENURE_MONTHS, required: true }),
    claimSettlementDays: num(input, 'claimSettlementDays', 'Claim settlement days', { max: 365 }),
  };

  if (insurance.maxCover < insurance.minCover) throw new ApiError('Maximum cover cannot be below the minimum');
  if (insurance.termMaxMonths < insurance.termMinMonths) throw new ApiError('Maximum term cannot be below the minimum');

  return insurance;
};

/*
 * Validates product fields. `existing` is the stored product on update
 * (kind can't change after creation).
 */
export const buildProductFields = (body, existing = null) => {
  const isCreate = !existing;
  const has = (key) => body[key] !== undefined;
  const fields = {};

  const kind = existing ? existing.kind : body.kind;

  if (!FINANCE_KINDS.includes(kind)) {
    throw new ApiError(`Type must be one of: ${FINANCE_KINDS.join(', ')}`);
  }

  if (isCreate) fields.kind = kind;

  for (const [key, label] of [
    ['providerName', 'Provider name'],
    ['name', 'Product name'],
  ]) {
    if (isCreate || has(key)) {
      const value = trimString(body[key]);
      if (!value) throw new ApiError(`${label} is required`);
      if (value.length > 100) throw new ApiError(`${label} must be at most 100 characters`);
      fields[key] = value;
    }
  }

  if (isCreate || has('providerType')) {
    if (!PROVIDER_TYPES.includes(body.providerType) || !PROVIDER_TYPES_BY_KIND[kind].includes(body.providerType)) {
      throw new ApiError(`Provider type must be one of: ${PROVIDER_TYPES_BY_KIND[kind].join(', ')}`);
    }
    fields.providerType = body.providerType;
  }

  if (isCreate || has('category')) {
    if (!CATEGORIES[kind].includes(body.category)) {
      throw new ApiError(`Category must be one of: ${CATEGORIES[kind].join(', ')}`);
    }
    fields.category = body.category;
  }

  if (has('description')) {
    const description = trimString(body.description);
    if (description.length > 800) throw new ApiError('Description must be at most 800 characters');
    fields.description = description;
  }

  for (const key of ['state', 'district', 'village', 'ownerNotes']) {
    if (has(key)) fields[key] = trimString(body[key]);
  }

  if (has('subsidyNote')) fields.subsidyNote = trimString(body.subsidyNote).slice(0, 300);

  if (has('eligibility')) fields.eligibility = cleanList(body.eligibility, { label: 'Eligibility' });
  if (has('documents')) fields.documents = cleanList(body.documents, { label: 'Documents' });
  if (has('highlights')) fields.highlights = cleanList(body.highlights, { max: 8, label: 'Highlights' });
  if (has('serviceStates')) {
    fields.serviceStates = cleanList(body.serviceStates, { max: 40, maxLength: 60, label: 'Service states' });
  }

  if (has('availability')) {
    if (!AVAILABILITY_OPTIONS.includes(body.availability)) {
      throw new ApiError(`Availability must be one of: ${AVAILABILITY_OPTIONS.join(', ')}`);
    }
    fields.availability = body.availability;
  }

  if (kind === 'loan' && (isCreate || has('loan'))) fields.loan = buildLoan(body.loan);
  if (kind === 'insurance' && (isCreate || has('insurance'))) fields.insurance = buildInsurance(body.insurance);

  return fields;
};

/*
|--------------------------------------------------------------------------
| META
|--------------------------------------------------------------------------
*/

export const getFinanceMeta = async (req, res) =>
  res.status(200).json({
    success: true,
    kinds: FINANCE_KINDS,
    categories: CATEGORIES,
    providerTypes: PROVIDER_TYPES,
    providerTypesByKind: PROVIDER_TYPES_BY_KIND,
    availabilityOptions: AVAILABILITY_OPTIONS,
    documents: DOCUMENT_SUGGESTIONS,
    crops: CROP_SUGGESTIONS,
    maxLoanAmount: MAX_LOAN_AMOUNT,
    maxCoverAmount: MAX_COVER_AMOUNT,
    maxTenureMonths: MAX_TENURE_MONTHS,
  });

/*
|--------------------------------------------------------------------------
| CREATE
|--------------------------------------------------------------------------
*/

export const createProduct = handleApi('Failed to create product', async (req, res) => {
  const ownerId = getUserId(req);
  const user = await User.findById(ownerId).select('fullName state district village');

  if (!user) throw new ApiError('User not found', 404);

  const body = { ...req.body };

  if (!trimString(body.providerName)) body.providerName = user.fullName || '';

  for (const key of ['state', 'district', 'village']) {
    if (body[key] === undefined || body[key] === '') body[key] = user[key] || '';
  }

  const fields = buildProductFields(body);

  const product = await FinanceProduct.create({ ...fields, owner: ownerId, isActive: true });
  await product.populate('owner', PUBLIC_OWNER_FIELDS);

  res.status(201).json({ success: true, message: 'Product listed successfully', product });
});

/*
|--------------------------------------------------------------------------
| MY PRODUCTS (PROVIDER)
|--------------------------------------------------------------------------
*/

export const getMyProducts = handleApi('Failed to fetch your products', async (req, res) => {
  const ownerId = getUserId(req);

  const products = await FinanceProduct.find({ owner: ownerId })
    .populate('owner', PUBLIC_OWNER_FIELDS)
    .sort({ createdAt: -1 })
    .lean();

  const counts = await FinanceApplication.aggregate([
    { $match: { product: { $in: products.map((item) => item._id) }, status: 'pending' } },
    { $group: { _id: '$product', count: { $sum: 1 } } },
  ]);

  const pendingByProduct = new Map(counts.map((entry) => [String(entry._id), entry.count]));

  res.status(200).json({
    success: true,
    count: products.length,
    products: products.map((item) => ({ ...item, pendingRequests: pendingByProduct.get(String(item._id)) || 0 })),
  });
});

/*
|--------------------------------------------------------------------------
| BROWSE
|--------------------------------------------------------------------------
| GET /api/finance
| Query: kind, category, search, state, providerType, amount (the amount the
| farmer needs; products whose range covers it), excludeMine, sort
| (newest | rate_asc | amount_desc | popular), page, limit
*/

export const getAllProducts = handleApi('Failed to fetch products', async (req, res) => {
  const userId = getUserId(req);
  const { kind, category, search, state, providerType, amount, excludeMine, sort, availability } = req.query;

  const filter = { isActive: true };

  if (availability !== 'all') filter.availability = 'open';

  if (FINANCE_KINDS.includes(kind)) filter.kind = kind;
  if (category && String(category).trim()) filter.category = String(category).trim();
  if (providerType && PROVIDER_TYPES.includes(providerType)) filter.providerType = providerType;

  const and = [];

  if (search && String(search).trim()) {
    const pattern = containsInsensitive(String(search));
    and.push({ $or: [{ name: pattern }, { providerName: pattern }, { description: pattern }, { highlights: pattern }] });
  }

  /* A product serves a state if it lists it, or lists none (all India). */
  if (state && String(state).trim()) {
    and.push({
      $or: [{ serviceStates: { $size: 0 } }, { serviceStates: exactInsensitive(String(state)) }],
    });
  }

  const wanted = parseNumber(amount);

  if (Number.isFinite(wanted) && wanted > 0) {
    and.push({
      $or: [
        { kind: 'loan', 'loan.minAmount': { $lte: wanted }, 'loan.maxAmount': { $gte: wanted } },
        { kind: 'insurance', 'insurance.minCover': { $lte: wanted }, 'insurance.maxCover': { $gte: wanted } },
      ],
    });
  }

  if (and.length) filter.$and = and;

  if (excludeMine === 'true') filter.owner = { $ne: userId };

  const sortOptions = {
    newest: { createdAt: -1 },
    rate_asc: kind === 'insurance' ? { 'insurance.premiumRatePercent': 1 } : { 'loan.interestMin': 1, createdAt: -1 },
    amount_desc: kind === 'insurance' ? { 'insurance.maxCover': -1 } : { 'loan.maxAmount': -1 },
    popular: { totalCompleted: -1, totalApplications: -1, createdAt: -1 },
  };

  const currentPage = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const perPage = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);

  const [products, total] = await Promise.all([
    FinanceProduct.find(filter)
      .populate('owner', PUBLIC_OWNER_FIELDS)
      .sort(sortOptions[sort] || sortOptions.newest)
      .skip((currentPage - 1) * perPage)
      .limit(perPage)
      .lean(),
    FinanceProduct.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(total / perPage);

  res.status(200).json({
    success: true,
    count: products.length,
    total,
    page: currentPage,
    totalPages,
    hasMore: currentPage < totalPages,
    products,
  });
});

/*
|--------------------------------------------------------------------------
| ONE PRODUCT
|--------------------------------------------------------------------------
*/

export const getProductById = handleApi('Failed to fetch product', async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) throw new ApiError('Invalid product ID');

  const product = await FinanceProduct.findById(id).populate('owner', PUBLIC_OWNER_FIELDS).lean();

  if (!product) throw new ApiError('Product not found', 404);

  const isOwner = String(product.owner?._id || product.owner) === String(getUserId(req));

  if (!product.isActive && !isOwner) throw new ApiError('Product not found', 404);

  /* The viewer's own live application on this product, if any */
  const myApplication = await FinanceApplication.findOne({
    applicant: getUserId(req),
    product: id,
    status: { $in: ['pending', 'in_review', 'approved'] },
  })
    .select('_id status')
    .lean();

  res.status(200).json({ success: true, product, isOwner, myApplication });
});

/*
|--------------------------------------------------------------------------
| UPDATE / DEACTIVATE / ACTIVATE
|--------------------------------------------------------------------------
*/

const getOwnedProduct = async (req) => {
  const { id } = req.params;
  if (!isValidId(id)) throw new ApiError('Invalid product ID');

  const product = await FinanceProduct.findById(id);

  if (!product) throw new ApiError('Product not found', 404);
  if (String(product.owner) !== String(getUserId(req))) throw new ApiError('You can only manage your own products', 403);

  return product;
};

export const updateMyProduct = handleApi('Failed to update product', async (req, res) => {
  const product = await getOwnedProduct(req);

  const fields = buildProductFields(req.body, product);

  /* A new provider type has to suit the product's kind: checked above. */
  Object.assign(product, fields);
  await product.save();
  await product.populate('owner', PUBLIC_OWNER_FIELDS);

  res.status(200).json({ success: true, message: 'Product updated', product });
});

export const deactivateProduct = handleApi('Failed to remove product', async (req, res) => {
  const product = await getOwnedProduct(req);

  const live = await FinanceApplication.countDocuments({
    product: product._id,
    status: { $in: ['pending', 'in_review', 'approved'] },
  });

  if (live > 0) {
    throw new ApiError(`Close the ${live} open application${live === 1 ? '' : 's'} on this product first`);
  }

  product.isActive = false;
  await product.save();

  res.status(200).json({ success: true, message: 'Product removed' });
});

export const activateProduct = handleApi('Failed to restore product', async (req, res) => {
  const product = await getOwnedProduct(req);

  product.isActive = true;
  await product.save();

  res.status(200).json({ success: true, message: 'Product is live again', product });
});
