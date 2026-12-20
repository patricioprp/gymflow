import { Router } from 'express';
import prisma from '../db.js';
import { auth, requireRole } from '../middlewares/auth.js';
import { generateSheet } from '../utils/generateSheet.js';

const router = Router();

// Igual que el de alumnos, este router se monta en la raíz (tiene rutas de /sheets y de
// /students/:id/sheets), así que auth va en cada ruta y no con router.use(auth).

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Más de esto en un día no es una planilla real; el tope evita bodies gigantes.
const MAX_ITEMS = 15;
const MAX_REASON_LENGTH = 500;

// Qué se devuelve con cada planilla: los ítems en orden y el nombre de cada ejercicio
// (el id solo no le sirve al alumno para saber qué hacer).
const SHEET_INCLUDE = {
  items: {
    orderBy: { order: 'asc' },
    include: { exercise: { select: { id: true, name: true } } },
  },
};

// Convierte "2026-12-13" en un Date a las 00:00 UTC, o devuelve null si no es válida.
// La regex sola acepta "2026-02-31"; JS la "corrige" a 3 de marzo, así que comparamos
// ida y vuelta para descartar fechas que no existen. Todo en UTC porque la columna es
// DATE (sin zona horaria): con hora local, en Argentina (UTC-3) se correría un día.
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

// Valida los ítems que manda el profesor (al crear o al aprobar con cambios).
// Devuelve el mensaje de error, o null si están bien.
function validateItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) {
    return `items must be an array with 1 to ${MAX_ITEMS} elements`;
  }

  for (const [index, item] of items.entries()) {
    // El índice en el mensaje le dice al cliente cuál de todos está mal.
    const prefix = `items[${index}]`;

    if (typeof item !== 'object' || item === null) {
      return `${prefix} must be an object`;
    }
    if (typeof item.exerciseId !== 'string' || !UUID_REGEX.test(item.exerciseId)) {
      return `${prefix}.exerciseId must be a valid id`;
    }
    if (!Number.isInteger(item.sets) || item.sets < 1 || item.sets > 20) {
      return `${prefix}.sets must be an integer between 1 and 20`;
    }
    if (!Number.isInteger(item.reps) || item.reps < 1 || item.reps > 100) {
      return `${prefix}.reps must be an integer between 1 and 100`;
    }
    // Sin peso es válido: dominadas, flexiones y otros ejercicios con el peso del cuerpo.
    if (
      item.weightKg !== undefined &&
      item.weightKg !== null &&
      (typeof item.weightKg !== 'number' || item.weightKg < 0 || item.weightKg > 9999.99)
    ) {
      return `${prefix}.weightKg must be a number between 0 and 9999.99, or null`;
    }
    if (!Number.isInteger(item.targetRpe) || item.targetRpe < 1 || item.targetRpe > 10) {
      return `${prefix}.targetRpe must be an integer between 1 and 10`;
    }
  }

  return null;
}

// La FK frenaría un exerciseId inexistente, pero con un error P2003 que terminaría en
// 500. Preguntamos antes para poder responder un 400 claro.
async function findMissingExerciseId(items) {
  const ids = [...new Set(items.map((item) => item.exerciseId))];
  const found = await prisma.exercise.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const foundIds = found.map((exercise) => exercise.id);
  return ids.find((id) => !foundIds.includes(id)) ?? null;
}

// Pasa los ítems del body al formato de la tabla. El orden lo pone el servidor según la
// posición en el array: así nunca hay dos ítems con el mismo order. El mismo exerciseId puede
// venir dos veces a propósito (dos bloques con distinto peso), y el array dice cuál va primero.
function toItemRows(items) {
  return items.map((item, index) => ({
    exerciseId: item.exerciseId,
    order: index + 1,
    sets: item.sets,
    reps: item.reps,
    weightKg: item.weightKg ?? null,
    targetRpe: item.targetRpe,
  }));
}

// Trae la planilla junto con el profesor actual de su alumno, que es quien puede operarla.
function findSheetWithCoach(id) {
  return prisma.dailySheet.findUnique({
    where: { id },
    include: { student: { select: { studentProfile: { select: { coachId: true } } } } },
  });
}

// POST /sheets   body: { studentId, date: "YYYY-MM-DD", items: [...] }
router.post('/sheets', auth, requireRole('COACH'), async (req, res) => {
  try {
    const { studentId, date, items } = req.body ?? {};

    if (typeof studentId !== 'string' || !UUID_REGEX.test(studentId)) {
      return res.status(400).json({ error: 'studentId must be a valid id' });
    }
    const sheetDate = parseDate(date);
    if (!sheetDate) {
      return res.status(400).json({ error: 'date must be a valid date in YYYY-MM-DD format' });
    }
    const itemsError = validateItems(items);
    if (itemsError) {
      return res.status(400).json({ error: itemsError });
    }

    // Solo para alumnos propios. Si el alumno no existe o no tiene perfil también es
    // 403, igual que en GET /students/:id/profile: no revelamos qué ids existen.
    const profile = await prisma.studentProfile.findUnique({ where: { userId: studentId } });
    if (profile?.coachId !== req.user.id) {
      return res.status(403).json({ error: 'You can only create sheets for your own students' });
    }

    const missingExerciseId = await findMissingExerciseId(items);
    if (missingExerciseId) {
      return res.status(400).json({ error: `Exercise ${missingExerciseId} does not exist` });
    }

    // Create anidado: Prisma inserta la planilla y sus ítems en una sola operación
    // (y en una transacción), así nunca queda una planilla a medio crear.
    const sheet = await prisma.dailySheet.create({
      data: {
        studentId,
        date: sheetDate,
        status: 'DRAFT',
        source: 'COACH',
        items: { create: toItemRows(items) },
      },
      include: SHEET_INCLUDE,
    });

    res.status(201).json(sheet);
  } catch (error) {
    // No chequeamos antes si ya hay planilla ese día: entre el chequeo y el insert podría
    // colarse otra. El índice único (studentId, date) es el que decide, y avisa con P2002.
    if (error.code === 'P2002') {
      return res
        .status(409)
        .json({ error: 'A sheet already exists for this student on this date' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /sheets/:id/submit
router.post('/sheets/:id/submit', auth, requireRole('COACH'), async (req, res) => {
  try {
    const { id } = req.params;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Sheet not found' });
    }

    const sheet = await findSheetWithCoach(id);
    if (!sheet) {
      return res.status(404).json({ error: 'Sheet not found' });
    }
    if (sheet.student.studentProfile?.coachId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // 409: el pedido está bien formado, pero choca con el estado actual de la planilla.
    if (sheet.status !== 'DRAFT') {
      return res.status(409).json({
        error: `Only DRAFT sheets can be submitted for review (current status: ${sheet.status})`,
      });
    }

    const updated = await prisma.dailySheet.update({
      where: { id },
      data: { status: 'PENDING_REVIEW' },
      include: SHEET_INCLUDE,
    });

    res.status(200).json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /sheets/:id/approve   body opcional: { items: [...] } si el profesor la modificó
router.post('/sheets/:id/approve', auth, requireRole('COACH'), async (req, res) => {
  try {
    const { id } = req.params;
    const { items } = req.body ?? {};

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Sheet not found' });
    }

    // undefined = "la apruebo como está". Cualquier otra cosa son cambios y se validan.
    const hasChanges = items !== undefined;
    if (hasChanges) {
      const itemsError = validateItems(items);
      if (itemsError) {
        return res.status(400).json({ error: itemsError });
      }
    }

    const sheet = await findSheetWithCoach(id);
    if (!sheet) {
      return res.status(404).json({ error: 'Sheet not found' });
    }
    if (sheet.student.studentProfile?.coachId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (sheet.status !== 'PENDING_REVIEW') {
      return res.status(409).json({
        error: `Only sheets pending review can be approved (current status: ${sheet.status})`,
      });
    }

    if (hasChanges) {
      const missingExerciseId = await findMissingExerciseId(items);
      if (missingExerciseId) {
        return res.status(400).json({ error: `Exercise ${missingExerciseId} does not exist` });
      }

      // DEUDA A PROPÓSITO (TD-28): son operaciones separadas, sin transacción. Si el
      // proceso se cae después del deleteMany, la planilla queda sin ítems.
      await prisma.sheetItem.deleteMany({ where: { sheetId: id } });
      await prisma.sheetItem.createMany({
        data: toItemRows(items).map((row) => ({ ...row, sheetId: id })),
      });
    }

    // DEUDA (TD-29): el status lo leímos más arriba y acá escribimos sin volver a
    // chequearlo. Si llegan dos aprobaciones juntas, las dos pasan el if y gana la última.
    const updated = await prisma.dailySheet.update({
      where: { id },
      data: {
        status: 'APPROVED',
        approvedWithoutChanges: !hasChanges,
        reviewedById: req.user.id,
        reviewedAt: new Date(),
      },
      include: SHEET_INCLUDE,
    });

    res.status(200).json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /sheets/:id/reject   body: { reason }
router.post('/sheets/:id/reject', auth, requireRole('COACH'), async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body ?? {};

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Sheet not found' });
    }
    // El motivo es obligatorio: un rechazo sin explicación no le sirve a nadie para corregir.
    if (typeof reason !== 'string' || reason.trim() === '') {
      return res.status(400).json({ error: 'reason is required and must be a non-empty string' });
    }
    if (reason.trim().length > MAX_REASON_LENGTH) {
      return res
        .status(400)
        .json({ error: `reason must be at most ${MAX_REASON_LENGTH} characters` });
    }

    const sheet = await findSheetWithCoach(id);
    if (!sheet) {
      return res.status(404).json({ error: 'Sheet not found' });
    }
    if (sheet.student.studentProfile?.coachId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (sheet.status !== 'PENDING_REVIEW') {
      return res.status(409).json({
        error: `Only sheets pending review can be rejected (current status: ${sheet.status})`,
      });
    }

    const updated = await prisma.dailySheet.update({
      where: { id },
      data: {
        status: 'REJECTED',
        rejectionReason: reason.trim(),
        reviewedById: req.user.id,
        reviewedAt: new Date(),
      },
      include: SHEET_INCLUDE,
    });

    res.status(200).json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /sheets/:id
router.get('/sheets/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { id: currentUserId, role } = req.user;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Sheet not found' });
    }

    const sheet = await prisma.dailySheet.findUnique({
      where: { id },
      include: {
        ...SHEET_INCLUDE,
        student: { select: { studentProfile: { select: { coachId: true } } } },
      },
    });

    if (!sheet) {
      return res.status(404).json({ error: 'Sheet not found' });
    }

    // Regla de pertenencia (la misma que la del perfil): el alumno dueño, su profesor o un admin.
    const isOwner = role === 'STUDENT' && sheet.studentId === currentUserId;
    const isCoach = role === 'COACH' && sheet.student.studentProfile?.coachId === currentUserId;
    if (!isOwner && !isCoach && role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // student solo lo trajimos para chequear el permiso; no es parte de la respuesta.
    const { student, ...rest } = sheet;
    res.status(200).json(rest);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /students/:id/sheets/generate   body: { date: "YYYY-MM-DD" }
router.post('/students/:id/sheets/generate', auth, requireRole('COACH', 'ADMIN'), async (req, res) => {
  try {
    const { id } = req.params;
    const { date } = req.body ?? {};

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Student not found' });
    }
    const sheetDate = parseDate(date);
    if (!sheetDate) {
      return res.status(400).json({ error: 'date must be a valid date in YYYY-MM-DD format' });
    }

    const profile = await prisma.studentProfile.findUnique({ where: { userId: id } });
    // Al profesor le respondemos 403 aunque el alumno no exista (no revelamos ids); el admin
    // puede ver todo, así que a él sí le decimos que no existe.
    if (req.user.role === 'COACH' && profile?.coachId !== req.user.id) {
      return res.status(403).json({ error: 'You can only generate sheets for your own students' });
    }
    if (!profile) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // DEUDA A PROPÓSITO (TD-42): todo el cálculo corre dentro del request. El cliente queda
    // esperando mientras se hacen una consulta por ítem y el insert.
    const sheet = await generateSheet(id, sheetDate);

    if (!sheet) {
      return res
        .status(409)
        .json({ error: 'The student has no approved sheet before this date to use as a template' });
    }

    res.status(201).json(sheet);
  } catch (error) {
    // Igual que en POST /sheets: el índice único (studentId, date) decide si ya existe.
    if (error.code === 'P2002') {
      return res
        .status(409)
        .json({ error: 'A sheet already exists for this student on this date' });
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /students/:id/sheets?from=2026-12-01&to=2026-12-31
router.get('/students/:id/sheets', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { id: currentUserId, role } = req.user;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Student not found' });
    }

    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    if (!from || !to) {
      return res
        .status(400)
        .json({ error: 'from and to are required and must be dates in YYYY-MM-DD format' });
    }
    if (from > to) {
      return res.status(400).json({ error: 'from must be before or equal to to' });
    }

    if (role === 'STUDENT' && id !== currentUserId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (role === 'COACH') {
      const profile = await prisma.studentProfile.findUnique({ where: { userId: id } });
      if (profile?.coachId !== currentUserId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }

    const sheets = await prisma.dailySheet.findMany({
      // gte/lte incluyen los dos extremos: from=1 y to=7 trae los siete días.
      where: { studentId: id, date: { gte: from, lte: to } },
      include: SHEET_INCLUDE,
      orderBy: { date: 'asc' },
    });

    res.status(200).json(sheets);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
