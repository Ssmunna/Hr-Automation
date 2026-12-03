import { createRoot } from 'react-dom/client';
import type { z } from 'zod';
import type { healthSchema } from '@saf/schemas';

type Health = z.infer<typeof healthSchema>;
const placeholder: Health = { status: 'ok', version: 'scaffold' };

createRoot(document.getElementById('root')!).render(<p>SAF · {placeholder.status}</p>);
