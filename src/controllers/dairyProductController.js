import DairySeller from '../models/DairySeller.js';
import DairyProduct from '../models/DairyProduct.js';
import DairyCart from '../models/DairyCart.js';

import { DAIRY_CATEGORIES, MILK_TYPES } from '../data/dairyOptions.js';
import { DairyError, handleDairy } from '../utils/dairyError.js';
import { readProduct } from '../utils/dairyValidation.js';
import {
  PUBLIC_SELLER_FIELDS,
  assertId,
  escapeRegex,
  notFound,
  paginate,
  requireSeller,
  userIdOf,
} from './dairyShared.js';

/*
 * GET /api/dairy/products
 *   category, milkType, search, district, delivery=true, inStock=true,
 *   sort=newest|price_asc|price_desc, page, limit
 *
 * Only products of open, active shops. The user's own are left out.
 */
export const browseProducts = handleDairy('BROWSE DAIRY PRODUCTS', async (req, res) => {
  const userId = userIdOf(req);
  const { category, milkType, search, district, delivery, inStock, sort } = req.query;

  const sellerFilter = { status: 'ACTIVE', isOpen: true, user: { $ne: userId } };

  if (district) {
    sellerFilter['location.district'] = new RegExp(`^${escapeRegex(String(district).trim())}$`, 'i');
  }

  if (delivery === 'true') sellerFilter.deliveryAvailable = true;

  const filter = {
    status: 'ACTIVE',
    seller: { $in: await DairySeller.find(sellerFilter).distinct('_id') },
  };

  if (Object.hasOwn(DAIRY_CATEGORIES, String(category))) filter.category = category;
  if (MILK_TYPES.includes(milkType)) filter.milkType = milkType;
  if (inStock === 'true') filter.stock = { $gt: 0 };

  if (search && String(search).trim()) {
    const pattern = new RegExp(escapeRegex(String(search).trim()), 'i');
    const shops = await DairySeller.find({ ...sellerFilter, businessName: pattern }).distinct('_id');

    filter.$or = [{ name: pattern }, { description: pattern }, { seller: { $in: shops } }];
  }

  const sorts = {
    newest: { createdAt: -1 },
    price_asc: { price: 1, createdAt: -1 },
    price_desc: { price: -1, createdAt: -1 },
  };

  const { page, limit, skip } = paginate(req.query);

  const [products, total] = await Promise.all([
    DairyProduct.find(filter)
      .populate('seller', PUBLIC_SELLER_FIELDS)
      .sort(Object.hasOwn(sorts, String(sort)) ? sorts[sort] : sorts.newest)
      .skip(skip)
      .limit(limit)
      .lean(),
    DairyProduct.countDocuments(filter),
  ]);

  res.json({ success: true, products, total, page, pages: Math.ceil(total / limit) });
});

/* GET /api/dairy/products/:id */
export const getProduct = handleDairy('GET DAIRY PRODUCT', async (req, res) => {
  const { id } = req.params;
  assertId(id);

  const product = await DairyProduct.findById(id).populate('seller', PUBLIC_SELLER_FIELDS).lean();
  const isMine = product && String(product.user) === String(userIdOf(req));

  // paused products and suspended shops are visible only to their owner
  if (
    !product ||
    product.status === 'DELETED' ||
    !product.seller ||
    (!isMine && (product.status !== 'ACTIVE' || product.seller.status !== 'ACTIVE'))
  ) {
    notFound('This product is not available');
  }

  res.json({ success: true, product, isMine });
});

/* GET /api/dairy/products/mine */
export const getMyProducts = handleDairy('GET MY DAIRY PRODUCTS', async (req, res) => {
  const products = await DairyProduct.find({ user: userIdOf(req), status: { $ne: 'DELETED' } })
    .sort({ createdAt: -1 })
    .lean();

  res.json({ success: true, products });
});

/* POST /api/dairy/products  -> registered sellers only */
export const createProduct = handleDairy('CREATE DAIRY PRODUCT', async (req, res) => {
  const seller = await requireSeller(userIdOf(req));

  const product = await DairyProduct.create({
    ...readProduct(req.body),
    seller: seller._id,
    user: seller.user,
  });

  res.status(201).json({ success: true, message: 'Product added', product });
});

const loadOwnProduct = async (req) => {
  const seller = await requireSeller(userIdOf(req));
  assertId(req.params.id);

  const product = await DairyProduct.findOne({
    _id: req.params.id,
    seller: seller._id,
    status: { $ne: 'DELETED' },
  });

  if (!product) notFound('Product not found');

  return product;
};

/*
 * PUT /api/dairy/products/:id
 *
 * Also takes status: ACTIVE | PAUSED. stock is only written when sent, so
 * editing a price never undoes stock reserved by an order meanwhile.
 */
export const updateProduct = handleDairy('UPDATE DAIRY PRODUCT', async (req, res) => {
  const product = await loadOwnProduct(req);
  const { status } = req.body || {};

  if (status !== undefined && !['ACTIVE', 'PAUSED'].includes(status)) {
    throw new DairyError('server', 'Status must be ACTIVE or PAUSED');
  }

  const fields = readProduct(req.body, product.toObject());

  if (req.body.stock === undefined) delete fields.stock;
  if (status) fields.status = status;

  const updated = await DairyProduct.findOneAndUpdate(
    { _id: product._id, status: { $ne: 'DELETED' } },
    { $set: fields },
    { returnDocument: 'after', runValidators: true }
  );

  res.json({ success: true, message: 'Product updated', product: updated });
});

/* DELETE /api/dairy/products/:id  (soft delete; old orders keep their copy) */
export const deleteProduct = handleDairy('DELETE DAIRY PRODUCT', async (req, res) => {
  const product = await loadOwnProduct(req);

  product.status = 'DELETED';
  await product.save();

  await DairyCart.updateMany({}, { $pull: { items: { product: product._id } } });

  res.json({ success: true, message: 'Product removed' });
});
