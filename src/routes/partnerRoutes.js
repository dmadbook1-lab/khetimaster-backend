import express from 'express';

import authMiddleware from '../middleware/authMiddleware.js';
import requireRole from '../middleware/roleMiddleware.js';

import * as agri from '../controllers/partnerAgriController.js';
import * as services from '../controllers/partnerServicesController.js';
import { listRequests, actOnRequest } from '../controllers/partnerRequestsController.js';
import { getPartnerDashboard } from '../controllers/partnerController.js';
import {
  getSellerOrders,
  updateSellerOrderStatus,
} from '../controllers/nurseryOrderController.js';
import {
  getMyDeals,
  counterDeal,
  acceptDeal,
  rejectDeal,
  cancelDeal,
  completeDeal,
} from '../controllers/marketDealController.js';
import {
  getMySellerProfile,
  registerSeller,
  updateMySellerProfile,
  setAvailability,
} from '../controllers/dairySellerController.js';
import { listOrders, updateOrderStatus } from '../controllers/dairyOrderController.js';

/*
|--------------------------------------------------------------------------
| PARTNER WORKSPACE  (/api/partner)
|--------------------------------------------------------------------------
|
| For the KhetiMaster client ('partner'), limited to their own listings,
| orders and booking requests. The super admin ('admin') can use it too.
|
| Users, farms, AI Guru, community and everything else under /api/admin
| stay super admin only.
|
*/

const router = express.Router();

router.use(authMiddleware, requireRole('admin', 'partner'));

router.get('/dashboard', getPartnerDashboard);

/* Agri products */
router.get('/agri/meta', agri.getAgriMeta);
router.get('/agri/products', agri.listAgriProducts);
router.post('/agri/products', agri.createAgriProduct);
router.get('/agri/products/:id', agri.getAgriProduct);
router.patch('/agri/products/:id', agri.updateAgriProduct);
router.delete('/agri/products/:id', agri.deleteAgriProduct);
router.post('/agri/products/:id/stock', agri.adjustStock);
router.get('/agri/products/:id/stock', agri.getStockHistory);
router.get('/agri/orders', agri.listAgriOrders);
router.patch('/agri/orders/:id/status', agri.updateAgriOrderStatus);

/* Service listings */
router.get('/services/:service/meta', services.getServiceMeta);
router.get('/services/:service', services.listServiceItems);
router.post('/services/:service', services.createServiceItem);
router.put('/services/:service/:id', services.updateServiceItem);
router.patch('/services/:service/:id/status', services.setServiceItemStatus);
router.delete('/services/:service/:id', services.deleteServiceItem);

/* Booking requests: machinery, labour, doctor, delivery */
router.get('/requests/:type', listRequests);
router.patch('/requests/:type/:id/:action', actOnRequest);

/* This account's own nursery orders, trade deals and dairy shop */
router.get('/nursery-orders', getSellerOrders);
router.patch('/nursery-orders/:id/status', updateSellerOrderStatus);

const selling = (req, res, next) => {
  // Express 5 query is read-only, so replace the property
  Object.defineProperty(req, 'query', { value: { ...req.query, role: 'selling' } });
  next();
};

router.get('/deals', selling, getMyDeals);
router.patch('/deals/:id/counter', counterDeal);
router.patch('/deals/:id/accept', acceptDeal);
router.patch('/deals/:id/reject', rejectDeal);
router.patch('/deals/:id/cancel', cancelDeal);
router.patch('/deals/:id/complete', completeDeal);

router.get('/dairy-shop', getMySellerProfile);
router.post('/dairy-shop', registerSeller);
router.put('/dairy-shop', updateMySellerProfile);
router.patch('/dairy-shop/availability', setAvailability);

router.get('/dairy-orders', selling, listOrders);
router.patch('/dairy-orders/:id/status', updateOrderStatus);

export default router;
