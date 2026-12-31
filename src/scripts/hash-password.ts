import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { hashPassword } from '../security/password.js';

async function main(): Promise<void> {
  const argPassword = process.argv[2];

  if (argPassword) {
    console.log(hashPassword(argPassword));
    return;
  }

  const rl = readline.createInterface({ input, output });
  try {
    const password = await rl.question('Enter password to hash (min 6 chars): ');
    if (!password || password.length < 6) {
      console.error('Error: password must be at least 6 characters.');
      process.exitCode = 1;
      return;
    }
    console.log('\nPassword hash (safe for SEED_USERS_JSON):');
    console.log(hashPassword(password));
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
