import crypto from 'node:crypto';

const ALGORITHM = 'pbkdf2_sha512';
const DEFAULT_ITERATIONS = 310_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const MIN_ITERATIONS = 100_000;

export function hashPassword(password: string, iterations = DEFAULT_ITERATIONS): string {
  if (typeof password !== 'string' || password.length < 6) {
    throw new Error('Password must be a string with at least 6 characters.');
  }
  const safeIterations = Math.max(MIN_ITERATIONS, Math.floor(iterations));
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = crypto
    .pbkdf2Sync(password, salt, safeIterations, KEY_BYTES, 'sha512')
    .toString('hex');
  return `${ALGORITHM}$${safeIterations}$${salt}$${derived}`;
}

export function isValidPasswordHash(storedHash: string): boolean {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4) return false;
  const [algo, iterRaw, saltHex, hashHex] = parts;
  if (algo !== ALGORITHM) return false;
  if (!iterRaw || !/^\d+$/.test(iterRaw)) return false;
  const iterations = Number.parseInt(iterRaw, 10);
  if (!Number.isFinite(iterations) || iterations < MIN_ITERATIONS || iterations > 5_000_000) {
    return false;
  }
  if (!saltHex || !/^[0-9a-f]{32,128}$/i.test(saltHex)) return false;
  if (!hashHex || !/^[0-9a-f]{64,128}$/i.test(hashHex)) return false;
  return true;
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof password !== 'string' || !isValidPasswordHash(storedHash)) {
      resolve(false);
      return;
    }

    const parts = storedHash.split('$');
    const iterRaw = parts[1];
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!iterRaw || !saltHex || !expectedHex) {
      resolve(false);
      return;
    }

    const iterations = Number.parseInt(iterRaw, 10);
    const expectedBuf = Buffer.from(expectedHex, 'hex');

    crypto.pbkdf2(password, saltHex, iterations, expectedBuf.length, 'sha512', (err, derived) => {
      if (err || derived.length !== expectedBuf.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derived, expectedBuf));
    });
  });
}
