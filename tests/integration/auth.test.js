import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import { resetDb } from '../helpers/db.js';
import { createUser, PASSWORD } from '../helpers/factories.js';

describe('POST /auth/login', () => {
  beforeEach(resetDb);

  it('con credenciales correctas devuelve un token y el usuario sin el hash', async () => {
    const user = await createUser('STUDENT');

    const res = await request(app).post('/auth/login').send({ email: user.email, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.email).toBe(user.email);
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('con contraseña incorrecta responde 401', async () => {
    const user = await createUser('STUDENT');

    const res = await request(app)
      .post('/auth/login')
      .send({ email: user.email, password: 'wrong-password' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid credentials' });
  });

  it('con un email que no existe responde lo mismo que con contraseña incorrecta', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'nobody@test.dev', password: PASSWORD });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid credentials' });
  });
});
