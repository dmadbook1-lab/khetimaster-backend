import AgriProduct from '../models/AgriProduct.js';
import AgriStockLog from '../models/AgriStockLog.js';

/*
 * The only way variant stock changes. The condition and the $inc run as
 * one atomic update, so stock can never go below zero, even when two
 * buyers (or a buyer and the seller) act at the same moment.
 *
 * Returns the updated product, or null if the change was not possible.
 */
export async function moveStock({
  productId,
  variantId,
  change,
  reason,
  orderId = null,
  by = null,
  note = '',
  mustBeBuyable = false,
}) {
  const match = { _id: variantId };
  if (change < 0) match.stock = { $gte: -change };
  if (mustBeBuyable) match.isActive = true;

  const filter = { _id: productId, variants: { $elemMatch: match } };
  if (mustBeBuyable) Object.assign(filter, { isActive: true, isDeleted: false });

  const product = await AgriProduct.findOneAndUpdate(
    filter,
    { $inc: { 'variants.$.stock': change } },
    { returnDocument: 'after' }
  );

  if (!product) return null;

  const variant = product.variants.id(variantId);

  await logStock({ product, variant, change, reason, orderId, by, note });

  return product;
}

export const logStock = ({ product, variant, change, reason, orderId = null, by = null, note = '' }) =>
  AgriStockLog.create({
    partner: product.partner,
    product: product._id,
    variantId: variant._id,
    variantLabel: variant.label,
    change,
    balance: variant.stock,
    reason,
    order: orderId,
    by,
    note,
  }).catch((error) => console.error('Stock log failed:', error.message));

// puts a cancelled (or failed) order's units back
export async function restoreOrderStock(items, orderId, by) {
  for (const item of items) {
    await moveStock({
      productId: item.product,
      variantId: item.variantId,
      change: item.quantity,
      reason: 'CANCEL',
      orderId,
      by,
    });
  }
}
