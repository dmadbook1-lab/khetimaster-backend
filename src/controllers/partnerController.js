/*
|--------------------------------------------------------------------------
| PARTNER DASHBOARD + TEAM
|--------------------------------------------------------------------------
*/

import mongoose from 'mongoose';

import User from '../models/User.js';
import AgriProduct from '../models/AgriProduct.js';
import AgriOrder from '../models/AgriOrder.js';
import Machinery from '../models/Machinery.js';
import DroneService from '../models/DroneService.js';
import FinanceProduct from '../models/FinanceProduct.js';
import Plant from '../models/Plant.js';
import MarketListing from '../models/MarketListing.js';
import DairyProduct from '../models/DairyProduct.js';
import Labourer from '../models/Labourer.js';
import Doctor from '../models/Doctor.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import { REQUEST_TYPES, ownProviderIds } from './partnerRequestsController.js';
import { ownedBy } from '../utils/partnerScope.js';
import { ApiError, handleApi } from '../utils/apiError.js';

/* GET /api/partner/dashboard */
export const getPartnerDashboard = handleApi('Failed to load the dashboard', async (req, res) => {
  const scope = ownedBy(req, 'partner');
  // aggregate does not cast ids, so cast here
  const match = scope.partner ? { partner: new mongoose.Types.ObjectId(String(scope.partner)) } : {};
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [statusRows, revenue, products, recentOrders, daily] = await Promise.all([
    AgriOrder.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    AgriOrder.aggregate([
      { $match: { ...match, status: 'DELIVERED' } },
      {
        $group: {
          _id: null,
          total: { $sum: '$total' },
          last30: { $sum: { $cond: [{ $gte: ['$deliveredAt', since] }, '$total', 0] } },
        },
      },
    ]),
    AgriProduct.find({ ...scope, isDeleted: false }).select('name isActive variants').lean(),
    AgriOrder.find(scope)
      .select('orderNumber deliveryAddress.fullName total status createdAt')
      .sort({ createdAt: -1 })
      .limit(6)
      .lean(),
    AgriOrder.aggregate([
      { $match: { ...match, createdAt: { $gte: since }, status: { $ne: 'CANCELLED' } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } },
          orders: { $sum: 1 },
          value: { $sum: '$total' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const stockAlerts = products
    .flatMap((product) =>
      product.variants
        .filter((v) => product.isActive && v.isActive && v.stock <= v.lowStockAt)
        .map((v) => ({ productId: product._id, name: product.name, variant: v.label, stock: v.stock }))
    )
    .sort((a, b) => a.stock - b.stock);

  const count = (Model, field, extra = {}) => Model.countDocuments({ ...ownedBy(req, field), ...extra });
  const notDeleted = { status: { $ne: 'DELETED' } };

  const [machinery, drones, finance, plants, trade, dairy, labourers, doctors, drivers] = await Promise.all([
    count(Machinery, 'owner'),
    count(DroneService, 'owner'),
    count(FinanceProduct, 'owner'),
    count(Plant, 'seller.userId'),
    count(MarketListing, 'seller', notDeleted),
    count(DairyProduct, 'user', notDeleted),
    count(Labourer, 'managedBy'),
    count(Doctor, 'managedBy'),
    count(DeliveryPartner, 'managedBy'),
  ]);

  const pendingRequests = Object.fromEntries(
    await Promise.all(
      Object.entries(REQUEST_TYPES).map(async ([name, type]) => {
        const ids = await ownProviderIds(req, type);
        const status = name === 'delivery' ? 'requested' : 'pending';
        const filter = { status, ...(ids ? { [type.ref]: { $in: ids } } : {}) };
        return [name, await type.Booking.countDocuments(filter)];
      })
    )
  );

  res.json({
    success: true,
    agri: {
      products: products.length,
      live: products.filter((p) => p.isActive).length,
      orders: Object.fromEntries(statusRows.map((row) => [row._id, row.count])),
      revenue: revenue[0]?.total || 0,
      revenue30d: revenue[0]?.last30 || 0,
      stockAlerts: stockAlerts.slice(0, 12),
      stockAlertCount: stockAlerts.length,
      recentOrders,
      daily: daily.map((d) => ({ date: d._id, orders: d.orders, value: d.value })),
    },
    services: {
      machinery,
      drones,
      finance,
      plants,
      'market-listings': trade,
      'dairy-products': dairy,
      labourers,
      doctors,
      'delivery-partners': drivers,
    },
    pendingRequests,
  });
});

/*
|--------------------------------------------------------------------------
| TEAM (super admin only): client accounts for the panel
|--------------------------------------------------------------------------
*/

const TEAM_FIELDS = 'fullName email phoneNumber role createdAt';

export const listTeam = handleApi('Failed to load the team', async (req, res) => {
  const items = await User.find({ role: { $in: ['admin', 'partner'] } })
    .select(TEAM_FIELDS)
    .sort({ role: 1, createdAt: 1 })
    .lean();

  res.json({ success: true, items });
});

/* POST /api/admin/team  { email, fullName, phoneNumber } */
export const addPartner = handleApi('Failed to add the partner', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const fullName = String(req.body?.fullName || '').trim().slice(0, 100);
  const phoneNumber = String(req.body?.phoneNumber || '').trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Enter a valid email address');
  if (!fullName) throw new ApiError('Enter the name buyers should see');
  if (!/^\+?[0-9\s-]{10,15}$/.test(phoneNumber)) throw new ApiError('Enter a valid phone number');

  let user = await User.findOne({ email });

  if (user?.role === 'admin') throw new ApiError('This account is already a super admin', 409);

  if (await User.exists({ phoneNumber, email: { $ne: email } })) {
    throw new ApiError('Another user already has this phone number', 409);
  }

  user = user || new User({ email, profileCompleted: true });
  user.set({ fullName, phoneNumber, role: 'partner' });
  await user.save();

  res.status(201).json({ success: true, item: user });
});

/*
 * DELETE /api/admin/team/:id  removes panel access and hides the
 * partner's listings. The account and its order history stay.
 */
export const removePartner = handleApi('Failed to remove the partner', async (req, res) => {
  const user = mongoose.isObjectIdOrHexString(req.params.id)
    ? await User.findOne({ _id: req.params.id, role: 'partner' })
    : null;

  if (!user) throw new ApiError('Partner not found', 404);

  user.role = 'user';
  await user.save();
  await hidePartnerListings(user._id);

  res.json({ success: true, deletedId: user._id });
});

export async function hidePartnerListings(userId) {
  const hide = { $set: { isActive: false } };

  await Promise.all([
    AgriProduct.updateMany({ partner: userId }, hide),
    Machinery.updateMany({ owner: userId }, hide),
    DroneService.updateMany({ owner: userId }, hide),
    FinanceProduct.updateMany({ owner: userId }, hide),
    Plant.updateMany({ 'seller.userId': userId }, hide),
    MarketListing.updateMany({ seller: userId, status: 'ACTIVE' }, { $set: { status: 'PAUSED' } }),
    DairyProduct.updateMany({ user: userId, status: 'ACTIVE' }, { $set: { status: 'PAUSED' } }),
    Labourer.updateMany({ managedBy: userId }, hide),
    Doctor.updateMany({ managedBy: userId }, hide),
    DeliveryPartner.updateMany({ managedBy: userId }, hide),
  ]);
}
