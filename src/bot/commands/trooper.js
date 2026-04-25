'use strict';

const { getDocs, addDoc } = require('../../firebase');
const { getActiveExercise } = require('./commander');

function getTodayDDMMYY() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2,'0')}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getFullYear()).slice(2)}`;
}

function registerTrooperCommands(bot) {

  // /start — Register Telegram ID for commander to link via dashboard
  bot.command('start', async (ctx) => {
    if (ctx.state.isCommander) return; // commander /start handled elsewhere

    const telegramId = ctx.from.id;
    const username   = ctx.from.username || ctx.from.first_name;

    // Check if already linked
    const linked = await getDocs('personnel', [['telegramUserId', '==', telegramId]]);
    if (linked.length) {
      const p = linked[0];
      return ctx.reply(
        `👋 Welcome back, *${p.rank} ${p.name}*!\n\n` +
        `Your account is linked. Use:\n` +
        `/ma — Report a Medical Appointment\n` +
        `/sick — Report sick (outside camp)\n` +
        `/mc — Submit Medical Certificate\n` +
        `/mystatus — Check your status for today`,
        { parse_mode: 'Markdown' }
      );
    }

    // Not yet linked — add to registry for commander to match
    const existing = await getDocs('botRegistry', [['telegramUserId', '==', telegramId]]);
    if (!existing.length) {
      await addDoc('botRegistry', {
        telegramUserId: telegramId,
        telegramUsername: username,
        firstName: ctx.from.first_name,
        lastName: ctx.from.last_name || '',
        linked: false,
      });
    }

    return ctx.reply(
      `👋 Hello, *${ctx.from.first_name}*!\n\n` +
      `Your Telegram account has been registered.\n` +
      `Your commander will link it to your soldier record on the dashboard.\n\n` +
      `Once linked, you can use:\n` +
      `/ma — Report a Medical Appointment\n` +
      `/sick — Report sick (outside camp)\n` +
      `/mc — Submit Medical Certificate`,
      { parse_mode: 'Markdown' }
    );
  });

  // /ma — Start MA wizard (handled by scene)
  bot.command('ma', async (ctx) => {
    if (ctx.state.isCommander) return ctx.reply('Commanders manage statuses via the web dashboard.');
    await ctx.scene.enter('ma_scene');
  });

  // /sick — Start RSO wizard
  bot.command('sick', async (ctx) => {
    if (ctx.state.isCommander) return ctx.reply('Commanders manage statuses via the web dashboard.');
    await ctx.scene.enter('rso_scene');
  });

  // /mc — Start MC wizard
  bot.command('mc', async (ctx) => {
    if (ctx.state.isCommander) return ctx.reply('Commanders manage statuses via the web dashboard.');
    await ctx.scene.enter('mc_scene');
  });

  // /mystatus — Check own status for today
  bot.command('mystatus', async (ctx) => {
    const telegramId = ctx.from.id;
    const personnel = await getDocs('personnel', [['telegramUserId', '==', telegramId]]);

    if (!personnel.length) {
      return ctx.reply('❌ Your account is not yet linked. Use /start to register, then ask your commander to link your account.');
    }

    const today = getTodayDDMMYY();
    const statuses = await getDocs('statuses', [['personnelId', '==', person.id], ['date', '==', today]]);
    const status = statuses.length > 0 ? statuses[0] : { status: 'PRESENT' };

    const statusEmoji = {
      PRESENT: '✅', MA: '🏥', RSO: '🌡️', RSI: '💊', UFD: '🛌', LEAVE: '🏖️', OTHER: '❓'
    };
    const statusLabel = status?.status || 'PRESENT';

    let detail = '';
    if (status?.status === 'MA' || status?.status === 'RSO') {
      detail = `\n⏰ ${status.maTime || '-'} · 📍 ${status.maLocation || '-'}`;
    }
    if (status?.status === 'LEAVE') {
      detail = `\n🏖️ ${status.leaveType || ''} (${status.leaveDateRange || ''})`;
    }

    // Check if there's a pending report
    const pending = await getDocs('pendingReports', [
      ['personnelId', '==', person.id],
      ['date', '==', today],
      ['status', '==', 'PENDING'],
    ]);

    await ctx.reply(
      `📋 *Status for ${today}*\n\n` +
      `👤 ${person.rank} ${person.name} (${person.type})\n` +
      `${statusEmoji[statusLabel] || '❓'} ${statusLabel}` +
      detail +
      (pending.length ? `\n\n⏳ You have ${pending.length} pending report(s) awaiting commander approval.` : ''),
      { parse_mode: 'Markdown' }
    );
  });
}

module.exports = { registerTrooperCommands };
