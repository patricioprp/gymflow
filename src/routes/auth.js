import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import prisma from '../db.js';
import { auth } from '../middlewares/auth.js';

const router = Router();

// Costo de bcrypt: cada +1 duplica el tiempo de hasheo. 10 tarda ~70ms, suficiente
// para frenar la fuerza bruta sin hacer lento el login.
const BCRYPT_ROUNDS = 10;

// Chequeo de forma básica (algo@algo.algo). No prueba que el email exista: eso
// solo se sabe mandando un mail de confirmación.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// El hash nunca sale de la API, ni siquiera en las respuestas del propio usuario:
// con el hash se puede intentar adivinar la contraseña offline.
function toPublicUser(user) {
  const { passwordHash, ...publicUser } = user;
  return publicUser;
}

// POST /auth/register
router.post('/register', async (req, res) => {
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

    const user = await prisma.user.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        passwordHash,
        // El rol se fija acá y no se lee del body: si no, cualquiera podría
        // registrarse mandando "role": "ADMIN". Los COACH/ADMIN se crean por otra vía.
        role: 'STUDENT',
      },
    });

    res.status(201).json(toPublicUser(user));
  } catch (error) {
    // Igual que en ejercicios: no consultamos antes si existe, dejamos que el
    // índice único decida (evita la carrera entre dos registros simultáneos).
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Email already registered' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body ?? {};

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    // Misma respuesta para "no existe" y "contraseña incorrecta": si fueran
    // distintas, un atacante podría averiguar qué emails están registrados.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // sub (subject) es el claim estándar para "de quién es este token". El rol va
    // adentro para que el middleware autorice sin consultar la base en cada request.
    const token = jwt.sign({ role: user.role }, process.env.JWT_SECRET, {
      subject: user.id,
      algorithm: 'HS256',
      expiresIn: '7d',
    });

    res.status(200).json({ token, user: toPublicUser(user) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /auth/me
router.get('/me', auth, async (req, res) => {
  try {
    // Buscamos en la base en vez de devolver el payload del token: así los datos
    // están actualizados (nombre, rol) aunque hayan cambiado después del login.
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });

    // El token puede seguir siendo válido aunque el usuario se haya borrado.
    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    res.status(200).json(toPublicUser(user));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
