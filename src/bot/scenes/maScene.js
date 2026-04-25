'use strict';

const { Scenes, Markup } = require('telegraf');
const { getDocs, getDoc, addDoc, setDoc } = require('../../firebase');
const { getCommanderIds } = require('../auth');
const https  = require('https');
const http   = require('http');
const sharp  = require('sharp');

function getTodayDDMMYY() {
  const n = new Date();
  return `${String(n.getDate()).padStart(2,'0')}${String(n.getMonth()+1).padStart(2,'0')}${String(n.getFullYear()).slice(2)}`;
}

async function getActiveExercise() {
  const configs = await getDocs('config');
  if (!configs.length || !configs[0].activeExerciseId) return null;
  return getDoc('exercises', configs[0].activeExerciseId);
}

/** Download a Telegram file URL and compress it to JPEG using sharp.
 *  Returns a Buffer of the compressed image (JPEG, ≤ 500 KB target). */
async function downloadAndCompress(fileUrl) {
  // 1. Download raw bytes
  const rawBuf = await new Promise((resolve, reject) => {
    const get = fileUrl.startsWith('https') ? https.get : http.get;
    get(fileUrl, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });

  // 2. Compress with sharp — resize to max 1280px wide, JPEG quality 75
  const compressed = await sharp(rawBuf)
    .resize({ width: 1280, withoutEnlargement: true })
    .jpeg({ quality: 75, progressive: true })
    .toBuffer();

  return compressed;
}

/** Stored as base64 in Firestore (MCs are small images, ≤ ~40 KB after compression) */
async function uploadMcImage(ctx, fileId) {
  const file    = await ctx.telegram.getFile(fileId);
  const fileUrl = `https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${file.file_path}`;
  const buf     = await downloadAndCompress(fileUrl);
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

// ══════════════════════════════════════════════════════
//  MA Wizard — 4 steps: time → location → photo → confirm
// ══════════════════════════════════════════════════════
const maScene = new Scenes.WizardScene(
  'ma_scene',

  // ── Step 1: Ask for appointment time ────────────────────────────────────────
  async (ctx) => {
    const today = getTodayDDMMYY();
    ctx.wizard.state.date = today;
    await ctx.reply(
      `*MA Report — ${today}*\n\nWhat time is your appointment?\n_Format: HH:MM  (e.g. 10:30)_`,
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  // ── Step 2: Ask for location ─────────────────────────────────────────────────
  async (ctx) => {
    const time = ctx.message?.text?.trim();
    if (!time || !/^\d{1,2}:\d{2}$/.test(time)) {
      await ctx.reply('Invalid format. Please send HH:MM (e.g. 10:30)');
      return;
    }
    ctx.wizard.state.maTime = time;
    await ctx.reply(
      '*Where is your appointment?*\n_Example: Raffles Medical Causeway Point_',
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  // ── Step 3: Confirm ────────────────────────────────────────
  async (ctx) => {
    const location = ctx.message?.text?.trim();
    if (!location) {
      await ctx.reply('Please enter a location.');
      return;
    }
    ctx.wizard.state.maLocation = location;
    const { date, maTime, maLocation } = ctx.wizard.state;
    await ctx.reply(
      `*Confirm MA Report*\n\nDate: ${date}\nTime: ${maTime}\nLocation: ${maLocation}\n\nSubmit for commander approval?`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('Submit', 'ma_confirm')],
          [Markup.button.callback('Cancel', 'ma_cancel')],
        ]),
      }
    );
    return ctx.wizard.next();
  },

  // ── Step 5: Wait for button press ────────────────────────────────────────────
  async () => {}
);

// ── Actions ───────────────────────────────────────────────────────────────────
maScene.action('ma_confirm', async (ctx) => {
  await ctx.answerCbQuery();
  const { date, maTime, maLocation, mcImage } = ctx.wizard.state;
  const telegramId = ctx.from.id;

  const personnel = await getDocs('personnel', [['telegramUserId', '==', telegramId]]);
  if (!personnel.length) {
    await ctx.editMessageText(
      'Your Telegram account is not linked to a soldier record.\nContact your commander to link your account via the dashboard.'
    );
    return ctx.scene.leave();
  }
  const person = personnel[0];

  // For OPS, use exerciseId = 'OPS'; fall back to active exercise for TRAINING
  let exerciseId = 'OPS';
  const activeEx = await getActiveExercise();
  if (activeEx && activeEx.exerciseType !== 'DAILY_OPS') {
    exerciseId = activeEx.id;
  }

  await addDoc('pendingReports', {
    personnelId:   person.id,
    personnelName: `${person.rank} ${person.name}`,
    personnelType: person.type,
    telegramUserId: telegramId,
    exerciseId,
    date,
    reportType: 'MA',
    status:     'PENDING',
    maTime,
    maLocation,
  });

  await ctx.editMessageText(
    `MA Report submitted for commander approval.\n\n${date} ${maTime} — ${maLocation}`,
  );

  // Notify commanders with MC preview
  for (const cmdId of getCommanderIds()) {
    try {
      const notifyText = `*Pending MA Report*\n\n${person.rank} ${person.name} (${person.type})\n${date} ${maTime}\n${maLocation}\n\nUse /pending to review.`;
      await ctx.telegram.sendMessage(cmdId, notifyText, { parse_mode: 'Markdown' });
    } catch (_) { /* commander may not have started the bot */ }
  }

  return ctx.scene.leave();
});

maScene.action('ma_cancel', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText('MA report cancelled.');
  return ctx.scene.leave();
});

module.exports = { maScene };
