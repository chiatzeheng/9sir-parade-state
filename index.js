'use strict';

require('dotenv').config();

const { initFirebase } = require('./src/firebase');
const { createBot }    = require('./src/bot/index');
const { createServer } = require('./src/server/index');

async function main() {
  // 1. Initialise Firebase
  initFirebase();

  // 2. Start Express server
  const app  = createServer();
  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`✅  Dashboard running at http://localhost:${port}`);
  });

  // 3. Start Telegram bot (long-polling mode for local dev)
  const bot = createBot();
  bot.launch({ dropPendingUpdates: true });
  console.log('✅  Telegram bot started (polling)');

  // Graceful shutdown
  process.once('SIGINT',  () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
