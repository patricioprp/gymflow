import prisma from '../db.js';
import { adjustItem } from './progression.js';

// Con 3 sesiones alcanza para las dos reglas: el promedio mira 2 y la descarga, 3.
const SESSIONS_PER_EXERCISE = 3;

// Las mismas que devuelve sheets.js: ítems en orden con el nombre del ejercicio.
const SHEET_INCLUDE = {
  items: {
    orderBy: { order: 'asc' },
    include: { exercise: { select: { id: true, name: true } } },
  },
};

// Series de las últimas sesiones de un ejercicio, en el formato que espera adjustItem.
async function findRecentLogs(studentId, exerciseId, beforeDate) {
  const items = await prisma.sheetItem.findMany({
    where: {
      exerciseId,
      // Solo días con series registradas: si faltó, esa planilla no dice nada del RPE.
      logs: { some: {} },
      sheet: { studentId, date: { lt: beforeDate } },
    },
    orderBy: { sheet: { date: 'desc' } },
    take: SESSIONS_PER_EXERCISE,
    select: { sheet: { select: { date: true } }, logs: { select: { rpe: true } } },
  });

  return items.flatMap((item) => item.logs.map((log) => ({ rpe: log.rpe, date: item.sheet.date })));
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

  // DEUDA (TD-44): otra vez N+1 y secuencial, una consulta por ítem.
  for (const item of template.items) {
    const recentLogs = await findRecentLogs(studentId, item.exerciseId, date);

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
