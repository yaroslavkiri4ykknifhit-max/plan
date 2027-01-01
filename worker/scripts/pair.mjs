// Run only on the owner's trusted device. The pairing code decrypts data;
// the derived token authenticates HTTP requests. They are not interchangeable.
import { randomBytes, createHash } from 'node:crypto';
const code = randomBytes(32).toString('base64url');
const token = createHash('sha256').update('hod27-auth:'+code,'utf8').digest('base64url');
console.log('Код подключения (сохранить приватно; вводить в планере):');
console.log(code);
console.log('\nSYNC_TOKEN (передать только через wrangler secret put):');
console.log(token);
