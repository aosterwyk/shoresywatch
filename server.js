// Updates the copy on disk, then starts the app, so the app that runs is the new one.
import { update } from './lib/update.js';

await update(new URL('./', import.meta.url));
await import('./lib/app.js');
