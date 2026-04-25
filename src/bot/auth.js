'use strict';

/**
 * Bot auth middleware.
 * Checks if the Telegram user sending a message is a registered commander.
 */

function getCommanderIds() {
  return (process.env.COMMANDER_IDS || '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean)
    .map(Number);
}

/**
 * Telegraf middleware — attaches isCommander flag to ctx.state
 */
function authMiddleware(ctx, next) {
  const userId = ctx.from?.id;
  ctx.state.isCommander = userId ? getCommanderIds().includes(userId) : false;
  ctx.state.userId = userId;
  return next();
}

/**
 * Guard: only allows commanders through.
 * Usage: bot.command('foo', requireCommander, handler)
 */
async function requireCommander(ctx, next) {
  if (!ctx.state.isCommander) {
    await ctx.reply('⛔ This command is restricted to commanders.');
    return;
  }
  return next();
}

module.exports = { authMiddleware, requireCommander, getCommanderIds };
