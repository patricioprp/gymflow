// Reglas de progresión de carga. Son funciones puras: reciben datos y devuelven datos, sin
// tocar la base ni la hora actual. Por eso se pueden testear con objetos armados a mano.
//
// Un "log" es el RPE que el alumno registró para un bloque (ejercicio + peso) en una sesión:
// { rpe, date }, con `date` = el día de la planilla. Quien llama pasa los logs del mismo bloque
// en sesiones anteriores, así que hay uno por sesión.

// Escalón de los discos: es lo mínimo que se puede sumar o sacar en la mayoría de las barras.
const WEIGHT_STEP_KG = 2.5;
const MAX_REPS = 12;
const SESSIONS_TO_COMPARE = 2;
const DELOAD_SESSIONS = 3;
const DELOAD_RPE = 9;
const DELOAD_TARGET_RPE = 6;

// El RPE de cada sesión, de la más nueva a la más vieja. Ordenamos acá adentro para no depender
// del orden en que vengan los logs. [...logs] copia el array: sort lo modifica en el lugar.
function sessionRpes(logs) {
  return [...logs]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .map((log) => log.rpe);
}

// Aplica un porcentaje y redondea al escalón de 2,5 kg más cercano. El redondeo puede ir para
// el lado contrario (4,5 kg - 5% = 4,275 → 5 kg): por eso nunca dejamos que una baja termine
// más pesada que antes, ni que una suba termine más liviana.
function changeWeight(weightKg, percent) {
  const rounded = Math.round((weightKg * (1 + percent / 100)) / WEIGHT_STEP_KG) * WEIGHT_STEP_KG;
  return percent > 0 ? Math.max(rounded, weightKg) : Math.min(rounded, weightKg);
}

// ¿Las últimas 3 sesiones de este bloque fueron todas de RPE 9 o más?
export function isDeloadNeeded(logs) {
  const rpes = sessionRpes(logs);
  if (rpes.length < DELOAD_SESSIONS) {
    return false;
  }
  return rpes.slice(0, DELOAD_SESSIONS).every((rpe) => rpe >= DELOAD_RPE);
}

// Devuelve el ítem de la próxima planilla a partir del de la anterior y los RPE recientes de ese
// mismo bloque. No modifica `item`: arma un objeto nuevo.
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

  const lastSessions = sessionRpes(recentLogs).slice(0, SESSIONS_TO_COMPARE);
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
