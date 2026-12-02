import { Router } from 'express';

const router = Router();

// Lo usan balanceadores y monitores de uptime para saber si el proceso está vivo.
// uptime ayuda a detectar reinicios en loop: si vuelve a cero seguido, algo crashea.
router.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

export default router;
