import express from 'express';

import {
  quoteApplication,
  createApplication,
  getMyApplications,
  getProviderRequests,
  getApplicationById,
  reviewApplication,
  approveApplication,
  rejectApplication,
  completeApplication,
  withdrawApplication,
} from '../controllers/financeApplicationController.js';

import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

/* Applicant */
router.post('/', authMiddleware, createApplication);
router.post('/quote', authMiddleware, quoteApplication);
router.get('/my-applications', authMiddleware, getMyApplications);

/* Provider */
router.get('/requests', authMiddleware, getProviderRequests);

router.get('/:id', authMiddleware, getApplicationById);

router.patch('/:id/withdraw', authMiddleware, withdrawApplication);
router.patch('/:id/review', authMiddleware, reviewApplication);
router.patch('/:id/approve', authMiddleware, approveApplication);
router.patch('/:id/reject', authMiddleware, rejectApplication);
router.patch('/:id/complete', authMiddleware, completeApplication);

export default router;
