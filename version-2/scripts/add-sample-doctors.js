// Adds 24 made-up doctors. Safe to run again: anyone already there is skipped.
//   npx vercel@latest env run -e production -- node scripts/add-sample-doctors.js
// Nobody can log in as them: the addresses don't exist and the password is random and thrown away.
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { hashPassword } from '../server/auth.js';
import { openDb } from '../server/db.js';

const MON_SAT = [1, 2, 3, 4, 5, 6];
const split = (days) => days.flatMap((d) => [[d, 540, 780], [d, 960, 1140]]); // 9-1 and 4-7
const morning = (days) => days.map((d) => [d, 540, 840]); // 9-2
const evening = (days) => days.map((d) => [d, 900, 1200]); // 3-8

// name, specialization, years, fee, video, languages, hours, bio
export const DOCTORS = [
  ['Dr. Ananya Krishnan', 'General physician', 11, 400, true, 'English, Tamil, Hindi', split(MON_SAT), 'Fever, infections, diabetes and routine check-ups.'],
  ['Dr. Rohan Deshmukh', 'General physician', 6, 300, true, 'English, Marathi, Hindi', evening([0, ...MON_SAT]), 'Everyday illnesses, with evening hours all week.'],
  ['Dr. Kavya Shetty', 'Pediatrician', 13, 550, true, 'English, Kannada, Tulu', split(MON_SAT), 'Vaccinations, growth checks and childhood illnesses.'],
  ['Dr. Imtiaz Khan', 'Pediatrician', 8, 500, false, 'English, Urdu, Hindi', morning([0, 1, 2, 4, 6]), 'Newborn care, allergies and asthma in children.'],
  ['Dr. Sunita Agarwal', 'Gynecologist', 20, 800, true, 'English, Hindi', split([1, 2, 3, 4, 5]), 'Pregnancy care, PCOS and menopause.'],
  ['Dr. Lakshmi Prasad', 'Gynecologist', 9, 650, true, 'English, Telugu, Hindi', evening(MON_SAT), 'Period problems, fertility advice and routine screening.'],
  ['Dr. Arvind Subramanian', 'Cardiologist', 22, 1200, false, 'English, Tamil', morning([1, 2, 3, 4, 5]), 'Chest pain, heart rhythm problems and follow-up after surgery.'],
  ['Dr. Nisha Bhatt', 'Cardiologist', 12, 900, true, 'English, Gujarati, Hindi', split([1, 3, 5, 6]), 'Blood pressure, cholesterol and preventing heart disease.'],
  ['Dr. Karthik Reddy', 'Dermatologist', 7, 600, true, 'English, Telugu, Hindi', evening(MON_SAT), 'Acne, eczema and hair fall.'],
  ['Dr. Fatima Sayed', 'Dermatologist', 15, 750, true, 'English, Hindi, Marathi', split([1, 2, 4, 5]), 'Psoriasis, pigmentation and skin allergies.'],
  ['Dr. Harpreet Gill', 'Orthopedic', 17, 850, false, 'English, Punjabi, Hindi', split(MON_SAT), 'Knee, hip and back pain, and sports injuries.'],
  ['Dr. Manish Tiwari', 'Orthopedic', 10, 700, false, 'English, Hindi', morning(MON_SAT), 'Fractures, shoulder pain and arthritis.'],
  ['Dr. Shalini Menon', 'Dentist', 9, 450, false, 'English, Malayalam, Hindi', split(MON_SAT), 'Check-ups, fillings and root canals.'],
  ['Dr. Aditya Jain', 'Dentist', 5, 350, false, 'English, Hindi', evening([0, 1, 2, 3, 5, 6]), 'Cleaning, tooth pain and wisdom teeth.'],
  ['Dr. Debashish Ghosh', 'Neurologist', 19, 1100, true, 'English, Bengali, Hindi', morning([1, 2, 4, 5]), 'Migraine, seizures and care after a stroke.'],
  ['Dr. Pallavi Joshi', 'Psychiatrist', 14, 1000, true, 'English, Marathi, Hindi', evening([1, 2, 3, 4, 5]), 'Anxiety, depression and sleep problems, in unhurried visits.'],
  ['Dr. Samuel Mathew', 'Psychologist', 8, 800, true, 'English, Malayalam', split([1, 2, 3, 5, 6]), 'Talking therapy for stress, grief and relationships.'],
  ['Dr. Rekha Nambiar', 'Ophthalmologist', 16, 600, false, 'English, Malayalam, Tamil', morning(MON_SAT), 'Eye tests, cataracts and dry eyes.'],
  ['Dr. Yusuf Merchant', 'ENT specialist', 11, 600, false, 'English, Gujarati, Hindi', split(MON_SAT), 'Sinus trouble, ear infections and hearing loss.'],
  ['Dr. Geeta Chauhan', 'Endocrinologist', 18, 950, true, 'English, Hindi', morning([1, 3, 4, 5]), 'Diabetes, thyroid and hormone problems.'],
  ['Dr. Prakash Hegde', 'Gastroenterologist', 15, 900, true, 'English, Kannada, Hindi', split([1, 2, 4, 6]), 'Acidity, liver problems and long-lasting stomach pain.'],
  ['Dr. Tanvi Saxena', 'Pulmonologist', 10, 800, true, 'English, Hindi', evening([1, 2, 3, 5, 6]), 'Asthma, long-lasting cough and breathlessness.'],
  ['Dr. Bhaskar Naidu', 'Urologist', 21, 950, false, 'English, Telugu, Tamil', morning([1, 2, 3, 5]), 'Kidney stones, urine infections and prostate problems.'],
  ['Dr. Ishita Banerjee', 'Dietitian', 6, 400, true, 'English, Bengali, Hindi', split([1, 2, 3, 4, 5]), 'Meal plans for diabetes, weight and pregnancy.'],
];
const emailFor = (name) => `${name.replace('Dr. ', '').toLowerCase().replace(/ /g, '.')}@caretoken.example`;

export async function addSampleDoctors(db) {
  const locked = await hashPassword(randomBytes(32).toString('hex'));
  let added = 0;
  await db.tx(async (q) => {
    for (const [name, spec, years, fee, video, languages, hours, bio] of DOCTORS) {
      const [user] = await q.query(
        "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'doctor') ON CONFLICT (email) DO NOTHING RETURNING id",
        [name, emailFor(name), locked]);
      if (!user) continue;
      const [{ id }] = await q.query(
        `INSERT INTO doctors (user_id, specialization, experience, fee, bio, languages, booking_mode, offers_video)
         VALUES ($1, $2, $3, $4, $5, $6, 'instant', $7) RETURNING id`,
        [user.id, spec, years, fee, `${bio} (Sample profile, not a real doctor.)`, languages, video]);
      for (const [day, from, to] of hours) {
        await q.query('INSERT INTO working_hours (doctor_id, weekday, start_min, end_min) VALUES ($1, $2, $3, $4)', [id, day, from, to]);
      }
      added += 1;
    }
  });
  return added;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) { console.error('No DATABASE_URL, so there is no live database to add to. See the command at the top of this file.'); process.exit(1); }
  const db = await openDb({ url: process.env.DATABASE_URL, migrate: false });
  const count = async () => (await db.query('SELECT count(*)::int AS n FROM doctors'))[0].n;
  console.log(`Doctors before: ${await count()}`);
  console.log(`Added: ${await addSampleDoctors(db)}`);
  console.log(`Doctors now: ${await count()}`);
  await db.close();
}
