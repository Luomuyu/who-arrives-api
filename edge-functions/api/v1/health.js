// GET /api/v1/health
import { handleHealthRequest } from '../../../src/routes/health.js';

export function onRequest(context) {
  return handleHealthRequest(context);
}
