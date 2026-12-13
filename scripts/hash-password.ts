// Prints a GATEWAY_USERS entry: npm run hash-password -- <username> <password>
import { hashPassword } from '../src/auth/passwords.ts';

const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.error('Usage: npm run hash-password -- <username> <password>');
  process.exit(1);
}
console.log(`${username.toLowerCase()}:${hashPassword(password)}`);
