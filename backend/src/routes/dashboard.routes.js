import { Router } from 'express';
import {
  getDashboardResponseTimes,
  getDashboardStats,
  getRecentActivity,
} from '../controllers/dashboard.controller.js';
import { authenticate } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { rangeQuerySchema, recentActivityQuerySchema } from '../validators/monitor.validator.js';

const router = Router();

router.use(authenticate);

router.get('/stats', validateQuery(rangeQuerySchema), getDashboardStats);
router.get('/recent-activity', validateQuery(recentActivityQuerySchema), getRecentActivity);
router.get('/response-times', validateQuery(rangeQuerySchema), getDashboardResponseTimes);

export default router;
