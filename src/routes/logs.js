import { Router } from 'express';
import prisma from '../db.js';
import { auth, requireRole } from '../middlewares/auth.js';

const router = Router();

// Montado en la raíz porque tiene rutas de /sheet-items y de /students: auth va en cada
// ruta (mismo motivo que en students.js y sheets.js).

// Copiadas de sheets.js (TD-35): todavía no hay un módulo compartido de validación.
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const MAX_NOTES_LENGTH = 500;

// Igual que en sheets.js: "2026-12-13" → Date a las 00:00 UTC, o null si no es válida.
function parseDate(value) {
  if (typeof value !== 'string' || !DATE_REGEX.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return null;
  }
  return date;
}

// Pertenencia de los datos de un alumno: él mismo, su profesor o un admin. Devuelve true
// si puede verlos. Es la misma regla que en sheets.js y students.js, otra copia más (TD-23).
async function canSeeStudent(user, studentId) {
  if (user.role === 'ADMIN') {
    return true;
  }
  if (user.role === 'STUDENT') {
    return user.id === studentId;
  }
  const profile = await prisma.studentProfile.findUnique({ where: { userId: studentId } });
  return profile?.coachId === user.id;
}

// POST /sheet-items/:id/logs   body: { setNumber, reps, weightKg?, rpe, notes? }
router.post('/sheet-items/:id/logs', auth, requireRole('STUDENT'), async (req, res) => {
  try {
    const { id } = req.params;
    const { setNumber, reps, weightKg, rpe, notes } = req.body ?? {};

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Sheet item not found' });
    }

    if (!Number.isInteger(setNumber) || setNumber < 1 || setNumber > 20) {
      return res.status(400).json({ error: 'setNumber must be an integer between 1 and 20' });
    }
    if (!Number.isInteger(reps) || reps < 1 || reps > 100) {
      return res.status(400).json({ error: 'reps must be an integer greater than 0 (max 100)' });
    }
    // Opcional: sin peso es un ejercicio con el peso del cuerpo. 0 es válido (barra vacía
    // descontada, máquina sin placas); negativo no.
    if (
      weightKg !== undefined &&
      weightKg !== null &&
      (typeof weightKg !== 'number' || !Number.isFinite(weightKg) || weightKg < 0 || weightKg > 9999.99)
    ) {
      return res
        .status(400)
        .json({ error: 'weightKg must be a number greater than or equal to 0 (max 9999.99), or null' });
    }
    // Entero: la escala de RPE que usamos va de a un punto. 7.5 o "8" son 400.
    if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) {
      return res.status(400).json({ error: 'rpe must be an integer between 1 and 10' });
    }
    if (notes !== undefined && notes !== null && typeof notes !== 'string') {
      return res.status(400).json({ error: 'notes must be a string or null' });
    }
    if (typeof notes === 'string' && notes.trim().length > MAX_NOTES_LENGTH) {
      return res
        .status(400)
        .json({ error: `notes must be at most ${MAX_NOTES_LENGTH} characters` });
    }

    // Traemos la planilla del ítem: de ahí salen el dueño, el estado y la fecha.
    const item = await prisma.sheetItem.findUnique({
      where: { id },
      include: { sheet: { select: { studentId: true, status: true, date: true } } },
    });

    if (!item) {
      return res.status(404).json({ error: 'Sheet item not found' });
    }
    // El dueño sale de la base, no del body: un alumno no puede cargar series a otro.
    if (item.sheet.studentId !== req.user.id) {
      return res.status(403).json({ error: 'You can only log sets in your own sheets' });
    }
    // Solo se entrena lo que el profesor ya aprobó: un DRAFT todavía puede cambiar.
    if (item.sheet.status !== 'APPROVED') {
      return res.status(409).json({
        error: `Sets can only be logged in APPROVED sheets (current status: ${item.sheet.status})`,
      });
    }
    // La columna es DATE y la guardamos a las 00:00 UTC; comparamos contra "hoy" en UTC
    // con el mismo formato. Ojo con la zona horaria (TD-38).
    const today = new Date(new Date().toISOString().slice(0, 10));
    if (item.sheet.date > today) {
      return res.status(409).json({ error: 'Cannot log sets for a future sheet' });
    }

    const log = await prisma.exerciseLog.create({
      data: {
        sheetItemId: id,
        setNumber,
        reps,
        weightKg: weightKg ?? null,
        rpe,
        notes: notes?.trim() || null,
      },
    });

    res.status(201).json(log);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /students/:id/logs?exerciseId=&from=YYYY-MM-DD&to=YYYY-MM-DD   (filtros opcionales)
router.get('/students/:id/logs', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { exerciseId } = req.query;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Student not found' });
    }
    if (exerciseId !== undefined && (typeof exerciseId !== 'string' || !UUID_REGEX.test(exerciseId))) {
      return res.status(400).json({ error: 'exerciseId must be a valid id' });
    }

    // from y to filtran por la fecha de la planilla (el día de entrenamiento), no por la
    // hora exacta del registro: "lo que entrené en noviembre" es por día.
    const from = req.query.from === undefined ? undefined : parseDate(req.query.from);
    const to = req.query.to === undefined ? undefined : parseDate(req.query.to);
    if (from === null || to === null) {
      return res.status(400).json({ error: 'from and to must be dates in YYYY-MM-DD format' });
    }
    if (from && to && from > to) {
      return res.status(400).json({ error: 'from must be before or equal to to' });
    }

    if (!(await canSeeStudent(req.user, id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Filtro sobre relaciones: Prisma lo traduce a joins/subconsultas. Un undefined dentro
    // del where se ignora, así cada filtro solo aplica si vino en la query.
    const logs = await prisma.exerciseLog.findMany({
      where: {
        sheetItem: {
          exerciseId,
          sheet: { studentId: id, date: { gte: from, lte: to } },
        },
      },
      include: {
        sheetItem: {
          select: {
            targetRpe: true,
            exercise: { select: { id: true, name: true } },
            sheet: { select: { id: true, date: true } },
          },
        },
      },
      orderBy: [{ loggedAt: 'asc' }, { setNumber: 'asc' }],
    });

    res.status(200).json(logs);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /students/:id/rpe-summary
router.get('/students/:id/rpe-summary', auth, async (req, res) => {
  try {
    const { id } = req.params;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Student not found' });
    }
    if (!(await canSeeStudent(req.user, id))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // DEUDA A PROPÓSITO (TD-36, TD-37): patrón N+1. Una consulta para saber qué ejercicios
    // registró el alumno (la "1") y después otra por cada ejercicio (las "N"), una detrás
    // de otra por el await dentro del for. Con 20 ejercicios son 21 viajes a la base para
    // algo que un solo GROUP BY resuelve.
    const exercises = await prisma.exercise.findMany({
      where: { sheetItems: { some: { sheet: { studentId: id }, logs: { some: {} } } } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    const summary = [];

    for (const exercise of exercises) {
      const logs = await prisma.exerciseLog.findMany({
        where: { sheetItem: { exerciseId: exercise.id, sheet: { studentId: id } } },
        select: { rpe: true, sheetItem: { select: { sheetId: true } } },
      });

      // El promedio se calcula en Node: traemos todas las filas para quedarnos con un número.
      const totalRpe = logs.reduce((sum, log) => sum + log.rpe, 0);
      // Una sesión = una planilla (un día de entrenamiento), no una serie.
      const sessions = new Set(logs.map((log) => log.sheetItem.sheetId)).size;

      summary.push({
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        sessions,
        sets: logs.length,
        // Un decimal alcanza: el RPE se registra de a un punto.
        averageRpe: Math.round((totalRpe / logs.length) * 10) / 10,
      });
    }

    res.status(200).json(summary);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
