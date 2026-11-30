import 'dotenv/config';

import express from 'express';
import cors from 'cors';

import connectDB from './config/db.js';

import authRoutes from './routes/authRoutes.js';

import labourRoutes from './routes/labourerRoutes.js';
import labourBookingRoutes from './routes/labourBookingRoutes.js';

import machineryRoutes from './routes/machineryRoutes.js';
import machineryBookingRoutes from './routes/machineryBookingRoutes.js';

import deliveryRoutes from './routes/deliveryRoutes.js';

import doctorRoutes from './routes/doctorRoutes.js';
import doctorConsultationRoutes from './routes/doctorConsultationRoutes.js';

import articleRoutes from './routes/articleRoutes.js';
import mandiRoutes from './routes/mandiRoutes.js';
import schemeRoutes from './routes/schemeRoutes.js';
import soilTestRoutes from './routes/soilTestRoutes.js';

import nurseryRoutes from './routes/nurseryRoutes.js';
import nurseryCartRoutes from './routes/nurseryCartRoutes.js';
import nurseryOrderRoutes from './routes/nurseryOrderRoutes.js';
import farmFieldRoutes from './routes/farmField.routes.js';
import advisoryRoutes from './routes/advisory.routes.js';

import marketRoutes from './routes/marketRoutes.js';
import marketDealRoutes from './routes/marketDealRoutes.js';

import dairyRoutes from './routes/dairyRoutes.js';

import communityRoutes from './routes/communityRoutes.js';

import { aiGuruRouter, adminAiGuruRouter } from './routes/aiGuruRoutes.js';

import adminRoutes from './routes/adminRoutes.js';
import agriProductRoutes from './routes/agriProductRoutes.js';
import partnerRoutes from './routes/partnerRoutes.js';

import { startArticleRefreshJob } from './jobs/articleRefreshJob.js';
import { startAdvisoryRefreshJob } from './jobs/advisoryRefreshJob.js';
import { startSchemeTranslationJob } from './jobs/schemeTranslationJob.js';
import { startSoilTestJob } from './jobs/soilTestJob.js';

import { refreshArticles } from './services/articleService.js';

const app = express();

/*
 * Middleware
 */
app.use(cors());

// AI Guru accepts crop photos, so it gets a larger body limit than the rest
app.use('/api/ai-guru', express.json({ limit: '6mb' }));

app.use(express.json());

/*
 * Database
 */
connectDB();

/*
 * Authentication
 */
app.use('/api/auth', authRoutes);

/*
 * Labour
 */
app.use('/api/labourers', labourRoutes);

app.use('/api/labour-bookings', labourBookingRoutes);

/*
 * Machinery
 */
app.use('/api/machinery', machineryRoutes);

app.use('/api/machinery-bookings', machineryBookingRoutes);

/*
 * Delivery (drivers + shipments)
 */
app.use('/api/delivery', deliveryRoutes);

/*
 * Doctors
 */
app.use('/api/doctors', doctorRoutes);

app.use('/api/doctor-consultations', doctorConsultationRoutes);

/*
 * Agriculture Articles
 */
app.use('/api/articles', articleRoutes);

app.use('/api/mandi', mandiRoutes);

/*
 * Government schemes catalogue
 */
app.use('/api/schemes', schemeRoutes);

/*
 * Soil testing (Ekosight partner API)
 */
app.use('/api/soil-tests', soilTestRoutes);

app.use('/api/nursery', nurseryRoutes);

app.use('/api/nursery/cart', nurseryCartRoutes);

app.use('/api/nursery/orders', nurseryOrderRoutes);

app.use('/api/field', farmFieldRoutes);

/*
 * Smart farm advisory (growth stage, NPK, crop health, activities)
 */
app.use('/api/advisory', advisoryRoutes);

/*
 * Marketplace (buy / sell produce and equipment)
 */
app.use('/api/market/deals', marketDealRoutes);

app.use('/api/market', marketRoutes);

/*
 * Dairy products (seller registration, products, cart, orders)
 */
app.use('/api/dairy', dairyRoutes);

/*
 * Community (feed posts, reels, comments, follows, profiles)
 */
app.use('/api/community', communityRoutes);

/*
 * AI Guru assistant (chat + history) and its admin-panel APIs
 */
app.use('/api/ai-guru', aiGuruRouter);

app.use('/api/admin/ai-guru', adminAiGuruRouter);

/*
 * Admin panel (users, farms, bookings, marketplace, community, ...)
 */
app.use('/api/admin', adminRoutes);

/*
 * Agri products shop (cart + cash-on-delivery orders)
 */
app.use('/api/agri-products', agriProductRoutes);

/*
 * Partner workspace: the client's own listings, stock and orders
 */
app.use('/api/partner', partnerRoutes);

/*
 * Health Check
 */
app.get('/api/health', (req, res) =>
  res.status(200).json({
    success: true,
    message: 'KhetiMaster API is running',
  })
);

/*
 * Root Route
 */
app.get('/', (req, res) =>
  res.json({
    success: true,
    message: 'Welcome to KhetiMaster API',
  })
);

/*
 * Server
 */
const PORT = process.env.PORT || 5000;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`KhetiMaster server running on port ${PORT}`);

  /*
   * Start automatic article refresh.
   *
   * Articles will be refreshed according
   * to ARTICLE_REFRESH_MINUTES in .env
   * (30 minutes by default).
   */
  startArticleRefreshJob();

  /*
   * Daily smart-advisory refresh for every farm.
   */
  startAdvisoryRefreshJob();
  startSchemeTranslationJob();
  startSoilTestJob();

  /*
   * Initial article refresh.
   *
   * Without this, a fresh MongoDB database
   * would remain empty until the first
   * scheduled 30-minute refresh.
   *
   * Wait 3 seconds so that MongoDB connection
   * has time to establish.
   */
  setTimeout(async () => {
    try {
      console.log('Initial article refresh started...');

      const result = await refreshArticles();

      console.log('Initial article refresh completed:', result);
    } catch (error) {
      console.error('Initial article refresh failed:', error);
    }
  }, 3000);
});
