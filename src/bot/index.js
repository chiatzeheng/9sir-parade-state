'use strict';

const { Telegraf, Scenes, session } = require('telegraf');
const { authMiddleware, requireCommander } = require('./auth');
const { maScene }  = require('./scenes/maScene');
const { rsoScene } = require('./scenes/rsoScene');
const { mcScene }  = require('./scenes/mcScene');
const { registerCommanderCommands } = require('./commands/commander');
const { registerTrooperCommands }   = require('./commands/trooper');

function createBot() {
  const token = process.env.BOT_TOKEN;
  if (!token) {
    throw new Error('BOT_TOKEN is not set in .env');
  }

  const bot = new Telegraf(token);

  // ── Middleware ──────────────────────────────────────────────────────────────
  bot.use(session());                              // in-memory session storage

  const stage = new Scenes.Stage([maScene, rsoScene, mcScene]);
  bot.use(stage.middleware());
  bot.use(authMiddleware);                         // attaches isCommander to ctx.state

  // ── /start — split handling by role ────────────────────────────────────────
  bot.command('start', async (ctx, next) => {
    if (ctx.state.isCommander) {
      return ctx.reply(
        `🎖️ *Parade State Bot — Commander Mode*\n\n` +
        `Commands:\n` +
        `/status   — Today's attendance summary\n` +
        `/pending  — Review pending self-reports\n` +
        `/preview  — Generate parade state preview\n` +
        `/submit   — Lock & output final parade state`,
        { parse_mode: 'Markdown' }
      );
    }
    return next(); // pass to trooper handler
  });

  // ── Register command handlers ───────────────────────────────────────────────
  registerCommanderCommands(bot);
  registerTrooperCommands(bot);

  // ── Catch-all error handler ─────────────────────────────────────────────────
  bot.catch((err, ctx) => {
    console.error(`Bot error for update ${ctx.update?.update_id}:`, err);
    ctx.reply('❌ An unexpected error occurred. Please try again.').catch(() => {});
  });

  return bot;
}

module.exports = { createBot };
