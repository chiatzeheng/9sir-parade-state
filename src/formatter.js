'use strict';

/**
 * Parade State Formatter
 *
 * Generates the Singapore Army parade state text format.
 * All logic is pure — no Firebase calls, easy to unit test.
 */

// ── Utilities ─────────────────────────────────────────────────────────────────

/** Zero-pad a number to 2 digits */
function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Format a COMD/CBT/SVC strength tuple */
function fmt(comd, cbt, svc) {
  return `(${pad2(comd)}/${pad2(cbt)}/${pad2(svc)})`;
}

/** Parse a DDMMYY string to a Date object */
function parseDate(dateStr) {
  const day = parseInt(dateStr.slice(0, 2), 10);
  const month = parseInt(dateStr.slice(2, 4), 10) - 1;
  const year = 2000 + parseInt(dateStr.slice(4, 6), 10);
  return new Date(year, month, day);
}

/** Check if a DDMMYY date falls on a weekend */
function isWeekend(dateStr) {
  const d = parseDate(dateStr);
  return d.getDay() === 0 || d.getDay() === 6;
}

// ── Dividers (using em-dashes to match the format exactly) ───────────────────
const DIV_LONG  = '—————————————————';  // 17 em-dashes (between sections)
const DIV_SHORT = '———————————————';    // 15 em-dashes (before Status block)

// ── Main Formatter ────────────────────────────────────────────────────────────

/**
 * Generate the complete parade state text.
 *
 * @param {object} p
 * @param {object}   p.exercise          - Exercise document
 * @param {Array}    p.personnel         - All personnel documents for this exercise
 * @param {object}   p.dailyState        - Daily state document (date, dayNumber, attachments, detachments)
 * @param {Array}    p.personnelStatuses - Status docs for this date (one per person)
 * @param {Array}    p.medicalProfiles   - All active medical profile docs (across all personnel)
 * @returns {string}
 */
function generateParadeState({ exercise, personnel, dailyState, personnelStatuses, medicalProfiles }) {
  const { date } = dailyState;
  const weekend = isWeekend(date);

  // ── Build lookup maps ──────────────────────────────────────────────────────
  const statusMap = {};
  for (const s of personnelStatuses) {
    statusMap[s.personnelId] = s;
  }

  /** Active profiles grouped by personnelId */
  const profileMap = {};
  for (const p of medicalProfiles) {
    if (!p.active) continue;
    if (!profileMap[p.personnelId]) profileMap[p.personnelId] = [];
    profileMap[p.personnelId].push(p);
  }

  // ── Categorise personnel ───────────────────────────────────────────────────
  const present   = { comd: [], cbt: [], svc: [] };
  const statusPpl = [];   // present soldiers who have active medical profiles
  const absent    = { ufd: [], leave: [], rsi: [], rso: [], ma: [], other: [] };
  const total     = { comd: 0, cbt: 0, svc: 0 };

  // ── Apply Shift / HOTO Logic ───────────────────────────────────────────────
  if (exercise.exerciseType === 'DAILY_OPS') {
    const activeTeam = dailyState.activeTeam || 'BOTH';
    personnel = personnel.filter(p => {
      if (!p.shiftGroup || p.shiftGroup === 'ALL') return !weekend;
      if (activeTeam === 'BOTH') return true;
      return p.shiftGroup === activeTeam;
    });
  }

  for (const person of personnel) {
    const profiles = profileMap[person.id] || [];
    const hasESI   = profiles.some(p => p.dutyType === 'ESI');

    // ESI weekend fallback to OFF if no explicit status
    const s = statusMap[person.id] || (hasESI && weekend ? { status: 'LEAVE', leaveType: 'OFF', leaveDateRange: date } : { status: 'PRESENT' });
    const status = s.status;

    // Contribute to total strength regardless of status
    if      (person.role === 'COMD')   total.comd++;
    else if (person.type === 'CBT')    total.cbt++;
    else                               total.svc++;

    if (status === 'PRESENT') {
      if      (person.role === 'COMD') present.comd.push(person);
      else if (person.type === 'CBT') present.cbt.push(person);
      else                            present.svc.push(person);

      // Include in Status block if they have active profiles
      if (profiles.length > 0) statusPpl.push({ person, profiles });

    } else if (status === 'UFD')   { absent.ufd.push({ person, s });
    } else if (status === 'LEAVE') { absent.leave.push({ person, s });
    } else if (status === 'RSI')   { absent.rsi.push({ person, s });
    } else if (status === 'RSO')   { absent.rso.push({ person, s });
    } else if (status === 'MA')    { absent.ma.push({ person, s });
    } else                         { absent.other.push({ person, s }); }
  }

  // ── Compute aggregates ─────────────────────────────────────────────────────
  const presCount  = { comd: present.comd.length, cbt: present.cbt.length, svc: present.svc.length };
  const currStr    = presCount.comd + presCount.cbt + presCount.svc;
  const totalStr   = total.comd + total.cbt + total.svc;
  const totalAbs   = absent.ufd.length + absent.leave.length + absent.rsi.length +
                     absent.rso.length + absent.ma.length + absent.other.length;
  const rsiRso     = absent.rsi.length + absent.rso.length;
  const opsReq     = exercise.opsRequirement;
  const opsTotal   = opsReq.comd + opsReq.cbt + opsReq.svc;

  // ── Build output ───────────────────────────────────────────────────────────
  const L = [];    // lines array
  const push = (...args) => L.push(...args);

  // Header
  push(`${exercise.name} PARADE STATE`);
  push(`${date} ${exercise.submitTime}HRS`);
  if (exercise.totalDays) {
    push(`DAY ${pad2(dailyState.dayNumber)}/${pad2(exercise.totalDays)}`);
  } else {
    push(`DAY ${pad2(dailyState.dayNumber)}`);
  }
  push(`Total Strength: ${fmt(total.comd, total.cbt, total.svc)}`);
  push('', DIV_LONG, '');

  // Attachments
  const atts = dailyState.attachments || [];
  push(`ATTACHMENTS: ${pad2(atts.length)}`);
  for (const a of atts) {
    push(`${a.rank} ${a.name}, ${a.type}, ATTACHED FROM ${a.fromToUnit} (${a.startDate}-${a.endDate})`);
  }
  push('');

  // Detachments
  const dets = dailyState.detachments || [];
  push(`DETACHMENTS: ${pad2(dets.length)}`);
  for (const d of dets) {
    push(`${d.rank} ${d.name}, ${d.type}, DETACHED TO ${d.fromToUnit} (${d.startDate}-${d.endDate})`);
  }
  push('');

  // Ops Manpower
  push('Ops Manpower (Present strength/Ops Requirement)');
  push('');
  push(`${exercise.abbreviation}: ${fmt(presCount.comd, presCount.cbt, presCount.svc)}/${fmt(opsReq.comd, opsReq.cbt, opsReq.svc)} ${currStr}/${opsTotal}`);
  push('', DIV_LONG, '');

  // Current Strength
  push(`CURRENT STRENGTH: ${currStr}`);
  push(fmt(presCount.comd, presCount.cbt, presCount.svc));
  push('');

  // COMD section
  push(`COMD: ${pad2(presCount.comd)}/${pad2(total.comd)}`);
  for (const p of present.comd) push(`${p.rank} ${p.name}`);
  push('');

  // ST CBT section
  push(`ST CBT: ${pad2(presCount.cbt)}/${pad2(total.cbt)}`);
  for (const p of present.cbt) push(`${p.rank} ${p.name}`);
  push('');

  // ST SVC section
  push(`ST SVC: ${pad2(presCount.svc)}/${pad2(total.svc)}`);
  for (const p of present.svc) push(`${p.rank} ${p.name}`);
  push('');

  // Status (medical profiles of present soldiers)
  push(DIV_SHORT);
  push(`- Status: ${pad2(statusPpl.length)}`);
  if (statusPpl.length > 0) {
    push('');
    for (const { person, profiles } of statusPpl) {
      for (const prof of profiles) {
        push(`${person.rank} ${person.name}, ${person.type} (${prof.description})`);
      }
    }
  }
  push('');

  // Absent section
  push(`ABSENT: ${pad2(totalAbs)}`);
  push('');

  // UFD
  push(`UFD: ${pad2(absent.ufd.length)}`);
  push('');
  for (const { person, s } of absent.ufd) {
    push(`${person.rank} ${person.name}, ${person.type}, UFD`);
    push('');
  }

  // Leave/Off
  push(`Leave/Off: ${pad2(absent.leave.length)}`);
  push('');
  for (const { person, s } of absent.leave) {
    push(`${person.rank} ${person.name} , ${person.type}, ${s.leaveType}`);
    if (s.leaveDateRange) push(`(${s.leaveDateRange})`);
    push('');
  }

  // RSI/RSO
  push(`RSI/RSO: ${pad2(rsiRso)}`);
  push('');
  for (const { person, s } of [...absent.rsi, ...absent.rso]) {
    push(`${person.rank} ${person.name}, ${person.type}, ${s.status}`);
    if (s.status === 'RSO' && (s.maTime || s.maLocation)) {
      push(`${s.maTime || ''} ${s.maLocation || ''}`.trim());
    }
    push('');
  }

  // MA
  push(`MA: ${pad2(absent.ma.length)}`);
  push('');
  for (const { person, s } of absent.ma) {
    push(`${person.rank} ${person.name}, ${person.type}, MA`);
    push(`${date}, ${s.maTime} at ${s.maLocation}`);
    push('');
  }

  // Others
  push(`Others: ${pad2(absent.other.length)}`);
  if (absent.other.length > 0) {
    push('');
    for (const { person, s } of absent.other) {
      push(`${person.rank} ${person.name}, ${person.type}`);
      if (s && s.otherReason) push(s.otherReason);
      push('');
    }
  }

  return L.join('\n');
}

module.exports = { generateParadeState, isWeekend, parseDate, pad2 };
