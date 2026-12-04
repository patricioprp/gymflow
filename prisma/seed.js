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

// Cerramos el pool de conexiones; si no, el proceso queda vivo esperando.
await prisma.$disconnect();
