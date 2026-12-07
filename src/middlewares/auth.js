import jwt from 'jsonwebtoken';

// Autenticación: "¿quién sos?". Si el token es válido deja los datos del usuario en
// req.user para los handlers que siguen; si no, corta con 401.
export function auth(req, res, next) {
  const header = req.headers.authorization;

  // Formato estándar: "Authorization: Bearer <token>".
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid token' });
  }

  const token = header.slice('Bearer '.length);

  try {
    // algorithms fija qué algoritmo aceptamos. Sin esto, un atacante podría mandar
    // un token con "alg": "none" (sin firma) u otro algoritmo y engañar a la verificación.
    // verify también chequea la expiración (exp) y lanza si el token venció.
    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });

    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Autorización: "¿tenés permiso?". Es una función que *devuelve* un middleware, así
// cada ruta elige qué roles acepta: requireRole('COACH', 'ADMIN').
// Va siempre después de auth, que es quien carga req.user.
export function requireRole(...roles) {
  return (req, res, next) => {
    // 403 y no 401: sabemos quién es (el token es válido), pero no puede hacer esto.
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}
