import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma, resetDb } from '../helpers/db.js';
import { createUser, createStudent, loginAs } from '../helpers/factories.js';

// Crea una planilla aprobada con el RPE registrado de cada ítem (uno por ítem, como en J6).
async function createApprovedSheetWithLogs(studentId, date, items) {
  const sheet = await prisma.dailySheet.create({
    data: {
      studentId,
      date: new Date(`${date}T00:00:00.000Z`),
      status: 'APPROVED',
      source: 'COACH',
      approvedWithoutChanges: true,
      items: {
        create: items.map(({ exerciseId, weightKg }, index) => ({
          exerciseId,
          order: index + 1,
          sets: 3,
          reps: 8,
          weightKg,
          targetRpe: 8,
        })),
      },
    },
    include: { items: { orderBy: { order: 'asc' } } },
  });

  await prisma.exerciseLog.createMany({
    data: sheet.items.map((item, index) => ({ sheetItemId: item.id, rpe: items[index].rpe })),
  });
}

describe('POST /students/:id/sheets/generate', () => {
  let coach;
  let student;
  let token;
  let bench;
  let squat;

  beforeEach(async () => {
    await resetDb();
    coach = await createUser('COACH');
    student = await createStudent(coach.id);
    token = await loginAs(coach);
    bench = await prisma.exercise.create({ data: { name: 'Bench press', muscleGroup: 'chest' } });
    squat = await prisma.exercise.create({ data: { name: 'Squat', muscleGroup: 'legs' } });

    // Dos sesiones iguales: en press de banca le resultó fácil (RPE 6 con objetivo 8) y en
    // sentadilla, difícil (RPE 9 con objetivo 8).
    for (const date of ['2026-12-07', '2026-12-09']) {
      await createApprovedSheetWithLogs(student.id, date, [
        { exerciseId: bench.id, weightKg: 100, rpe: 6 },
        { exerciseId: squat.id, weightKg: 60, rpe: 9 },
      ]);
    }
  });

  function generate(date = '2026-12-11', authToken = token) {
    return request(app)
      .post(`/students/${student.id}/sheets/generate`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ date });
  }

  it('crea la planilla con source AI, pendiente de revisión y los pesos ajustados por RPE', async () => {
    const res = await generate();

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('PENDING_REVIEW');
    expect(res.body.source).toBe('AI');
    expect(res.body.date).toBe('2026-12-11T00:00:00.000Z');

    const [benchItem, squatItem] = res.body.items;
    // weightKg es Decimal y viaja como string en el JSON (TD-33): lo pasamos a número.
    expect(benchItem.exercise.id).toBe(bench.id);
    expect(Number(benchItem.weightKg)).toBe(105); // fácil: 100 + 5%
    expect(squatItem.exercise.id).toBe(squat.id);
    expect(Number(squatItem.weightKg)).toBe(57.5); // difícil: 60 - 5% = 57 → 57.5
    // Las reglas de peso no tocan las repeticiones ni el RPE objetivo.
    expect(benchItem.reps).toBe(8);
    expect(squatItem.targetRpe).toBe(8);
  });

  it('ajusta por separado dos bloques del mismo ejercicio (dos pesos el mismo día)', async () => {
    const other = await createStudent(coach.id);
    // Sentadilla pesada fácil (RPE 6) y después liviana difícil (RPE 9), objetivo 8 en las dos.
    for (const date of ['2026-12-07', '2026-12-09']) {
      await createApprovedSheetWithLogs(other.id, date, [
        { exerciseId: squat.id, weightKg: 100, rpe: 6 },
        { exerciseId: squat.id, weightKg: 80, rpe: 9 },
      ]);
    }

    const res = await request(app)
      .post(`/students/${other.id}/sheets/generate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ date: '2026-12-11' });

    expect(res.status).toBe(201);
    const [heavy, light] = res.body.items;
    // Si se mezclaran, el promedio daría 7.5 (en rango) y los dos quedarían igual con +1 rep.
    expect(heavy.order).toBe(1);
    expect(Number(heavy.weightKg)).toBe(105); // fácil: 100 + 5%
    expect(light.order).toBe(2);
    expect(Number(light.weightKg)).toBe(75); // difícil: 80 - 5% = 76 → 75
  });

  it('responde 409 si ya hay una planilla ese día', async () => {
    await generate();
    const res = await generate();

    expect(res.status).toBe(409);
  });

  it('responde 403 si el profesor no es el del alumno', async () => {
    const otherCoach = await createUser('COACH');
    const res = await generate('2026-12-11', await loginAs(otherCoach));

    expect(res.status).toBe(403);
  });

  it('un admin puede generar la planilla de cualquier alumno', async () => {
    const admin = await createUser('ADMIN');
    const res = await generate('2026-12-11', await loginAs(admin));

    expect(res.status).toBe(201);
  });
});
