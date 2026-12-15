import bcrypt from 'bcrypt';
import request from 'supertest';
import app from '../../src/app.js';
import { prisma } from './db.js';

export const PASSWORD = 'Test1234!';

// Costo 4 (el mínimo) en vez de 10: el hash guarda su propio costo, así que el login lo
// verifica igual, y cada test no paga ~70 ms por usuario.
const passwordHash = await bcrypt.hash(PASSWORD, 4);

let counter = 0;

export function createUser(role, name = role.toLowerCase()) {
  counter++;
  return prisma.user.create({
    data: { email: `${name}${counter}@test.dev`, name, role, passwordHash },
  });
}

// Alumno con perfil asignado al profesor que se pase (o sin profesor).
export async function createStudent(coachId = null) {
  const student = await createUser('STUDENT');
  await prisma.studentProfile.create({
    data: {
      userId: student.id,
      coachId,
      goal: 'STRENGTH',
      experienceLevel: 'INTERMEDIATE',
      trainingDaysPerWeek: 3,
      trainingDays: ['MON', 'WED', 'FRI'],
    },
  });
  return student;
}

// Hace login de verdad contra la API (y no firma el token a mano) para que los tests de
// integración pasen por el mismo camino que un cliente real.
export async function loginAs(user) {
  const res = await request(app).post('/auth/login').send({ email: user.email, password: PASSWORD });
  return res.body.token;
}
