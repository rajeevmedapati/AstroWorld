/**
 * ASTROWORLD — Phase 9 Canonical Engine Convergence Contract
 *
 * The frontend engine directory must remain compatibility-only. Calculation
 * truth belongs to @astroworld/shared so precision fixes cannot diverge between
 * the browser and backend paths.
 */

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd(), '..');
const indexPath = path.join(root, 'frontend', 'src', 'engine', 'index.ts');
const content = fs.readFileSync(indexPath, 'utf8');

let passed = 0;
let failed = 0;

if (content.includes("export * from '@astroworld/shared';") && content.includes('detectRegionalChartStyle')) {
  passed++;
  console.log('✅ Frontend engine bridge delegates calculation truth to @astroworld/shared');
} else {
  failed++;
  console.error('❌ Frontend engine bridge is not correctly delegated to @astroworld/shared');
}

console.log('\n==================================================');
console.log('PHASE 9 ENGINE CONVERGENCE CONTRACT: ' + passed + ' PASSED | ' + failed + ' FAILED');
console.log('==================================================');

if (failed > 0) process.exitCode = 1;
