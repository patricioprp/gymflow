// Reglas de progresión de carga. Son funciones puras: reciben datos y devuelven datos, sin
// tocar la base ni la hora actual. Por eso se pueden testear con objetos armados a mano.
//
// Un "log" es una serie registrada: { rpe, date }. `date` es el día de la planilla y
// sirve para agrupar las series por sesión (un alumno tiene una sola planilla por día).

// Escalón de los discos: es lo mínimo que se puede sumar o sacar en la mayoría de las barras.
const WEIGHT_STEP_KG = 2.5;
const MAX_REPS = 12;
const SESSIONS_TO_COMPARE = 2;
const DELOAD_SESSIONS = 3;
const DELOAD_RPE = 9;
const DELOAD_TARGET_RPE = 6;

// Agrupa las series por día y devuelve el RPE promedio de cada sesión, de la más nueva a la
// más vieja. Ordenamos acá adentro para no depender del orden en que vengan los logs.
function sessionAverages(logs) {
  const rpesByDay = new Map();

  for (const log of logs) {
    const day = new Date(log.date).getTime();
    if (!rpesByDay.has(day)) {
      rpesByDay.set(day, []);
    }
    rpesByDay.get(day).push(log.rpe);
  }

  return [...rpesByDay.entries()]
    .sort(([dayA], [dayB]) => dayB - dayA)
    .map(([, rpes]) => rpes.reduce((sum, rpe) => sum + rpe, 0) / rpes.length);
}

// Aplica un porcentaje y redondea al escalón de 2,5 kg más cercano. El redondeo puede ir para
// el lado contrario (4,5 kg - 5% = 4,275 → 5 kg): por eso nunca dejamos que una baja termine
// más pesada que antes, ni que una suba termine más liviana.
function changeWeight(weightKg, percent) {
  const rounded = Math.round((weightKg * (1 + percent / 100)) / WEIGHT_STEP_KG) * WEIGHT_STEP_KG;
  return percent > 0 ? Math.max(rounded, weightKg) : Math.min(rounded, weightKg);
}

// ¿Las últimas 3 sesiones fueron todas de RPE 9 o más? Se mira el promedio de cada sesión:
// una sola serie a RPE 10 al final no alcanza para decir que el alumno está fundido.
export function isDeloadNeeded(logs) {
  const averages = sessionAverages(logs);
  if (averages.length < DELOAD_SESSIONS) {
    return false;
  }
  return averages.slice(0, DELOAD_SESSIONS).every((average) => average >= DELOAD_RPE);
}

// Devuelve el ítem de la próxima planilla a partir del de la anterior y las series recientes
// de ese ejercicio. No modifica `item`: arma un objeto nuevo.
export function adjustItem(item, recentLogs) {
  const next = { ...item };

  // Sin datos no hay en qué basarse: el ítem se repite igual.
  if (recentLogs.length === 0) {
    return next;
  }

  // null = peso corporal (dominadas, fondos): no hay kilos que subir o bajar.
  const hasWeight = item.weightKg !== null && item.weightKg !== undefined;

  // La descarga va primero: si el alumno viene fundido, no importa lo que digan las otras reglas.
  if (isDeloadNeeded(recentLogs)) {
    next.weightKg = hasWeight ? changeWeight(item.weightKg, -10) : item.weightKg;
    next.targetRpe = DELOAD_TARGET_RPE;
    return next;
  }

  // Promedio por sesión y después entre sesiones: así cada día pesa lo mismo, aunque uno
  // haya tenido más series que otro.
  const lastSessions = sessionAverages(recentLogs).slice(0, SESSIONS_TO_COMPARE);
  const averageRpe = lastSessions.reduce((sum, rpe) => sum + rpe, 0) / lastSessions.length;
  const difference = averageRpe - item.targetRpe;

  if (difference <= -2 && hasWeight) {
    // Le resultó fácil: más carga.
    next.weightKg = changeWeight(item.weightKg, 5);
  } else if (difference >= 1 && hasWeight) {
    // Le costó más de lo planeado: menos carga.
    next.weightKg = changeWeight(item.weightKg, -5);
  } else if (difference > -2 && difference < 1) {
    // En rango: mismo peso y una repetición más, sin pasar de 12. Si ya hacía 12 o más
    // (por ejemplo, 15 en pérdida de grasa), no las bajamos: el tope es para sumar.
    next.reps = item.reps < MAX_REPS ? item.reps + 1 : item.reps;
  }
  // Fácil o difícil pero sin peso: el ítem queda igual (no hay kilos para tocar).

  return next;
}
