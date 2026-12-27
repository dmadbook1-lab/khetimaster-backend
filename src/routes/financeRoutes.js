import express from 'express';

import {
  createProduct,
  getAllProducts,
  getMyProducts,
  getProductById,
  updateMyProduct,
  deactivateProduct,
  activateProduct,
  getFinanceMeta,
} from '../controllers/financeController.js';

import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', authMiddleware, getAllProducts);

/* /meta and /my-products must come before /:id */
router.get('/meta', authMiddleware, getFinanceMeta);
router.get('/my-products', authMiddleware, getMyProducts);

router.post('/', authMiddleware, createProduct);
router.put('/:id', authMiddleware, updateMyProduct);
router.delete('/:id', authMiddleware, deactivateProduct);
router.patch('/:id/activate', authMiddleware, activateProduct);

router.get('/:id', authMiddleware, getProductById);

export default router;
