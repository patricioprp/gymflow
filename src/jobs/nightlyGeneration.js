import cron from 'node-cron';
import prisma from '../db.js';
import { generateSheet } from '../utils/generateSheet.js';

// El gimnasio está en Argentina: "las 23" y "mañana" se cuentan en su hora, no en UTC
// (a las 23 de Buenos Aires ya son las 2 del día siguiente en UTC).
const TIMEZONE = 'America/Argentina/Buenos_Aires';
// minuto hora día-del-mes mes día-de-la-semana → todos los días a las 23:00.
const SCHEDULE = '0 23 * * *';

const DAY_MS = 24 * 60 * 60 * 1000;
// getUTCDay() devuelve 0 para el domingo.
const WEEKDAY_BY_INDEX = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

// "Mañana" en Argentina, como Date a las 00:00 UTC (el formato de la columna DATE).
// Intl formatea la fecha en otra zona horaria; 'en-CA' la da como YYYY-MM-DD.
function tomorrowInArgentina(now) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(now);
  return new Date(new Date(`${today}T00:00:00.000Z`).getTime() + DAY_MS);
}

// Genera la planilla de mañana para cada alumno que entrena ese día. Recibe `now` para
// poder correrla a mano (o en un test) como si fuera otro momento.
export async function runNightlyGeneration(now = new Date()) {
  const date = tomorrowInArgentina(now);
  const weekday = WEEKDAY_BY_INDEX[date.getUTCDay()];
  const day = date.toISOString().slice(0, 10);

  // `has` es el filtro de Prisma para arrays de Postgres: training_days contiene ese día.
  const profiles = await prisma.studentProfile.findMany({
    where: { trainingDays: { has: weekday } },
    select: { userId: true },
  });

  const result = { date: day, created: 0, skipped: 0, failed: 0 };

  // DEUDA A PROPÓSITO (TD-44): un alumno detrás de otro. Con 1000 alumnos, el último espera
  // a que terminen los 999 anteriores.
  for (const { userId } of profiles) {
    // try/catch por alumno: si uno falla, los demás igual tienen que recibir su planilla.
    try {
      const sheet = await generateSheet(userId, date);
      if (sheet) {
        result.created++;
      } else {
        // Sin planilla aprobada de base: el profesor le tiene que armar la primera a mano.
        result.skipped++;
      }
    } catch (error) {
      // P2002: ya había planilla ese día (la armó el profesor o alguien la generó a mano).
      if (error.code === 'P2002') {
        result.skipped++;
      } else {
        result.failed++;
        console.error(`[cron] Failed to generate sheet for student ${userId} on ${day}`, error);
      }
    }
  }

  console.log(
    `[cron] Nightly generation for ${day} (${weekday}): ${result.created} created, ` +
      `${result.skipped} skipped, ${result.failed} failed`,
  );
  return result;
}

// DEUDA A PROPÓSITO (TD-43): el cron vive dentro del proceso de la API. Si hay dos
// instancias corre dos veces, y si el proceso está caído o reiniciando a las 23, ese día no corre.
export function startNightlyGeneration() {
  cron.schedule(
    SCHEDULE,
    async () => {
      try {
        await runNightlyGeneration();
      } catch (error) {
        // Un error acá (por ejemplo, la base caída) no puede tirar abajo la API.
        console.error('[cron] Nightly generation failed', error);
      }
    },
    { name: 'nightly-sheet-generation', timezone: TIMEZONE },
  );

  console.log(`[cron] Nightly sheet generation scheduled: "${SCHEDULE}" (${TIMEZONE})`);
}
