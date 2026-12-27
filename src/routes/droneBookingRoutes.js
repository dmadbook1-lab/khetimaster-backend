import express from 'express';

import {
  createDroneBooking,
  quoteDroneBooking,
  getMyDroneBookings,
  getDroneRequests,
  getDroneBookingById,
  cancelDroneBooking,
  acceptDroneBooking,
  rejectDroneBooking,
  completeDroneBooking,
  reviewDroneBooking,
} from '../controllers/droneBookingController.js';

import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

/* Farmer */
router.post('/', authMiddleware, createDroneBooking);
router.post('/quote', authMiddleware, quoteDroneBooking);
router.get('/my-bookings', authMiddleware, getMyDroneBookings);

/* Drone operator */
router.get('/requests', authMiddleware, getDroneRequests);

/* Single booking */
router.get('/:id', authMiddleware, getDroneBookingById);

router.patch('/:id/cancel', authMiddleware, cancelDroneBooking);
router.patch('/:id/accept', authMiddleware, acceptDroneBooking);
router.patch('/:id/reject', authMiddleware, rejectDroneBooking);
router.patch('/:id/complete', authMiddleware, completeDroneBooking);
router.post('/:id/review', authMiddleware, reviewDroneBooking);

export default router;
