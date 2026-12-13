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
for (const exercise of exercises) {
  await prisma.exercise.upsert({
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

// Cerramos el pool de conexiones; si no, el proceso queda vivo esperando.
await prisma.$disconnect();
