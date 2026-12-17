-- Escuela de Evangelismo · esquema de la base de datos (Cloudflare D1)

CREATE TABLE IF NOT EXISTS modules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  video_key TEXT,
  video_type TEXT,
  video_size INTEGER,
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  pin_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  last_login TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('bizum', 'transferencia', 'efectivo', 'otro')),
  amount_cents INTEGER NOT NULL DEFAULT 0,
  reference TEXT NOT NULL DEFAULT '',
  paid_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS progress (
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  position_sec REAL NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (student_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('student', 'admin')),
  student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS testimonials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lessons_module ON lessons(module_id, position);
CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
CREATE INDEX IF NOT EXISTS idx_attempts ON login_attempts(ip, kind, at);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON sessions(student_id);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('academy_name', 'Escuela de Evangelismo'),
  ('welcome', 'Clases en vídeo y audio para aprender a compartir el Evangelio. Entra con tu PIN personal.'),
  ('intro', 'Este curso es para ti si quieres aprender a compartir tu fe con claridad, amor y valentía.

En cada módulo encontrarás clases en vídeo y audio, con apuntes para repasar. Puedes verlas a tu ritmo, desde el móvil o el ordenador, y la app recuerda por dónde vas.'),
  ('learn', 'Qué es el Evangelio y cómo explicarlo con sencillez
Cómo contar tu testimonio en pocos minutos
Cómo empezar una conversación sobre la fe sin miedo
Cómo responder a las preguntas más comunes
Cómo acompañar a una persona después de aceptar a Cristo'),
  ('audience', 'Creyentes que quieren compartir su fe y no saben por dónde empezar
Líderes y equipos de evangelismo de la iglesia
Quien busca formarse con un método claro, práctico y bíblico'),
  ('teacher', ''),
  ('faq', '¿Cuánto tiempo tengo para ver las clases?
Las clases quedan guardadas y puedes verlas a tu ritmo, cuando quieras.

¿Puedo verlas desde el móvil?
Sí. Funciona en el móvil, la tablet y el ordenador, y se puede instalar como una app.

¿Cómo recibo mi PIN?
Cuando se confirme tu pago, te lo enviamos por WhatsApp.

¿Puedo compartir mi PIN?
El PIN es personal y funciona como máximo en 3 dispositivos a la vez.'),
  ('price', '30 €'),
  ('bizum', '600 000 000'),
  ('iban', 'ES00 0000 0000 0000 0000 0000'),
  ('holder', 'Nombre del titular'),
  ('whatsapp', '34600000000');
