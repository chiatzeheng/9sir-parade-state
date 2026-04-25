'use strict';

/**
 * Quick test: Run the formatter against a known dataset and compare output.
 * Usage: node scripts/testFormatter.js
 */

const { generateParadeState } = require('../src/formatter');

// ── Test fixtures (matching the provided example) ────────────────────────────

const exercise = {
  id: 'test',
  name: 'RIFLE RANGE ROAD CAMP',
  abbreviation: 'RRRC',
  startDate: '090426',
  endDate: '110426',
  totalDays: 3,
  submitTime: '0800',
  opsRequirement: { comd: 1, cbt: 4, svc: 3 },
};

const personnel = [
  { id: 'p0', rank: '3SG',  name: 'TIMOTHY',   type: 'CBT', role: 'COMD'   },
  { id: 'p1', rank: 'LCP',  name: 'ETHAN',     type: 'CBT', role: 'ST CBT' },
  { id: 'p2', rank: 'LCP',  name: 'JERIEL',    type: 'CBT', role: 'ST CBT' },
  { id: 'p3', rank: 'LCP',  name: 'DIMAS',     type: 'CBT', role: 'ST CBT' },
  { id: 'p4', rank: 'LCP',  name: 'ROSHAN',    type: 'CBT', role: 'ST CBT' },
  { id: 'p5', rank: 'LCP',  name: 'RYAN',      type: 'CBT', role: 'ST CBT' },
  { id: 'p6', rank: 'CPL',  name: 'CHEE HONG', type: 'CBT', role: 'ST CBT' },
  { id: 'p7', rank: 'CPL',  name: 'KARTHIK',   type: 'CBT', role: 'ST CBT' },
  { id: 'p8', rank: 'CPL',  name: 'WANG KING', type: 'CBT', role: 'ST CBT' }, // on leave
  { id: 'p9', rank: 'CPL',  name: 'XIANGZHE',  type: 'CBT', role: 'ST CBT' }, // on MA
  { id: 'pa', rank: 'LCP',  name: 'DANISH',    type: 'SVC', role: 'ST SVC' },
  { id: 'pb', rank: 'LCP',  name: 'RUTHRESH',  type: 'SVC', role: 'ST SVC' },
  { id: 'pc', rank: 'LCP',  name: 'NAZMI',     type: 'SVC', role: 'ST SVC' },
  { id: 'pd', rank: 'LCP',  name: 'JORDAN',    type: 'SVC', role: 'ST SVC' },
  { id: 'pe', rank: 'LCP',  name: 'RITHVIK',   type: 'CBT', role: 'ST CBT' }, // has profile (CBT)
  { id: 'pf', rank: 'PTE',  name: 'ZHEN HUI',  type: 'SVC', role: 'ST SVC' },
];

const dailyState = {
  date: '110426',
  dayNumber: 3,
  attachments: [],
  detachments: [],
};

const personnelStatuses = [
  { personnelId: 'p8', status: 'LEAVE', leaveType: 'OL', leaveDateRange: '100426-110426' },
  { personnelId: 'p9', status: 'MA',    maTime: '10:30', maLocation: 'Raffles Medical Causeway Point' },
];

const medicalProfiles = [
  // JORDAN (SVC) — perm excuse upper limb
  { personnelId: 'pd', description: 'PERM EXCUSE UPPER LIMB',               isPermanent: true, dutyType: null, active: true },
  // RITHVIK (CBT) — perm excuse smoky
  { personnelId: 'pe', description: 'PERM EXCUSE SMOKY AND DUSTY ENVIRONMENT', isPermanent: true, dutyType: null, active: true },
  // ETHAN (CBT) — perm excuse diving
  { personnelId: 'p1', description: 'PERM EXCUSE DIVING',                       isPermanent: true, dutyType: null, active: true },
];

// ── Run ───────────────────────────────────────────────────────────────────────

const result = generateParadeState({ exercise, personnel, dailyState, personnelStatuses, medicalProfiles });

console.log('══════════════════════════════════════════════════════');
console.log('  FORMATTER TEST OUTPUT');
console.log('══════════════════════════════════════════════════════\n');
console.log(result);
console.log('\n══════════════════════════════════════════════════════');
console.log('  CHECKS');
console.log('══════════════════════════════════════════════════════');

const checks = [
  ['Contains unit name',       result.includes('RIFLE RANGE ROAD CAMP')],
  ['Contains date + time',     result.includes('110426 0800HRS')],
  ['Contains DAY 03/03',       result.includes('DAY 03/03')],
  ['Total Strength present',   result.includes('Total Strength:')],
  ['Current Strength 14',      result.includes('CURRENT STRENGTH: 14')],
  ['COMD 01/01',               result.includes('COMD: 01/01')],
  ['ST CBT section exists',    result.includes('ST CBT:')],
  ['ST SVC section exists',    result.includes('ST SVC:')],
  ['Status block 03',          result.includes('- Status: 03')],
  ['Jordan excuse (SVC)',       result.includes('LCP JORDAN, SVC (PERM EXCUSE UPPER LIMB)')],
  ['Rithvik excuse (CBT)',      result.includes('LCP RITHVIK, CBT (PERM EXCUSE SMOKY AND DUSTY ENVIRONMENT)')],
  ['Ethan excuse (CBT)',        result.includes('LCP ETHAN, CBT (PERM EXCUSE DIVING)')],
  ['Absent 02',                result.includes('ABSENT: 02')],
  ['Leave 01',                 result.includes('Leave/Off: 01')],
  ['Wang King on leave',       result.includes('CPL WANG KING')],
  ['MA 01',                    result.includes('MA: 01')],
  ['Xiangzhe on MA',           result.includes('CPL XIANGZHE')],
  ['MA time + location',       result.includes('10:30 at Raffles Medical Causeway Point')],
  ['RRRC ops line',            result.includes('RRRC:')],
  ['Dividers present',         result.includes('—————————————————')],
];

let passed = 0;
for (const [label, ok] of checks) {
  console.log(`  ${ok ? '✅' : '❌'}  ${label}`);
  if (ok) passed++;
}
console.log(`\n  ${passed}/${checks.length} checks passed`);
process.exit(passed === checks.length ? 0 : 1);
