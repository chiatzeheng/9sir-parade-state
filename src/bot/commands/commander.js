'use strict';

const { Markup } = require('telegraf');
const { getDocs, getDoc, setDoc, updateDoc, addDoc } = require('../../firebase');
const { requireCommander } = require('../auth');
const { generateParadeState } = require('../../formatter');

// ── Date helpers ───────────────────────────────────────────────────────────────
function getTodayDDMMYY() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2,'0')}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getFullYear()).slice(2)}`;
}

function parseDate(s) {
  return new Date(2000 + parseInt(s.slice(4,6)), parseInt(s.slice(2,4)) - 1, parseInt(s.slice(0,2)));
}

function computeDayNumber(startDate, today) {
  const diff = Math.floor((parseDate(today) - parseDate(startDate)) / 86400000) + 1;
  return Math.max(1, diff);
}

// ── Data fetcher ───────────────────────────────────────────────────────────────
async function getActiveExercise() {
  const configs = await getDocs('config');
  if (configs.length && configs[0].activeExerciseId) {
    const ex = await getDoc('exercises', configs[0].activeExerciseId);
    if (ex) return ex;
  }
  
  const opsConfig = await getDoc('opsConfig', 'main');
  if (!opsConfig) return null;
  return {
    id: 'OPS',
    name: opsConfig.unitName,
    abbreviation: opsConfig.abbreviation,
    startDate: opsConfig.startDate,
    totalDays: opsConfig.totalDays,
    submitTime: opsConfig.submitTime || '0800',
    opsRequirement: opsConfig.opsRequirement || { comd: 0, cbt: 0, svc: 0 },
    exerciseType: 'DAILY_OPS',
  };
}

async function buildParadeState(exercise, date) {
  const dayNumber = computeDayNumber(exercise.startDate, date);

  const [personnel, statuses, allProfiles, dailyStateRaw] = await Promise.all([
    getDocs('personnel', [['exerciseIds', 'array-contains', exercise.id]]),
    getDocs('statuses', [['exerciseId', '==', exercise.id], ['date', '==', date]]),
    getDocs('medicalProfiles'),
    getDoc('dailyState', `${exercise.id}_${date}`),
  ]);

  const personnelIds = new Set(personnel.map(p => p.id));
  const profiles = allProfiles.filter(p => personnelIds.has(p.personnelId) && p.active);

  const dailyState = {
    date,
    dayNumber,
    attachments: dailyStateRaw?.attachments || [],
    detachments: dailyStateRaw?.detachments || [],
  };

  return generateParadeState({ exercise, personnel, dailyState, personnelStatuses: statuses, medicalProfiles: profiles });
}

// ── Register all commander commands ───────────────────────────────────────────
function registerCommanderCommands(bot) {

  // /status ─ Today's attendance summary
  bot.command('status', requireCommander, async (ctx) => {
    const exercise = await getActiveExercise();
    if (!exercise) return ctx.reply('❌ No active exercise. Set one on the dashboard.');

    const today = getTodayDDMMYY();
    const [statuses, personnel, pending] = await Promise.all([
      getDocs('statuses', [['exerciseId', '==', exercise.id], ['date', '==', today]]),
      getDocs('personnel', [['exerciseIds', 'array-contains', exercise.id]]),
      getDocs('pendingReports', [['exerciseId', '==', exercise.id], ['date', '==', today], ['status', '==', 'PENDING']]),
    ]);

    const statusMap = Object.fromEntries(statuses.map(s => [s.personnelId, s.status]));
    const counts = {};
    for (const p of personnel) {
      const s = statusMap[p.id] || 'PRESENT';
      counts[s] = (counts[s] || 0) + 1;
    }

    const dayNum = computeDayNumber(exercise.startDate, today);

    await ctx.reply(
      `📊 *${exercise.name}*\n` +
      `📅 ${today} · DAY ${dayNum}/${exercise.totalDays}\n\n` +
      `✅ Present:  ${counts.PRESENT || 0}\n` +
      `🏥 MA:       ${counts.MA || 0}\n` +
      `🌡️ RSO:      ${counts.RSO || 0}\n` +
      `💊 RSI:      ${counts.RSI || 0}\n` +
      `🛌 UFD:      ${counts.UFD || 0}\n` +
      `🏖️ Leave:    ${counts.LEAVE || 0}\n` +
      (pending.length ? `\n⚠️ *${pending.length} pending approval(s)* — use /pending` : ''),
      { parse_mode: 'Markdown' }
    );
  });

  // /pending ─ Review pending trooper self-reports
  bot.command('pending', requireCommander, async (ctx) => {
    const exercise = await getActiveExercise();
    if (!exercise) return ctx.reply('❌ No active exercise.');

    const today = getTodayDDMMYY();
    const pending = await getDocs('pendingReports', [
      ['exerciseId', '==', exercise.id],
      ['date', '==', today],
      ['status', '==', 'PENDING'],
    ]);

    if (!pending.length) return ctx.reply('✅ No pending reports for today.');

    for (const report of pending) {
      let detail = '';
      if (report.reportType === 'MA')  detail = `\n⏰ ${report.maTime} · 📍 ${report.maLocation}`;
      if (report.reportType === 'RSO') detail = `\n⏰ ${report.maTime} · 📍 ${report.maLocation}`;
      if (report.reportType === 'LEAVE') detail = `\n🏖️ ${report.leaveType || 'LEAVE'} (${report.leaveDateRange || ''})`;

      await ctx.reply(
        `⏳ *Pending Report*\n\n` +
        `👤 ${report.personnelName} (${report.personnelType})\n` +
        `📅 ${report.date} · 📋 ${report.reportType}` +
        detail,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([[
            Markup.button.callback('✅ Approve', `approve_${report.id}`),
            Markup.button.callback('❌ Reject',  `reject_${report.id}`),
          ]])
        }
      );
    }
  });

  // Approve callback
  bot.action(/^approve_(.+)$/, requireCommander, async (ctx) => {
    await ctx.answerCbQuery('Approving…');
    const reportId = ctx.match[1];
    const report = await getDoc('pendingReports', reportId);
    if (!report) return ctx.editMessageText('❌ Report not found.');

    const statusId = `${report.exerciseId}_${report.date}_${report.personnelId}`;
    const statusData = {
      personnelId: report.personnelId,
      exerciseId:  report.exerciseId,
      date:        report.date,
      status:      report.reportType,
    };
    if (report.reportType === 'MA' || report.reportType === 'RSO') {
      statusData.maTime     = report.maTime;
      statusData.maLocation = report.maLocation;
    }
    if (report.reportType === 'LEAVE') {
      statusData.leaveType      = report.leaveType;
      statusData.leaveDateRange = report.leaveDateRange;
    }

    await Promise.all([
      setDoc('statuses', statusId, statusData),
      updateDoc('pendingReports', reportId, { status: 'APPROVED', reviewedBy: ctx.from.id }),
    ]);

    await ctx.editMessageText(`✅ *Approved:* ${report.personnelName} — ${report.reportType}`, { parse_mode: 'Markdown' });

    try {
      await ctx.telegram.sendMessage(
        report.telegramUserId,
        `✅ Your *${report.reportType}* report for ${report.date} has been approved.`,
        { parse_mode: 'Markdown' }
      );
    } catch (_) {}
  });

  // Reject callback
  bot.action(/^reject_(.+)$/, requireCommander, async (ctx) => {
    await ctx.answerCbQuery('Rejecting…');
    const reportId = ctx.match[1];
    const report = await getDoc('pendingReports', reportId);
    if (!report) return ctx.editMessageText('❌ Report not found.');

    await updateDoc('pendingReports', reportId, { status: 'REJECTED', reviewedBy: ctx.from.id });
    await ctx.editMessageText(`❌ *Rejected:* ${report.personnelName} — ${report.reportType}`, { parse_mode: 'Markdown' });

    try {
      await ctx.telegram.sendMessage(
        report.telegramUserId,
        `❌ Your *${report.reportType}* report for ${report.date} has been rejected. Contact your commander.`,
        { parse_mode: 'Markdown' }
      );
    } catch (_) {}
  });

  // /preview ─ Show formatted parade state (not locked)
  bot.command('preview', requireCommander, async (ctx) => {
    const exercise = await getActiveExercise();
    if (!exercise) return ctx.reply('❌ No active exercise.');

    await ctx.reply('⏳ Generating parade state…');
    try {
      const text = await buildParadeState(exercise, getTodayDDMMYY());
      // Telegram has a 4096 char limit; send as code block if possible
      const wrapped = `\`\`\`\n${text}\n\`\`\``;
      if (wrapped.length <= 4096) {
        await ctx.reply(wrapped, { parse_mode: 'MarkdownV2' });
      } else {
        await ctx.reply(text);
      }
    } catch (err) {
      console.error(err);
      await ctx.reply(`❌ Error: ${err.message}`);
    }
  });

  // /submit ─ Lock and output final parade state
  bot.command('submit', requireCommander, async (ctx) => {
    const exercise = await getActiveExercise();
    if (!exercise) return ctx.reply('❌ No active exercise.');

    const today = getTodayDDMMYY();
    const dailyStateId = `${exercise.id}_${today}`;
    const existing = await getDoc('dailyState', dailyStateId);
    if (existing?.locked) {
      return ctx.reply('⚠️ Today\'s parade state is already locked. Use /preview to view it.');
    }

    await ctx.reply('⏳ Generating and locking parade state…');
    try {
      const text = await buildParadeState(exercise, today);
      await ctx.reply(text);
      await setDoc('dailyState', dailyStateId, {
        exerciseId: exercise.id,
        date: today,
        locked: true,
        submittedAt: new Date().toISOString(),
        submittedBy: ctx.from.id,
      });
      await ctx.reply('✅ Parade state locked. No further edits can be made for today.');
    } catch (err) {
      console.error(err);
      await ctx.reply(`❌ Error: ${err.message}`);
    }
  });
}

module.exports = { registerCommanderCommands, buildParadeState, getActiveExercise };
