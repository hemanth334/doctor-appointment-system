// Asks for the live site's private details, checks them with Gmail, then saves them in Vercel.
// Nothing is written to this computer. Run it again any time to change them: npm run online-details
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import nodemailer from 'nodemailer';

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

async function ask(question, fallback = '') {
  for (;;) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.on('SIGINT', () => process.exit(1));
    const answer = (await rl.question(question)).trim() || fallback;
    rl.close();
    if (isEmail(answer)) return answer;
    console.log('  That is not a full email address. Try again.');
  }
}

/** Reads without showing what is typed: one star for each character. */
function askHidden(question) {
  process.stdout.write(question);
  const { stdin } = process;
  stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
  return new Promise((done) => {
    let text = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') process.exit(1); // Ctrl+C
        if (ch === '\r' || ch === '\n') {
          stdin.off('data', onData); stdin.setRawMode(false); stdin.pause();
          process.stdout.write('\n');
          done(text);
          return;
        }
        if (ch === '\b' || ch === '\u007f') { if (text) { text = text.slice(0, -1); process.stdout.write('\b \b'); } }
        else if (/[a-z]/i.test(ch)) { text += ch; process.stdout.write('*'); }
      }
    };
    stdin.on('data', onData);
  });
}

// The value goes in through standard input, so it never appears in a command line.
function save(name, value) {
  const run = spawnSync(`npx -y vercel@latest env add ${name} production --sensitive --force --yes`, { shell: true, input: value, encoding: 'utf8' });
  if (run.status !== 0) { console.log(`Could not save ${name}. Tell Claude this step failed.`); process.exit(1); }
  console.log(`  Saved ${name}`);
}

console.log('\nThree questions. Press Enter after each. Ctrl+C stops without saving.\n');
const gmail = await ask('1. Gmail address that sends the clinic emails: ');
for (;;) {
  const password = await askHidden('2. The 16-letter app password (shown as stars; right-click to paste): ');
  if (password.length !== 16) { console.log(`  That was ${password.length} letters. An app password has 16. Try again.`); continue; }
  console.log('  Checking with Gmail...');
  try {
    await nodemailer.createTransport({ service: 'gmail', auth: { user: gmail, pass: password }, connectionTimeout: 15000 }).verify();
  } catch (err) {
    console.log(err.code === 'EAUTH'
      ? `  Gmail said no. Check that the app password was made for ${gmail}, then try again.`
      : `  Could not reach Gmail (${err.code || 'unknown problem'}). Check your internet connection, then try again.`);
    continue;
  }
  console.log('  Gmail accepted it.');
  const admin = await ask(`3. Email for your admin login (Enter to use ${gmail}): `, gmail);
  console.log('\nSaving to Vercel, about 20 seconds...');
  save('GMAIL_USER', gmail);
  save('GMAIL_APP_PASSWORD', password);
  save('ADMIN_EMAIL', admin.toLowerCase());
  break;
}
console.log('\nALL DONE. Go back to Claude and say "done".\n');
process.exit(0);
