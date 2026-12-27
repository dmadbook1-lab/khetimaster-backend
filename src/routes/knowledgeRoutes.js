import express from 'express';

import { todaysKnowledge } from '../controllers/knowledgeController.js';

const router = express.Router();

// Public: GET /api/knowledge/today?lang=mr
router.get('/today', todaysKnowledge);

export default router;
