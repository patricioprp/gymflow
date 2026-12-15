import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { resetDb } from '../helpers/db.js';
import { createUser, createStudent, loginAs } from '../helpers/factories.js';

describe('permisos de un alumno', () => {
  let student;
  let otherStudent;
  let token;

  beforeEach(async () => {
    await resetDb();
    const coach = await createUser('COACH');
    student = await createStudent(coach.id);
    otherStudent = await createStudent(coach.id);
    token = await loginAs(student);
  });

  it('no puede ver el perfil de otro alumno (403)', async () => {
    const res = await request(app)
      .get(`/students/${otherStudent.id}/profile`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
  });

  it('no puede generar planillas, ni siquiera la propia (403)', async () => {
    const res = await request(app)
      .post(`/students/${student.id}/sheets/generate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ date: '2026-12-16' });

    expect(res.status).toBe(403);
  });

  it('sin token responde 401, no 403', async () => {
    const res = await request(app).get(`/students/${student.id}/profile`);

    expect(res.status).toBe(401);
  });
});
