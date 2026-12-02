import { Router } from 'express';

const router = Router();

// Used by load balancers / uptime monitors to know the process is alive.
// uptime helps spot crash loops: a value that keeps resetting means restarts.
router.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

export default router;
