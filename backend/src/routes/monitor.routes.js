import { Router } from 'express';
import {
  createMonitor,
  deleteMonitor,
  getMonitor,
  getMonitorLogs,
  getMonitorStats,
  listMonitors,
  pingMonitor,
  toggleMonitor,
  updateMonitor,
} from '../controllers/monitor.controller.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  createMonitorSchema,
  logsQuerySchema,
  rangeQuerySchema,
  toggleMonitorSchema,
  updateMonitorSchema,
} from '../validators/monitor.validator.js';

const router = Router();

router.use(authenticate);

router.get('/', listMonitors);
router.post('/', validateBody(createMonitorSchema), createMonitor);
router.get('/:id', getMonitor);
router.put('/:id', validateBody(updateMonitorSchema), updateMonitor);
router.post('/:id/ping', pingMonitor);
router.delete('/:id', deleteMonitor);
router.patch('/:id/toggle', validateBody(toggleMonitorSchema), toggleMonitor);
router.get('/:id/logs', validateQuery(logsQuerySchema), getMonitorLogs);
router.get('/:id/stats', validateQuery(rangeQuerySchema), getMonitorStats);

export default router;
