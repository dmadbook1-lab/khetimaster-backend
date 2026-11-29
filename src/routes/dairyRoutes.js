import express from 'express';

import {
  getDairyMeta,
  getMySellerProfile,
  registerSeller,
  updateMySellerProfile,
  setAvailability,
  getShop,
} from '../controllers/dairySellerController.js';
import {
  browseProducts,
  getProduct,
  getMyProducts,
  createProduct,
  updateProduct,
  deleteProduct,
} from '../controllers/dairyProductController.js';
import {
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  clearCart,
} from '../controllers/dairyCartController.js';
import {
  createOrders,
  listOrders,
  getOrder,
  updateOrderStatus,
  cancelOrder,
  reviewOrder,
} from '../controllers/dairyOrderController.js';

import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(authMiddleware);

router.get('/meta', getDairyMeta);

/* SELLER */
router.get('/seller/me', getMySellerProfile);
router.post('/seller', registerSeller);
router.put('/seller/me', updateMySellerProfile);
router.patch('/seller/me/availability', setAvailability);
router.get('/sellers/:id', getShop);

/* PRODUCTS  (/products/mine must come before /products/:id) */
router.get('/products', browseProducts);
router.get('/products/mine', getMyProducts);
router.post('/products', createProduct);
router.get('/products/:id', getProduct);
router.put('/products/:id', updateProduct);
router.delete('/products/:id', deleteProduct);

/* CART */
router.get('/cart', getCart);
router.post('/cart', addToCart);
router.delete('/cart', clearCart);
router.put('/cart/:productId', updateCartItem);
router.delete('/cart/:productId', removeCartItem);

/* ORDERS */
router.post('/orders', createOrders);
router.get('/orders', listOrders);
router.get('/orders/:id', getOrder);
router.patch('/orders/:id/status', updateOrderStatus);
router.put('/orders/:id/cancel', cancelOrder);
router.post('/orders/:id/review', reviewOrder);

export default router;
