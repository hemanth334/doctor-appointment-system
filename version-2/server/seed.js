import { randomBytes } from 'node:crypto';
import { hashPassword } from './auth.js';
import { addDays, clinicNow, weekday } from './time.js';

export const DEMO_LOGINS = {
  patient: 'asha@demo.test',
  doctor: 'meera@demo.test',
  approvals: 'rahul@demo.test',
  admin: 'admin@demo.test',
};
/** Works for the four demo accounts above. They only exist when DEMO_MODE is on. */
export const DEMO_PASSWORD = 'caretoken-demo';

const weekdays = [1, 2, 3, 4, 5, 6];
const split = (days) => days.flatMap((d) => [[d, 540, 780], [d, 960, 1140]]); // 9-1 and 4-7
const straight = (days, from, to) => days.map((d) => [d, from, to]);

// The first five are the doctors from version 1.
const DOCTORS = [
  { name: 'Dr. Rahul Sharma', email: DEMO_LOGINS.approvals, spec: 'Cardiologist', exp: 15, fee: 800, mode: 'approval', video: true, langs: 'English, Hindi', hours: split(weekdays), bio: 'Looks after blood pressure, chest pain and heart rhythm problems. Bring any past ECG reports.' },
  { name: 'Dr. Neha Kapoor', email: 'neha@demo.test', spec: 'Dermatologist', exp: 10, fee: 600, mode: 'instant', video: true, langs: 'English, Hindi, Punjabi', hours: split(weekdays), bio: 'Treats acne, eczema, hair fall and skin allergies. Video visits suit most follow-ups.' },
  { name: 'Dr. Ajay Verma', email: 'ajay@demo.test', spec: 'Neurologist', exp: 12, fee: 900, mode: 'approval', video: false, langs: 'English, Hindi', hours: straight([1, 3, 5, 6], 600, 960), bio: 'Sees patients with migraine, seizures and nerve pain. Reads each request before accepting it.' },
  { name: 'Dr. Priya Sen', email: 'priya@demo.test', spec: 'Dentist', exp: 8, fee: 500, mode: 'instant', video: false, langs: 'English, Bengali, Hindi', hours: split([1, 2, 4, 5, 6]), bio: 'Check-ups, fillings and root canals, with extra time for nervous patients.' },
  { name: 'Dr. Vikram Rao', email: 'vikram@demo.test', spec: 'Orthopedic', exp: 18, fee: 1000, mode: 'walkin', cap: 25, video: false, langs: 'English, Kannada, Telugu', hours: straight(weekdays, 600, 840), bio: 'Knee, back and sports injuries. Walk in with a token, no fixed time needed.' },
  { name: 'Dr. Meera Iyer', email: DEMO_LOGINS.doctor, spec: 'General physician', exp: 14, fee: 400, mode: 'walkin', cap: 40, video: false, langs: 'English, Tamil, Hindi', hours: straight([0, ...weekdays], 540, 1260), bio: 'Fever, infections, diabetes and routine check-ups. A good first stop if you are not sure who to see.' },
  { name: 'Dr. Arjun Nair', email: 'arjun@demo.test', spec: 'Pediatrician', exp: 9, fee: 550, mode: 'instant', video: true, langs: 'English, Malayalam, Hindi', hours: split([0, 1, 2, 3, 5]), bio: 'Vaccinations, growth checks and childhood illness, from newborns to teenagers.' },
  { name: 'Dr. Sana Qureshi', email: 'sana@demo.test', spec: 'Gynecologist', exp: 16, fee: 750, mode: 'instant', video: true, langs: 'English, Urdu, Hindi', hours: split(weekdays), bio: 'Pregnancy care, PCOS and routine screening, in a private and unhurried clinic.' },
];
const PATIENTS = ['Asha Patel', 'Kiran Joshi', 'Farhan Ali', 'Divya Menon', 'Suresh Pillai', 'Ritu Malhotra', 'Tenzin Dorje', 'Lakshmi Reddy', 'Manoj Das', 'Grace Thomas', 'Imran Sheikh', 'Pooja Kulkarni'];
const COMMENTS = [[5, 'Explained everything clearly and never rushed me.'], [4, 'Good advice. The visit started a few minutes late.'], [5, 'Very kind with my mother. We will come back.'], [4, 'Helpful, and the follow-up plan was easy to understand.'], [5, 'Got an answer in one visit.'], [3, 'Fine overall, but I had hoped for more time.']];

export async function seedDemo(db) {
  const demoHash = await hashPassword(DEMO_PASSWORD);
  // Nobody can sign in to the other sample accounts: their password is random and thrown away.
  const lockedHash = await hashPassword(randomBytes(32).toString('hex'));
  const today = clinicNow().date;

  await db.tx(async (q) => {
    const addUser = async (name, email, role) => (await q.query(
      'INSERT INTO users (name, email, password_hash, role, phone) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [name, email, Object.values(DEMO_LOGINS).includes(email) ? demoHash : lockedHash, role, '']))[0].id;

    await addUser('Clinic admin', DEMO_LOGINS.admin, 'admin');
    const doctors = [];
    for (const d of DOCTORS) {
      const userId = await addUser(d.name, d.email, 'doctor');
      const [{ id }] = await q.query(
        `INSERT INTO doctors (user_id, specialization, experience, fee, bio, languages, booking_mode, offers_video, daily_capacity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [userId, d.spec, d.exp, d.fee, d.bio, d.langs, d.mode, d.video, d.cap || 30]);
      for (const [day, from, to] of d.hours) {
        await q.query('INSERT INTO working_hours (doctor_id, weekday, start_min, end_min) VALUES ($1, $2, $3, $4)', [id, day, from, to]);
      }
      doctors.push({ ...d, id });
    }
    const patients = [];
    for (const name of PATIENTS) {
      patients.push(await addUser(name, name === PATIENTS[0] ? DEMO_LOGINS.patient : `${name.split(' ')[0].toLowerCase()}@demo.test`, 'patient'));
    }

    const add = async (a) => {
      const [{ id }] = await q.query(
        `INSERT INTO appointments (patient_id, doctor_id, date, start_min, queue_no, status, reason, notes, fee, payment_status, created_at)
         VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $3::date - interval '2 days') RETURNING id`,
        [a.patient, a.doctor.id, a.date, a.start ?? null, a.token ?? null, a.status, a.reason || '', a.notes || '', a.doctor.fee, a.paid ? 'paid' : 'unpaid']);
      if (a.paid) await q.query("INSERT INTO payments (appointment_id, amount, provider, reference, status) VALUES ($1, $2, 'test', $3, 'paid')", [id, a.doctor.fee, `TEST-SEED${id}`]);
      if (a.review) await q.query('INSERT INTO reviews (appointment_id, rating, comment, created_at) VALUES ($1, $2, $3, $4::date + interval \'1 day\')', [id, ...a.review, a.date]);
    };
    const openDays = (doctor, step) => {
      const found = [];
      for (let i = step; Math.abs(i) < 40; i += step) {
        const date = addDays(today, i);
        if (doctor.hours.some(([d]) => d === weekday(date))) found.push(date);
      }
      return found;
    };
    const [rahul, neha, , priya, , meera] = doctors;
    const [asha, ...others] = patients;

    // A month of finished visits, so the reports have something to show.
    let n = 0;
    for (let back = 29; back >= 1; back -= 1) {
      const date = addDays(today, -back);
      for (const doctor of doctors) {
        const sessions = doctor.hours.filter(([d]) => d === weekday(date));
        if (!sessions.length) continue;
        const visits = (back * 3 + doctor.id * 5) % 4;
        for (let i = 0; i < visits; i += 1) {
          n += 1;
          const status = n % 11 === 0 ? 'no_show' : 'completed';
          await add({
            doctor, date, status, patient: others[(back + doctor.id + i * 3) % others.length],
            ...(doctor.mode === 'walkin' ? { token: i + 1 } : { start: sessions[0][1] + i * 60 }),
            paid: status === 'completed' && n % 3 !== 0,
            review: status === 'completed' && n % 4 === 0 ? COMMENTS[(n / 4) % COMMENTS.length] : null,
          });
        }
      }
    }

    // Today's queue at Dr. Iyer's: token 2 is inside and Asha holds token 5.
    const queue = [others[0], others[1], others[2], others[3], asha, others[4], others[5]];
    const reasons = ['Fever since Sunday', 'Sugar level check', 'Sore throat', 'Follow-up on blood test', 'Headache for three days', 'Cough', 'Back pain'];
    for (const [i, patient] of queue.entries()) {
      await add({ patient, doctor: meera, date: today, token: i + 1, reason: reasons[i], paid: i < 2, status: ['completed', 'in_progress'][i] || 'confirmed' });
    }

    // Asha's other appointments, one in each state worth seeing.
    await add({ patient: asha, doctor: neha, date: openDays(neha, 1)[1], start: 630, status: 'confirmed', reason: 'Rash on my arm' });
    await add({ patient: asha, doctor: rahul, date: openDays(rahul, 1)[2], start: 600, status: 'pending', reason: 'Blood pressure has been high' });
    await add({ patient: asha, doctor: priya, date: openDays(priya, -1)[3], start: 990, status: 'completed', reason: 'Tooth pain', paid: true, notes: 'Small cavity filled on the lower left side.\nAvoid very cold drinks for a week. Come back in six months for a check-up.' });
    await add({ patient: others[6], doctor: rahul, date: openDays(rahul, 1)[0], start: 570, status: 'pending', reason: 'Chest feels tight when I climb stairs' });
    await add({ patient: others[7], doctor: rahul, date: openDays(rahul, 1)[1], start: 1020, status: 'pending', reason: 'Second opinion on an ECG' });
    await add({ patient: others[8], doctor: rahul, date: openDays(rahul, 1)[0], start: 660, status: 'confirmed', reason: 'Yearly heart check' });
  });
}
