import bcrypt from 'bcrypt';
import prisma from '../src/db.js';

const exercises = [
  { name: 'Sentadilla con barra', muscleGroup: 'legs', equipment: 'Barra' },
  { name: 'Prensa de piernas', muscleGroup: 'legs', equipment: 'Máquina' },
  { name: 'Peso muerto rumano', muscleGroup: 'legs', equipment: 'Barra' },
  { name: 'Estocadas con mancuernas', muscleGroup: 'legs', equipment: 'Mancuernas' },
  { name: 'Sillón de cuádriceps', muscleGroup: 'legs', equipment: 'Máquina' },
  { name: 'Camilla de isquiotibiales', muscleGroup: 'legs', equipment: 'Máquina' },
  { name: 'Press de banca plano', muscleGroup: 'chest', equipment: 'Barra' },
  { name: 'Press inclinado con mancuernas', muscleGroup: 'chest', equipment: 'Mancuernas' },
  { name: 'Aperturas en polea', muscleGroup: 'chest', equipment: 'Polea' },
  { name: 'Flexiones de brazos', muscleGroup: 'chest', equipment: null },
  { name: 'Dominadas', muscleGroup: 'back', equipment: 'Barra de dominadas' },
  { name: 'Remo con barra', muscleGroup: 'back', equipment: 'Barra' },
  { name: 'Jalón al pecho', muscleGroup: 'back', equipment: 'Polea' },
  { name: 'Remo con mancuerna a una mano', muscleGroup: 'back', equipment: 'Mancuerna' },
  { name: 'Press militar', muscleGroup: 'shoulders', equipment: 'Barra' },
  { name: 'Elevaciones laterales', muscleGroup: 'shoulders', equipment: 'Mancuernas' },
  { name: 'Face pull', muscleGroup: 'shoulders', equipment: 'Polea' },
  { name: 'Curl de bíceps con barra', muscleGroup: 'arms', equipment: 'Barra' },
  { name: 'Curl martillo', muscleGroup: 'arms', equipment: 'Mancuernas' },
  { name: 'Extensión de tríceps en polea', muscleGroup: 'arms', equipment: 'Polea' },
  { name: 'Fondos en paralelas', muscleGroup: 'arms', equipment: 'Paralelas' },
  { name: 'Plancha abdominal', muscleGroup: 'core', equipment: null },
  { name: 'Rueda abdominal', muscleGroup: 'core', equipment: 'Rueda abdominal' },
  { name: 'Burpees', muscleGroup: 'full_body', equipment: null },
  { name: 'Swing con kettlebell', muscleGroup: 'full_body', equipment: 'Kettlebell' },
];

// upsert = "update si existe, insert si no", buscando por un campo único (name).
// Por eso el seed es idempotente: correrlo N veces deja la base igual que correrlo una.
// Los guardamos por nombre porque las planillas de más abajo necesitan sus ids.
const exercisesByName = {};

for (const exercise of exercises) {
  exercisesByName[exercise.name] = await prisma.exercise.upsert({
    where: { name: exercise.name },
    update: { muscleGroup: exercise.muscleGroup, equipment: exercise.equipment },
    create: exercise,
  });
}

const total = await prisma.exercise.count();
console.log(`Seed OK: ${exercises.length} ejercicios procesados, ${total} en la base.`);

// Usuarios de desarrollo. La contraseña es pública (está en el README): este seed
// nunca tiene que correr contra una base de producción.
const DEV_PASSWORD = 'Gymflow123!';

const users = [
  { email: 'admin@gymflow.dev', name: 'Admin GymFlow', role: 'ADMIN' },
  { email: 'coach1@gymflow.dev', name: 'Laura Fernández', role: 'COACH' },
  { email: 'coach2@gymflow.dev', name: 'Martín Gómez', role: 'COACH' },
  { email: 'student1@gymflow.dev', name: 'Sofía Pérez', role: 'STUDENT' },
  { email: 'student2@gymflow.dev', name: 'Lucas Rodríguez', role: 'STUDENT' },
  { email: 'student3@gymflow.dev', name: 'Valentina López', role: 'STUDENT' },
  { email: 'student4@gymflow.dev', name: 'Mateo Díaz', role: 'STUDENT' },
  { email: 'student5@gymflow.dev', name: 'Camila Martínez', role: 'STUDENT' },
  { email: 'student6@gymflow.dev', name: 'Benjamín Sosa', role: 'STUDENT' },
];

// Un solo hash para todos: bcrypt es lento a propósito y la contraseña es la misma.
// (Igual cada hash lleva su sal, así que en producción nunca se compartiría.)
const passwordHash = await bcrypt.hash(DEV_PASSWORD, 10);

// Guardamos cada usuario por email: los perfiles necesitan sus ids, que genera la base.
const usersByEmail = {};

for (const user of users) {
  usersByEmail[user.email] = await prisma.user.upsert({
    where: { email: user.email },
    update: { name: user.name, role: user.role, passwordHash },
    create: { ...user, passwordHash },
  });
}

console.log(`Seed OK: ${users.length} usuarios procesados (contraseña: ${DEV_PASSWORD}).`);

// Perfiles variados a propósito (objetivo, nivel, días) para que las planillas de los
// próximos prompts tengan casos distintos. Tres alumnos por profesor.
const profiles = [
  {
    email: 'student1@gymflow.dev',
    coachEmail: 'coach1@gymflow.dev',
    goal: 'STRENGTH',
    experienceLevel: 'ADVANCED',
    trainingDays: ['MON', 'TUE', 'THU', 'FRI'],
    notes: 'Compite en powerlifting. Prioridad: sentadilla, banca y peso muerto.',
  },
  {
    email: 'student2@gymflow.dev',
    coachEmail: 'coach1@gymflow.dev',
    goal: 'HYPERTROPHY',
    experienceLevel: 'INTERMEDIATE',
    trainingDays: ['MON', 'TUE', 'WED', 'FRI', 'SAT'],
    notes: null,
  },
  {
    email: 'student3@gymflow.dev',
    coachEmail: 'coach1@gymflow.dev',
    goal: 'FAT_LOSS',
    experienceLevel: 'BEGINNER',
    trainingDays: ['MON', 'WED', 'FRI'],
    notes: 'Molestia leve en la rodilla derecha: evitar saltos.',
  },
  {
    email: 'student4@gymflow.dev',
    coachEmail: 'coach2@gymflow.dev',
    goal: 'GENERAL_FITNESS',
    experienceLevel: 'BEGINNER',
    trainingDays: ['TUE', 'THU'],
    notes: 'Trabaja de noche; solo puede entrenar dos veces por semana.',
  },
  {
    email: 'student5@gymflow.dev',
    coachEmail: 'coach2@gymflow.dev',
    goal: 'HYPERTROPHY',
    experienceLevel: 'ADVANCED',
    trainingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    notes: null,
  },
  {
    email: 'student6@gymflow.dev',
    coachEmail: 'coach2@gymflow.dev',
    goal: 'STRENGTH',
    experienceLevel: 'INTERMEDIATE',
    trainingDays: ['MON', 'WED', 'FRI', 'SAT'],
    notes: 'Viene de jugar al rugby; quiere ganar fuerza en el tren superior.',
  },
];

for (const { email, coachEmail, ...profile } of profiles) {
  const data = {
    ...profile,
    // Se deriva de los días para que los dos campos nunca queden inconsistentes.
    trainingDaysPerWeek: profile.trainingDays.length,
    coachId: usersByEmail[coachEmail].id,
  };

  await prisma.studentProfile.upsert({
    where: { userId: usersByEmail[email].id },
    update: data,
    create: { ...data, userId: usersByEmail[email].id },
  });
}

console.log(`Seed OK: ${profiles.length} perfiles de alumno procesados.`);

// ---------------------------------------------------------------------------------
// Planillas históricas: las últimas 4 semanas de cada alumno, ya aprobadas.
// Se generan por código a partir de una rutina por objetivo, para que los datos sean
// coherentes (y fáciles de cambiar) sin escribir cientos de ítems a mano.
// ---------------------------------------------------------------------------------

// Peso de trabajo de referencia para un alumno intermedio, en kg (en mancuernas, por
// mano). null = se hace con el peso del cuerpo.
const BASE_WEIGHT_KG = {
  'Sentadilla con barra': 90,
  'Prensa de piernas': 160,
  'Peso muerto rumano': 80,
  'Sillón de cuádriceps': 45,
  'Camilla de isquiotibiales': 40,
  'Press de banca plano': 70,
  'Press inclinado con mancuernas': 24,
  'Aperturas en polea': 12.5,
  'Remo con barra': 60,
  'Jalón al pecho': 55,
  'Remo con mancuerna a una mano': 26,
  'Press militar': 42.5,
  'Elevaciones laterales': 9,
  'Face pull': 17.5,
  'Curl de bíceps con barra': 30,
  'Curl martillo': 14,
  'Extensión de tríceps en polea': 25,
  'Swing con kettlebell': 16,
  Dominadas: null,
  'Fondos en paralelas': null,
  'Flexiones de brazos': null,
  'Rueda abdominal': null,
};

const LEVEL_FACTOR = { BEGINNER: 0.6, INTERMEDIATE: 1, ADVANCED: 1.35 };
// Fuerza trabaja con menos repeticiones y más peso; pérdida de grasa, al revés.
const GOAL_FACTOR = { STRENGTH: 1.1, HYPERTROPHY: 1, FAT_LOSS: 0.8, GENERAL_FITNESS: 0.85 };

// Cada objetivo tiene varios "días tipo" que se van rotando: [ejercicio, series, reps, RPE].
// Un quinto valor opcional es el factor de peso respecto del de referencia: sirve para repetir
// el ejercicio en el mismo día con menos carga (primero el bloque pesado, después el liviano).
const ROUTINES = {
  STRENGTH: [
    [
      ['Sentadilla con barra', 5, 5, 8],
      // Mismo ejercicio, segundo bloque: 3 × 8 con el 80 % del peso, después del 5 × 5.
      ['Sentadilla con barra', 3, 8, 7, 0.8],
      ['Press de banca plano', 5, 5, 8],
      ['Remo con barra', 4, 6, 8],
      ['Face pull', 3, 12, 7],
      ['Rueda abdominal', 3, 10, 7],
    ],
    [
      ['Peso muerto rumano', 4, 5, 8],
      ['Press militar', 5, 5, 8],
      ['Dominadas', 4, 6, 8],
      ['Curl de bíceps con barra', 3, 8, 7],
      ['Extensión de tríceps en polea', 3, 10, 7],
    ],
  ],
  HYPERTROPHY: [
    [
      ['Press de banca plano', 4, 8, 8],
      ['Press de banca plano', 2, 12, 8, 0.75],
      ['Press inclinado con mancuernas', 4, 10, 8],
      ['Aperturas en polea', 3, 12, 8],
      ['Elevaciones laterales', 4, 12, 8],
      ['Extensión de tríceps en polea', 3, 12, 8],
      ['Fondos en paralelas', 3, 10, 8],
    ],
    [
      ['Jalón al pecho', 4, 10, 8],
      ['Remo con barra', 4, 8, 8],
      ['Remo con mancuerna a una mano', 3, 10, 8],
      ['Face pull', 3, 15, 7],
      ['Curl de bíceps con barra', 3, 10, 8],
      ['Curl martillo', 3, 12, 8],
    ],
    [
      ['Sentadilla con barra', 4, 8, 8],
      ['Prensa de piernas', 4, 12, 8],
      ['Peso muerto rumano', 3, 10, 8],
      ['Sillón de cuádriceps', 3, 12, 8],
      ['Camilla de isquiotibiales', 3, 12, 8],
    ],
  ],
  // Sin saltos ni burpees: el alumno con este objetivo tiene una molestia en la rodilla.
  FAT_LOSS: [
    [
      ['Prensa de piernas', 3, 15, 7],
      ['Jalón al pecho', 3, 12, 7],
      ['Press inclinado con mancuernas', 3, 12, 7],
      ['Face pull', 3, 15, 6],
      ['Swing con kettlebell', 3, 15, 7],
    ],
    [
      ['Peso muerto rumano', 3, 12, 7],
      ['Flexiones de brazos', 3, 10, 7],
      ['Remo con mancuerna a una mano', 3, 12, 7],
      ['Elevaciones laterales', 3, 15, 6],
      ['Swing con kettlebell', 3, 15, 7],
    ],
  ],
  GENERAL_FITNESS: [
    [
      ['Prensa de piernas', 3, 12, 6],
      ['Press inclinado con mancuernas', 3, 12, 6],
      ['Jalón al pecho', 3, 12, 6],
      ['Curl martillo', 3, 12, 6],
    ],
    [
      ['Peso muerto rumano', 3, 10, 6],
      ['Flexiones de brazos', 3, 10, 7],
      ['Remo con mancuerna a una mano', 3, 12, 6],
      ['Elevaciones laterales', 3, 12, 6],
      ['Rueda abdominal', 3, 8, 7],
    ],
  ],
};

const WEEKS = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
// getUTCDay() devuelve 0 para el domingo.
const WEEKDAY_BY_INDEX = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

// Redondeo a lo que se puede cargar de verdad: de a 2.5 kg en pesos grandes (discos),
// de a 0.5 kg en mancuernas y poleas.
function roundWeight(kg) {
  const step = kg >= 20 ? 2.5 : 0.5;
  return Math.round(kg / step) * step;
}

// Sobrecarga progresiva: +2.5 % por semana sobre el peso de la primera.
function weightFor(exerciseName, profile, weekIndex, factor = 1) {
  const base = BASE_WEIGHT_KG[exerciseName];
  if (base === null) {
    return null;
  }
  const kg =
    base *
    LEVEL_FACTOR[profile.experienceLevel] *
    GOAL_FACTOR[profile.goal] *
    factor *
    (1 + 0.025 * weekIndex);
  return roundWeight(kg);
}

// Las fechas se mueven con "hoy", así que un upsert por (alumno, fecha) dejaría basura
// de corridas anteriores. Borramos las planillas de los alumnos del seed y las volvemos
// a crear (el cascade se lleva los ítems). Ojo: también borra las creadas a mano en dev.
const seededStudentIds = profiles.map(({ email }) => usersByEmail[email].id);
await prisma.dailySheet.deleteMany({ where: { studentId: { in: seededStudentIds } } });

// Hoy a las 00:00 UTC, igual que guarda la columna DATE.
const today = new Date(new Date().toISOString().slice(0, 10));
let sheetCount = 0;

// ---------------------------------------------------------------------------------
// Esfuerzo registrado (exercise_logs): un RPE por ítem de cada planilla aprobada del historial.
// El RPE real varía por alumno a propósito: J7 lo va a usar para ajustar las planillas.
// ---------------------------------------------------------------------------------

// Cuánto se aleja el RPE real del objetivo, en promedio, para cada alumno.
const RPE_OFFSET_BY_EMAIL = {
  // A Lucas todo le resulta fácil: el profesor le está poniendo poca carga.
  'student2@gymflow.dev': -2,
  // A Valentina (principiante) le cuesta: termina las series más cansada de lo planeado.
  'student3@gymflow.dev': 1,
};

// Variación chica entre sesiones para los alumnos "normales" (suma 0: el promedio queda
// en el objetivo). Es un patrón fijo y no Math.random para que el seed sea reproducible.
const SESSION_JITTER = [0, 1, 0, -1, 0];

const MINUTE_MS = 60 * 1000;

function clampRpe(value) {
  return Math.min(10, Math.max(1, value));
}

// Arma los registros de una planilla: uno por ítem, con el RPE de ese bloque completo.
function buildLogs(sheet, email, session) {
  const offset = RPE_OFFSET_BY_EMAIL[email] ?? 0;
  const jitter = offset === 0 ? SESSION_JITTER[session % SESSION_JITTER.length] : 0;
  // Entrena desde las 19 hs UTC (16 hs en Argentina), ~3 minutos por serie. Cada registro se
  // carga al terminar su bloque, así que la hora avanza según las series de cada ítem.
  let loggedAt = new Date(sheet.date.getTime() + 19 * HOUR_MS);

  return sheet.items.map((item) => {
    loggedAt = new Date(loggedAt.getTime() + item.sets * 3 * MINUTE_MS);
    return {
      sheetItemId: item.id,
      rpe: clampRpe(item.targetRpe + offset + jitter),
      // A quien le cuesta no le alcanza para completar todo lo planificado.
      notes: offset > 0 ? 'No llegué a todas las repeticiones de la última serie.' : null,
      loggedAt,
    };
  });
}

// Se juntan todos y se insertan con un solo createMany al final: son cientos de filas.
// No hace falta borrar los de corridas anteriores: el deleteMany de planillas de arriba
// se los lleva en cascada (planilla → ítems → logs).
const exerciseLogs = [];

for (const { email, coachEmail, ...profile } of profiles) {
  const studentId = usersByEmail[email].id;
  const coachId = usersByEmail[coachEmail].id;
  const routine = ROUTINES[profile.goal];
  let session = 0;
  // Los registros de cada planilla se agregan recién al crear la siguiente: así la última de
  // cada alumno queda sin registrar, como si todavía no hubiera cargado su último entrenamiento.
  // Sirve para probar POST /sheet-items/:id/logs sobre datos del seed.
  let previousLogs = [];

  // De hace 28 días hasta ayer: la planilla de hoy todavía no está aprobada.
  for (let daysAgo = WEEKS * 7; daysAgo >= 1; daysAgo--) {
    const date = new Date(today.getTime() - daysAgo * DAY_MS);
    if (!profile.trainingDays.includes(WEEKDAY_BY_INDEX[date.getUTCDay()])) {
      continue;
    }

    const weekIndex = Math.floor((WEEKS * 7 - daysAgo) / 7);
    const dayTemplate = routine[session % routine.length];

    const sheet = await prisma.dailySheet.create({
      data: {
        studentId,
        date,
        status: 'APPROVED',
        source: 'COACH',
        // Patrón fijo (no aleatorio) para que cada corrida dé los mismos datos:
        // 1 de cada 5 planillas el profesor la tuvo que modificar.
        approvedWithoutChanges: session % 5 !== 4,
        reviewedById: coachId,
        // Armada y aprobada la noche anterior al entrenamiento.
        createdAt: new Date(date.getTime() - 14 * HOUR_MS),
        reviewedAt: new Date(date.getTime() - 12 * HOUR_MS),
        items: {
          create: dayTemplate.map(([name, sets, reps, targetRpe, factor], index) => ({
            exerciseId: exercisesByName[name].id,
            order: index + 1,
            sets,
            reps,
            weightKg: weightFor(name, profile, weekIndex, factor),
            targetRpe,
          })),
        },
      },
      // Los ids de los ítems los genera la base; los necesitamos para colgarles los logs.
      include: { items: { orderBy: { order: 'asc' } } },
    });

    exerciseLogs.push(...previousLogs);
    previousLogs = buildLogs(sheet, email, session);

    session++;
    sheetCount++;
  }
}

console.log(`Seed OK: ${sheetCount} planillas históricas aprobadas (últimas ${WEEKS} semanas).`);

await prisma.exerciseLog.createMany({ data: exerciseLogs });

console.log(
  `Seed OK: ${exerciseLogs.length} registros de RPE (exercise_logs); la última planilla de cada alumno queda sin registrar.`,
);

// Cerramos el pool de conexiones; si no, el proceso queda vivo esperando.
await prisma.$disconnect();
