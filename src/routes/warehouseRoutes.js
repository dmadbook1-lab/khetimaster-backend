import express from 'express';

import {
  listWarehouses,
  createWarehouse,
  updateWarehouse,
  deleteWarehouse,
} from '../controllers/warehouseController.js';

import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', authMiddleware, listWarehouses);
router.post('/', authMiddleware, createWarehouse);
router.put('/:id', authMiddleware, updateWarehouse);
router.delete('/:id', authMiddleware, deleteWarehouse);

export default router;
