// Usage: node scripts/hash-password.mjs <username> <password>
// Prints a "username:salt:hash" entry for the USERS environment variable.
// Join several entries with commas:  USERS=alice:...:...,bob:...:...
import crypto from 'node:crypto';

const [username, password] = process.argv.slice(2);
if (!username || !password || username.includes(':') || username.includes(',')) {
  console.error('Usage: node scripts/hash-password.mjs <username> <password>   (no ":" or "," in the username)');
  process.exit(1);
}
const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(password, salt, 64).toString('hex');
console.log(`${username}:${salt}:${hash}`);
