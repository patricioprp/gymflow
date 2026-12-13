import { Router } from 'express';
import bcrypt from 'bcrypt';
import prisma from '../db.js';
import { auth, requireRole } from '../middlewares/auth.js';

const router = Router();

// Este router se monta en /admin, así que router.use solo afecta a URLs de /admin:
// todo lo que cuelgue de acá exige estar logueado y ser ADMIN.
router.use(auth, requireRole('ADMIN'));

// Mismos valores que en el registro (src/routes/auth.js).
const BCRYPT_ROUNDS = 10;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /admin/coaches
router.post('/coaches', async (req, res) => {
  try {
    const { name, email, password } = req.body ?? {};

    if (typeof name !== 'string' || name.trim() === '') {
      return res.status(400).json({ error: 'name is required and must be a non-empty string' });
    }
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ error: 'email must be a valid email address' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'password must be at least 8 characters long' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const coach = await prisma.user.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        passwordHash,
        // Esta es la "otra vía" para crear profesores que mencionaba el registro:
        // el rol lo fija el servidor y solo un admin llega hasta acá.
        role: 'COACH',
      },
      // omit le pide a Prisma que no traiga esa columna: el hash no sale de la base.
      omit: { passwordHash: true },
    });

    res.status(201).json(coach);
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Email already registered' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
