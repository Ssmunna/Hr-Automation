import { buildApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
buildApp().listen(port, '127.0.0.1', () => console.log(`saf-api listening on 127.0.0.1:${port}`));
