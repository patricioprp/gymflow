import { Router } from 'express';
import prisma from '../db.js';
import { auth, requireRole } from '../middlewares/auth.js';

const router = Router();

// Este router se monta en la raíz porque tiene rutas de /students y de /coaches.
// Por eso auth va en cada ruta y no con router.use(auth): un router.use en la raíz
// correría para *cualquier* URL y un 404 legítimo se convertiría en 401.

const GOALS = ['STRENGTH', 'HYPERTROPHY', 'FAT_LOSS', 'GENERAL_FITNESS'];
const EXPERIENCE_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];
const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

// Mismo motivo que en ejercicios: un id que no es UUID haría fallar a Postgres.
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Qué datos de un usuario se muestran junto al perfil. Con select elegimos campo por
// campo, así el passwordHash nunca sale de la base.
const PUBLIC_USER_FIELDS = { id: true, name: true, email: true };

// PUT /students/me/profile
router.put('/students/me/profile', auth, requireRole('STUDENT'), async (req, res) => {
  try {
    const { goal, experienceLevel, trainingDaysPerWeek, trainingDays, notes } = req.body ?? {};

    if (!GOALS.includes(goal)) {
      return res.status(400).json({ error: `goal must be one of: ${GOALS.join(', ')}` });
    }
    if (!EXPERIENCE_LEVELS.includes(experienceLevel)) {
      return res
        .status(400)
        .json({ error: `experienceLevel must be one of: ${EXPERIENCE_LEVELS.join(', ')}` });
    }
    // Number.isInteger descarta strings ("3"), decimales (2.5), NaN e Infinity.
    if (!Number.isInteger(trainingDaysPerWeek) || trainingDaysPerWeek < 1 || trainingDaysPerWeek > 7) {
      return res.status(400).json({ error: 'trainingDaysPerWeek must be an integer between 1 and 7' });
    }
    if (!Array.isArray(trainingDays) || !trainingDays.every((day) => WEEKDAYS.includes(day))) {
      return res
        .status(400)
        .json({ error: `trainingDays must be an array of: ${WEEKDAYS.join(', ')}` });
    }
    // Un Set descarta duplicados: si el tamaño cambia, había días repetidos.
    if (new Set(trainingDays).size !== trainingDays.length) {
      return res.status(400).json({ error: 'trainingDays must not contain duplicates' });
    }
    // Los dos campos dicen lo mismo de dos formas; si no coinciden, no sabemos cuál creer.
    if (trainingDays.length !== trainingDaysPerWeek) {
      return res
        .status(400)
        .json({ error: 'trainingDays must have exactly trainingDaysPerWeek days' });
    }
    if (notes !== undefined && notes !== null && typeof notes !== 'string') {
      return res.status(400).json({ error: 'notes must be a string or null' });
    }

    // PUT reemplaza el recurso completo: si notes no viene, queda vacío (null).
    // coachId no se lee del body: el profesor lo asigna un admin, no el alumno.
    const data = {
      goal,
      experienceLevel,
      trainingDaysPerWeek,
      // Guardamos los días en el orden de la semana, no en el que vinieron.
      trainingDays: WEEKDAYS.filter((day) => trainingDays.includes(day)),
      notes: notes?.trim() || null,
    };

    // upsert hace "crear o actualizar" en una sola operación. El userId sale del token,
    // nunca de la URL ni del body: así un alumno solo puede tocar su propio perfil.
    const profile = await prisma.studentProfile.upsert({
      where: { userId: req.user.id },
      update: data,
      create: { ...data, userId: req.user.id },
    });

    // Respondemos 200 tanto al crear como al actualizar: el cliente manda lo mismo en
    // los dos casos y no necesita distinguirlos.
    res.status(200).json(profile);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /students/:id/profile
router.get('/students/:id/profile', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { id: currentUserId, role } = req.user;

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    // Regla de pertenencia: lo ve el propio alumno, su profesor o un admin.
    // Para el alumno alcanza con comparar ids, sin ir a la base.
    if (role === 'STUDENT' && id !== currentUserId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const profile = await prisma.studentProfile.findUnique({
      where: { userId: id },
      include: {
        user: { select: PUBLIC_USER_FIELDS },
        coach: { select: PUBLIC_USER_FIELDS },
      },
    });

    // Para el profesor hay que mirar el perfil: es suyo solo si coachId es él.
    // Si el perfil no existe también es 403 (y no 404), para que un profesor no
    // pueda averiguar qué alumnos existen probando ids.
    if (role === 'COACH' && profile?.coachId !== currentUserId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (!profile) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    res.status(200).json(profile);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /students/:id/coach   body: { "coachId": "<uuid>" } o { "coachId": null }
router.patch('/students/:id/coach', auth, requireRole('ADMIN'), async (req, res) => {
  try {
    const { id } = req.params;
    const { coachId } = req.body ?? {};

    if (!UUID_REGEX.test(id)) {
      return res.status(404).json({ error: 'Student not found' });
    }
    // null es válido a propósito: es la forma de dejar al alumno sin profesor.
    // undefined no: un body vacío casi seguro es un error del cliente.
    if (coachId !== null && (typeof coachId !== 'string' || !UUID_REGEX.test(coachId))) {
      return res.status(400).json({ error: 'coachId must be a valid id or null' });
    }

    const student = await prisma.user.findUnique({
      where: { id },
      include: { studentProfile: true },
    });

    if (!student || student.role !== 'STUDENT') {
      return res.status(404).json({ error: 'Student not found' });
    }
    // El coachId vive en el perfil: sin perfil no hay dónde guardarlo. 409 porque el
    // pedido es correcto pero choca con el estado actual del recurso.
    if (!student.studentProfile) {
      return res
        .status(409)
        .json({ error: 'Student must create a profile before being assigned a coach' });
    }

    if (coachId !== null) {
      const coach = await prisma.user.findUnique({ where: { id: coachId } });

      // La FK solo garantiza que el usuario exista, no que sea profesor: eso lo
      // chequeamos acá. Sin esto se podría "asignar" otro alumno o un admin.
      if (!coach || coach.role !== 'COACH') {
        return res.status(400).json({ error: 'coachId must belong to a user with role COACH' });
      }
    }

    const profile = await prisma.studentProfile.update({
      where: { userId: id },
      data: { coachId },
      include: {
        user: { select: PUBLIC_USER_FIELDS },
        coach: { select: PUBLIC_USER_FIELDS },
      },
    });

    res.status(200).json(profile);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /coaches/me/students?page=1&limit=20
router.get('/coaches/me/students', auth, requireRole('COACH'), async (req, res) => {
  try {
    // Los query params siempre llegan como string (o undefined): hay que convertirlos.
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const requestedLimit =
      req.query.limit === undefined ? DEFAULT_PAGE_SIZE : Number(req.query.limit);

    if (!Number.isInteger(page) || page < 1) {
      return res.status(400).json({ error: 'page must be a positive integer' });
    }
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
      return res.status(400).json({ error: 'limit must be a positive integer' });
    }

    // Tope para que nadie pida limit=1000000 y nos haga traer la tabla entera.
    // Recortamos en vez de dar error; la respuesta dice qué limit se usó.
    const limit = Math.min(requestedLimit, MAX_PAGE_SIZE);
    const where = { coachId: req.user.id };

    // $transaction con un array corre las dos queries juntas y en la misma transacción,
    // así el total corresponde a los mismos datos que la página.
    const [profiles, total] = await prisma.$transaction([
      prisma.studentProfile.findMany({
        where,
        include: { user: { select: PUBLIC_USER_FIELDS } },
        // Desempate por userId: si dos alumnos se llaman igual, el orden sigue siendo
        // estable y nadie aparece en dos páginas (o en ninguna).
        orderBy: [{ user: { name: 'asc' } }, { userId: 'asc' }],
        // Paginación por offset: salteamos las páginas anteriores y tomamos una.
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.studentProfile.count({ where }),
    ]);

    const data = profiles.map(({ user, ...profile }) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      profile,
    }));

    res.status(200).json({ data, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /coaches/me/stats
router.get('/coaches/me/stats', auth, requireRole('COACH'), async (req, res) => {
  try {
    // Planillas que armó el sistema para los alumnos que hoy tiene este profesor. Las que
    // armó él mismo (source COACH) no cuentan: la métrica mide qué tan buena es la generación.
    const where = { source: 'AI', student: { studentProfile: { coachId: req.user.id } } };

    // Cinco COUNT en una transacción, así los números salen de la misma foto de los datos.
    const [total, approvedWithoutChanges, approvedWithChanges, rejected, pendingReview] =
      await prisma.$transaction([
        prisma.dailySheet.count({ where }),
        prisma.dailySheet.count({ where: { ...where, status: 'APPROVED', approvedWithoutChanges: true } }),
        prisma.dailySheet.count({ where: { ...where, status: 'APPROVED', approvedWithoutChanges: false } }),
        prisma.dailySheet.count({ where: { ...where, status: 'REJECTED' } }),
        prisma.dailySheet.count({ where: { ...where, status: 'PENDING_REVIEW' } }),
      ]);

    // El porcentaje es sobre las que ya revisó: una planilla pendiente todavía no es ni un
    // acierto ni un error del generador. Sin revisadas no hay porcentaje (null, no 0).
    const reviewed = approvedWithoutChanges + approvedWithChanges + rejected;
    const approvedWithoutChangesPct =
      reviewed === 0 ? null : Math.round((approvedWithoutChanges / reviewed) * 1000) / 10;

    res.status(200).json({
      total,
      approvedWithoutChanges,
      approvedWithChanges,
      rejected,
      pendingReview,
      approvedWithoutChangesPct,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
