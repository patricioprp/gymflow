import { Router } from 'express';
import prisma from '../db.js';
import { auth, requireRole } from '../middlewares/auth.js';

const router = Router();

// Todas las rutas de ejercicios requieren estar logueado. Con router.use no hay que
// acordarse de agregar auth en cada ruta nueva: si se olvida, queda pública.
router.use(auth);

// Leer el catálogo lo puede hacer cualquier usuario; modificarlo, solo el staff.
const staffOnly = requireRole('COACH', 'ADMIN');

const MUSCLE_GROUPS = ['legs', 'chest', 'back', 'shoulders', 'arms', 'core', 'full_body'];

// Formato de un UUID. Lo chequeamos antes de ir a la base porque la columna es de
// tipo UUID: Postgres rechaza un id mal formado con un error, y eso no es un 500
// sino un "no existe" desde el punto de vista del cliente.
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /exercises?muscleGroup=legs
router.get('/', async (req, res) => {
  try {
    const { muscleGroup } = req.query;

    if (muscleGroup !== undefined && !MUSCLE_GROUPS.includes(muscleGroup)) {
      return res
        .status(400)
        .json({ error: `muscleGroup must be one of: ${MUSCLE_GROUPS.join(', ')}` });
    }

    const exercises = await prisma.exercise.findMany({
      // Si muscleGroup es undefined, Prisma ignora la condición y trae todos.
      where: { muscleGroup },
      orderBy: { name: 'asc' },
    });

    res.status(200).json(exercises);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /exercises/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Exercise not found' });
    }

    const exercise = await prisma.exercise.findUnique({ where: { id } });

    if (!exercise) {
      return res.status(404).json({ error: 'Exercise not found' });
    }

    res.status(200).json(exercise);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /exercises
router.post('/', staffOnly, async (req, res) => {
  try {
    // Sin body (o sin Content-Type JSON) req.body es undefined; así no explota el destructuring.
    const { name, muscleGroup, equipment } = req.body ?? {};

    if (typeof name !== 'string' || name.trim() === '') {
      return res.status(400).json({ error: 'name is required and must be a non-empty string' });
    }
    if (!MUSCLE_GROUPS.includes(muscleGroup)) {
      return res
        .status(400)
        .json({ error: `muscleGroup must be one of: ${MUSCLE_GROUPS.join(', ')}` });
    }
    if (equipment !== undefined && equipment !== null && typeof equipment !== 'string') {
      return res.status(400).json({ error: 'equipment must be a string or null' });
    }

    const exercise = await prisma.exercise.create({
      data: { name: name.trim(), muscleGroup, equipment: equipment?.trim() || null },
    });

    res.status(201).json(exercise);
  } catch (error) {
    // No consultamos antes si el nombre existe: entre ese SELECT y el INSERT otro
    // request podría crear el mismo nombre. Dejamos que el índice único de Postgres
    // decida y traducimos su error. P2002 = "unique constraint failed".
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'An exercise with that name already exists' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /exercises/:id — actualización parcial: solo cambia los campos que vienen.
router.patch('/:id', staffOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, muscleGroup, equipment } = req.body ?? {};

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Exercise not found' });
    }

    if (name === undefined && muscleGroup === undefined && equipment === undefined) {
      return res
        .status(400)
        .json({ error: 'At least one of name, muscleGroup or equipment is required' });
    }
    if (name !== undefined && (typeof name !== 'string' || name.trim() === '')) {
      return res.status(400).json({ error: 'name must be a non-empty string' });
    }
    if (muscleGroup !== undefined && !MUSCLE_GROUPS.includes(muscleGroup)) {
      return res
        .status(400)
        .json({ error: `muscleGroup must be one of: ${MUSCLE_GROUPS.join(', ')}` });
    }
    if (equipment !== undefined && equipment !== null && typeof equipment !== 'string') {
      return res.status(400).json({ error: 'equipment must be a string or null' });
    }

    const data = {};
    if (name !== undefined) data.name = name.trim();
    if (muscleGroup !== undefined) data.muscleGroup = muscleGroup;
    // null es válido: permite borrarle el equipamiento a un ejercicio.
    if (equipment !== undefined) data.equipment = equipment?.trim() || null;

    const exercise = await prisma.exercise.update({ where: { id }, data });

    res.status(200).json(exercise);
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'An exercise with that name already exists' });
    }
    // P2025 = "record not found": update no devuelve null, lanza este error.
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Exercise not found' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /exercises/:id
router.delete('/:id', staffOnly, async (req, res) => {
  try {
    const { id } = req.params;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Exercise not found' });
    }

    await prisma.exercise.delete({ where: { id } });

    // 204 = éxito sin cuerpo: no hay nada útil que devolver de algo que ya no existe.
    res.status(204).end();
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Exercise not found' });
    }
    // P2003 = lo frena una foreign key: el ejercicio aparece en alguna planilla y la
    // relación es Restrict para no perder la historia de lo que entrenó el alumno.
    if (error.code === 'P2003') {
      return res.status(409).json({ error: 'Exercise is used in training sheets' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
