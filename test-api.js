import 'dotenv/config';
import { readFileSync } from 'fs';

const fileBuffer = readFileSync('./test-cat.jpg');
const boundary = '----TestBoundary12345';

const body = Buffer.concat([
  Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="test-cat.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
  fileBuffer,
  Buffer.from(`\r\n--${boundary}--\r\n`),
]);

const res = await fetch('http://localhost:3000/api/analyze', {
  method: 'POST',
  headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
  body,
});

const data = await res.json();
console.log(JSON.stringify(data, null, 2));
