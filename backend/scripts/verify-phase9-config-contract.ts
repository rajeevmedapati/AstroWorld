/**
 * ASTROWORLD — Phase 9 Configuration Contract
 */

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd(), '..');
const supabase = fs.readFileSync(path.join(root, 'backend/src/services/supabaseService.ts'), 'utf8');
const server = fs.readFileSync(path.join(root, 'backend/src/server.ts'), 'utf8');
const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');

const checks: Array<[string, boolean, string]> = [
  [
    'Backend uses server-only Supabase service key',
    supabase.includes('SUPABASE_SERVICE_ROLE_KEY') &&
      !supabase.includes('VITE_SUPABASE_ANON_KEY'),
    'Privileged backend operations must never downgrade to browser anonymous credentials.',
  ],
  [
    'Readiness exposes database configuration',
    server.includes('isSupabaseConfigured') && server.includes('databaseConfigured') && server.includes('corsConfigured'),
    'Database configuration must affect readiness.',
  ],
  [
    'Server contains no embedded database password',
    !server.includes('prod_secure_pass') && !server.includes('staging_secret'),
    'Database connection strings must be supplied by environment configuration.',
  ],
  [
    'Production CORS is externally configurable',
    example.includes('CORS_ORIGINS') && example.includes('PUBLIC_WEB_ORIGIN'),
    'Production deployments need explicit browser origin configuration.',
  ],
];

let passed = 0;
let failed = 0;
for (const [name, pass, detail] of checks) {
  if (pass) {
    passed++;
    console.log('✅ ' + name);
  } else {
    failed++;
    console.error('❌ ' + name + ' — ' + detail);
  }
}

console.log('\n==================================================');
console.log('PHASE 9 CONFIG CONTRACT: ' + passed + ' PASSED | ' + failed + ' FAILED');
console.log('==================================================');
if (failed > 0) process.exitCode = 1;
