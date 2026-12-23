CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('patient', 'doctor', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS doctors (
  id             SERIAL PRIMARY KEY,
  user_id        INT NOT NULL UNIQUE REFERENCES users(id),
  specialization TEXT NOT NULL,
  experience     INT NOT NULL CHECK (experience >= 0),
  fee            INT NOT NULL CHECK (fee >= 0),
  bio            TEXT NOT NULL DEFAULT '',
  languages      TEXT NOT NULL DEFAULT '',
  booking_mode   TEXT NOT NULL DEFAULT 'instant' CHECK (booking_mode IN ('instant', 'approval', 'walkin')),
  offers_video   BOOLEAN NOT NULL DEFAULT FALSE,
  daily_capacity INT NOT NULL DEFAULT 30 CHECK (daily_capacity > 0),
  active         BOOLEAN NOT NULL DEFAULT TRUE
);

-- Times are minutes after midnight, in the clinic's time zone. Weekday 0 is Sunday.
CREATE TABLE IF NOT EXISTS working_hours (
  id        SERIAL PRIMARY KEY,
  doctor_id INT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  weekday   INT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_min INT NOT NULL CHECK (start_min >= 0),
  end_min   INT NOT NULL CHECK (end_min <= 1440),
  CHECK (start_min < end_min)
);

CREATE TABLE IF NOT EXISTS days_off (
  doctor_id INT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  date      DATE NOT NULL,
  PRIMARY KEY (doctor_id, date)
);

CREATE TABLE IF NOT EXISTS appointments (
  id             SERIAL PRIMARY KEY,
  patient_id     INT NOT NULL REFERENCES users(id),
  doctor_id      INT NOT NULL REFERENCES doctors(id),
  date           DATE NOT NULL,
  start_min      INT,
  queue_no       INT,
  visit_type     TEXT NOT NULL DEFAULT 'clinic' CHECK (visit_type IN ('clinic', 'video')),
  video_room     TEXT,
  status         TEXT NOT NULL CHECK (status IN
                   ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'rejected', 'no_show')),
  status_note    TEXT NOT NULL DEFAULT '',
  reason         TEXT NOT NULL DEFAULT '',
  notes          TEXT NOT NULL DEFAULT '',
  fee            INT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  reminded_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((start_min IS NULL) <> (queue_no IS NULL))
);

-- The database itself refuses double bookings, whatever the application does.
CREATE UNIQUE INDEX IF NOT EXISTS one_booking_per_slot ON appointments (doctor_id, date, start_min)
  WHERE start_min IS NOT NULL AND status NOT IN ('cancelled', 'rejected');
CREATE UNIQUE INDEX IF NOT EXISTS one_place_at_a_time ON appointments (patient_id, date, start_min)
  WHERE start_min IS NOT NULL AND status NOT IN ('cancelled', 'rejected');
CREATE UNIQUE INDEX IF NOT EXISTS one_token_per_day ON appointments (patient_id, doctor_id, date)
  WHERE queue_no IS NOT NULL AND status IN ('confirmed', 'in_progress');
CREATE UNIQUE INDEX IF NOT EXISTS unique_token ON appointments (doctor_id, date, queue_no)
  WHERE queue_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS appointments_by_patient ON appointments (patient_id, date);

CREATE TABLE IF NOT EXISTS payments (
  id             SERIAL PRIMARY KEY,
  appointment_id INT NOT NULL UNIQUE REFERENCES appointments(id),
  amount         INT NOT NULL,
  provider       TEXT NOT NULL,
  reference      TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('paid', 'refunded')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reviews (
  appointment_id INT PRIMARY KEY REFERENCES appointments(id),
  rating         INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment        TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS emails (
  id         SERIAL PRIMARY KEY,
  recipient  TEXT NOT NULL,
  subject    TEXT NOT NULL,
  body       TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'not_sent')),
  attempts   INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A failed email waits before the next try, and two copies of the server never send the same one.
ALTER TABLE emails ADD COLUMN IF NOT EXISTS next_try_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Someone proving an email address is theirs: a new account, or a forgotten password.
-- No account exists until the code is entered. code_hash is empty when there is nothing to match.
CREATE TABLE IF NOT EXISTS email_checks (
  token_hash    TEXT PRIMARY KEY,
  purpose       TEXT NOT NULL CHECK (purpose IN ('signup', 'reset')),
  email         TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  phone         TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  code_hash     TEXT,
  attempts      INT NOT NULL DEFAULT 0,
  sent_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);

-- Counts tries in the database, so the limits hold however many copies of the server run.
CREATE TABLE IF NOT EXISTS rate_limits (
  key      TEXT PRIMARY KEY,
  count    INT NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);
