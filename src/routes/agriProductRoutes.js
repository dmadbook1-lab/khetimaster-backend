import express from 'express';

import {
  getMeta,
  listProducts,
  getProduct,
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  clearCart,
  placeOrder,
  getMyOrders,
  getOrder,
  cancelOrder,
  reviewItem,
} from '../controllers/agriShopController.js';
import authMiddleware from '../middleware/authMiddleware.js';

/*
 * Agri products shop (cash on delivery). Mounted at /api/agri-products.
 */
const router = express.Router();

router.use(authMiddleware);

router.get('/meta', getMeta);
router.get('/products', listProducts);
router.get('/products/:id', getProduct);

router.get('/cart', getCart);
router.post('/cart', addToCart);
router.delete('/cart', clearCart);
router.put('/cart/:itemId', updateCartItem);
router.delete('/cart/:itemId', removeCartItem);

router.post('/orders', placeOrder);
router.get('/orders', getMyOrders);
router.get('/orders/:id', getOrder);
router.put('/orders/:id/cancel', cancelOrder);
router.post('/orders/:id/items/:itemId/review', reviewItem);

export default router;
