import express from 'express';

import {
  createDrone,
  getAllDrones,
  getMyDrones,
  getDroneById,
  updateMyDrone,
  deactivateDrone,
  activateDrone,
  getDroneMeta,
} from '../controllers/droneController.js';

import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', authMiddleware, getAllDrones);

/* /meta and /my-drones must come before /:id */
router.get('/meta', authMiddleware, getDroneMeta);
router.get('/my-drones', authMiddleware, getMyDrones);

router.post('/', authMiddleware, createDrone);
router.put('/:id', authMiddleware, updateMyDrone);
router.delete('/:id', authMiddleware, deactivateDrone);
router.patch('/:id/activate', authMiddleware, activateDrone);

router.get('/:id', authMiddleware, getDroneById);

export default router;
