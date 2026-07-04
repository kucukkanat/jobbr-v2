import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Load .env for the real OpenRouter key (no dotenv dependency — tiny parser).
try {
  const raw = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
  for (const line of raw.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, value] = m;
    if (key && !(key in process.env)) {
      process.env[key] = value!.replace(/^["']|["']$/g, '');
    }
  }
} catch {
  // .env optional in CI; tests will skip if key absent.
}
