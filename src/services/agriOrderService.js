import AgriOrder from '../models/AgriOrder.js';
import AgriProduct from '../models/AgriProduct.js';
import { AGRI_CANCELLABLE, AGRI_ORDER_FLOW } from '../data/agriOptions.js';
import { ApiError } from '../utils/apiError.js';
import { restoreOrderStock } from './agriStockService.js';

/*
 * Status changes shared by the buyer's app and the seller's panel.
 *
 * The update only applies while the order is still in the status we
 * read, so stock is restored (or the sale counted) exactly once.
 */
export async function changeOrderStatus(order, status, { by, userId, reason = '' }) {
  const from = order.status;

  if (status === 'CANCELLED') {
    if (!AGRI_CANCELLABLE.includes(from)) {
      throw new ApiError(
        from === 'CANCELLED'
          ? 'This order is already cancelled'
          : 'This order can no longer be cancelled'
      );
    }
  } else {
    const target = AGRI_ORDER_FLOW.indexOf(status);

    if (from === 'CANCELLED' || target < 1 || target <= AGRI_ORDER_FLOW.indexOf(from)) {
      throw new ApiError(`An order that is ${from} cannot be marked ${status}`);
    }
  }

  const set = { status };

  if (status === 'CANCELLED') {
    set.cancelledBy = by;
    set.cancellationReason = String(reason || '').trim().slice(0, 500);
  }

  if (status === 'DELIVERED') {
    set.deliveredAt = new Date();
    // cash on delivery: delivered means paid
    set.paymentStatus = 'PAID';
  }

  const updated = await AgriOrder.findOneAndUpdate(
    { _id: order._id, status: from },
    { $set: set, $push: { history: { status, by } }, $inc: { __v: 1 } },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new ApiError('This order was just updated. Please refresh and try again.', 409);
  }

  if (status === 'CANCELLED') await restoreOrderStock(updated.items, updated._id, userId);

  if (status === 'DELIVERED') {
    for (const item of updated.items) {
      await AgriProduct.updateOne({ _id: item.product }, { $inc: { totalSold: item.quantity } });
    }
  }

  return updated;
}
