import prisma from '../db.js';
import { adjustItem } from './progression.js';

// Con 3 sesiones alcanza para las dos reglas: el promedio mira 2 y la descarga, 3.
const SESSIONS_PER_BLOCK = 3;

// Las mismas que devuelve sheets.js: ítems en orden con el nombre del ejercicio.
const SHEET_INCLUDE = {
  items: {
    orderBy: { order: 'asc' },
    include: { exercise: { select: { id: true, name: true } } },
  },
};

// Historial de un ejercicio: una entrada por planilla anterior (de la más nueva a la más vieja)
// con los RPE de sus bloques de ese ejercicio en orden. Por ejemplo, un día con sentadilla pesada
// y después liviana queda { date, blocks: [8, 7] }; null si ese bloque no se registró.
async function findExerciseHistory(studentId, exerciseId, beforeDate) {
  // DEUDA (TD-45): trae todo el historial del ejercicio. No se puede cortar con take, porque
  // un día puede tener uno o varios bloques del mismo ejercicio.
  const items = await prisma.sheetItem.findMany({
    where: { exerciseId, sheet: { studentId, date: { lt: beforeDate } } },
    orderBy: [{ sheet: { date: 'desc' } }, { order: 'asc' }],
    select: { sheetId: true, sheet: { select: { date: true } }, log: { select: { rpe: true } } },
  });

  // Map y no objeto: conserva el orden de inserción, que ya viene por fecha descendente.
  const sessions = new Map();
  for (const item of items) {
    if (!sessions.has(item.sheetId)) {
      sessions.set(item.sheetId, { date: item.sheet.date, blocks: [] });
    }
    sessions.get(item.sheetId).blocks.push(item.log ? item.log.rpe : null);
  }
  return [...sessions.values()];
}

// Los RPE del bloque N de un ejercicio (0 = el primero del día) en las últimas sesiones que lo
// registraron, en el formato que espera adjustItem. Se compara bloque con bloque: el RPE de la
// sentadilla liviana no tiene que mezclarse con el de la pesada.
function recentLogsForBlock(history, blockIndex) {
  return history
    // Saltea los días sin ese bloque o en los que el alumno no cargó el RPE: no dicen nada.
    .filter((session) => typeof session.blocks[blockIndex] === 'number')
    .slice(0, SESSIONS_PER_BLOCK)
    .map((session) => ({ rpe: session.blocks[blockIndex], date: session.date }));
}

// Genera la planilla de un alumno para una fecha (Date a las 00:00 UTC). La usan la ruta
// POST /students/:id/sheets/generate y el cron nocturno, por eso vive fuera de las rutas.
// Devuelve la planilla creada, o null si el alumno no tiene ninguna aprobada que sirva de base.
// Si ya hay planilla ese día, Prisma lanza P2002 y quien llama decide qué hacer.
export async function generateSheet(studentId, date) {
  // La última aprobada *antes* de la fecha pedida: si se genera un día pasado, no tiene
  // sentido copiar una planilla posterior.
  const template = await prisma.dailySheet.findFirst({
    where: { studentId, status: 'APPROVED', date: { lt: date } },
    orderBy: { date: 'desc' },
    include: { items: { orderBy: { order: 'asc' } } },
  });

  if (!template) {
    return null;
  }

  const newItems = [];
  // Una consulta por ejercicio y no por ítem: dos bloques de sentadilla comparten historial.
  const historyByExercise = new Map();
  // Cuántos bloques de cada ejercicio vamos recorriendo, para saber si este es el 1.º o el 2.º.
  const blocksSeen = new Map();

  // DEUDA (TD-45): otra vez N+1 y secuencial, una consulta por ejercicio.
  for (const item of template.items) {
    const blockIndex = blocksSeen.get(item.exerciseId) ?? 0;
    blocksSeen.set(item.exerciseId, blockIndex + 1);

    if (!historyByExercise.has(item.exerciseId)) {
      historyByExercise.set(item.exerciseId, await findExerciseHistory(studentId, item.exerciseId, date));
    }
    const recentLogs = recentLogsForBlock(historyByExercise.get(item.exerciseId), blockIndex);

    const adjusted = adjustItem(
      {
        exerciseId: item.exerciseId,
        sets: item.sets,
        reps: item.reps,
        // Prisma devuelve Decimal; las reglas hacen cuentas, así que lo pasamos a number.
        weightKg: item.weightKg === null ? null : Number(item.weightKg),
        targetRpe: item.targetRpe,
      },
      recentLogs,
    );

    newItems.push({ ...adjusted, order: item.order });
  }

  // Create anidado: planilla e ítems en una sola transacción, como en POST /sheets.
  return prisma.dailySheet.create({
    data: {
      studentId,
      date,
      // La armó el sistema y la tiene que mirar el profesor antes de que el alumno la use.
      status: 'PENDING_REVIEW',
      source: 'AI',
      items: { create: newItems },
    },
    include: SHEET_INCLUDE,
  });
}
