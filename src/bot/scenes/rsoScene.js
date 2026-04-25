'use strict';

const { Scenes, Markup } = require('telegraf');
const { getDocs, getDoc, addDoc } = require('../../firebase');
const { getCommanderIds } = require('../auth');
const https  = require('https');
const http   = require('http');
const sharp  = require('sharp');

function getTodayDDMMYY() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2,'0')}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getFullYear()).slice(2)}`;
}

async function getActiveExercise() {
  const configs = await getDocs('config');
  if (!configs.length || !configs[0].activeExerciseId) return null;
  return getDoc('exercises', configs[0].activeExerciseId);
}

async function downloadAndCompress(fileUrl) {
  const rawBuf = await new Promise((resolve, reject) => {
    const get = fileUrl.startsWith('https') ? https.get : http.get;
    get(fileUrl, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
  return await sharp(rawBuf).resize({ width: 1280, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
}

async function uploadMcImage(ctx, fileId) {
  const file    = await ctx.telegram.getFile(fileId);
  const fileUrl = `https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${file.file_path}`;
  const buf     = await downloadAndCompress(fileUrl);
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

const rsoScene = new Scenes.WizardScene(
  'rso_scene',

  async (ctx) => {
    const today = getTodayDDMMYY();
    ctx.wizard.state.date = today;
    await ctx.reply(
      `🏥 *Reporting Sick (Outside) — ${today}*\n\nWhat time did you report sick?\n_Format: HH:MM  (e.g. 09:00)_`,
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  async (ctx) => {
    const time = ctx.message?.text?.trim();
    if (!time || !/^\\d{1,2}:\\d{2}$/.test(time)) {
      await ctx.reply('❌ Invalid format. Please send HH:MM (e.g. 09:00)');
      return;
    }
    ctx.wizard.state.rsoTime = time;
    await ctx.reply(
      '📍 Which clinic or hospital?\n_Example: Shenton Family Medical Clinic_',
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  async (ctx) => {
    const location = ctx.message?.text?.trim();
    if (!location) {
      await ctx.reply('❌ Please enter a clinic name.');
      return;
    }
    ctx.wizard.state.rsoLocation = location;
    await ctx.reply(
      '*Upload your MC*\n\nPlease send a photo of your Medical Certificate.\n_The image will be compressed automatically._',
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  async (ctx) => {
    if (!ctx.message?.photo) {
      await ctx.reply('❌ Please send a *photo* of your MC (not a document).', { parse_mode: 'Markdown' });
      return;
    }

    const processingMsg = await ctx.reply('Compressing image...');
    try {
      const photo  = ctx.message.photo[ctx.message.photo.length - 1];
      const b64    = await uploadMcImage(ctx, photo.file_id);
      ctx.wizard.state.mcImage = b64;
      await ctx.telegram.deleteMessage(ctx.chat.id, processingMsg.message_id).catch(()=>{});
    } catch (err) {
      await ctx.telegram.deleteMessage(ctx.chat.id, processingMsg.message_id).catch(()=>{});
      await ctx.reply(`❌ Failed to process image: ${err.message}\n\nPlease try again.`);
      return;
    }

    const { date, rsoTime, rsoLocation } = ctx.wizard.state;
    await ctx.reply(
      `✅ *Confirm RSO Report*\n\n📅 Date: ${date}\n⏰ Time: ${rsoTime}\n📍 Clinic: ${rsoLocation}\nMC: Attached\n\nSubmit for commander approval?`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('✅ Submit', 'rso_confirm')],
          [Markup.button.callback('❌ Cancel', 'rso_cancel')],
        ])
      }
    );
    return ctx.wizard.next();
  },

  async () => {}
);

rsoScene.action('rso_confirm', async (ctx) => {
  await ctx.answerCbQuery();
  const { date, rsoTime, rsoLocation, mcImage } = ctx.wizard.state;
  const telegramId = ctx.from.id;

  const personnel = await getDocs('personnel', [['telegramUserId', '==', telegramId]]);
  if (!personnel.length) {
    await ctx.editMessageText('❌ Your account is not linked. Contact your commander.');
    return ctx.scene.leave();
  }
  const person = personnel[0];

  let exerciseId = 'OPS';
  const activeEx = await getActiveExercise();
  if (activeEx && activeEx.exerciseType !== 'DAILY_OPS') {
    exerciseId = activeEx.id;
  }

  await addDoc('pendingReports', {
    personnelId: person.id,
    personnelName: `${person.rank} ${person.name}`,
    personnelType: person.type,
    telegramUserId: telegramId,
    exerciseId,
    date,
    reportType: 'RSO',
    status: 'PENDING',
    maTime: rsoTime,
    maLocation: rsoLocation,
    mcImage: mcImage || null,
  });

  await ctx.editMessageText(
    `✅ *RSO Report submitted!*\n\n📅 ${date} · ⏰ ${rsoTime}\n📍 ${rsoLocation}\n\nAwaiting commander approval.`,
    { parse_mode: 'Markdown' }
  );

  for (const cmdId of getCommanderIds()) {
    try {
      const notifyText = `🔔 *Pending RSO Report*\n\n👤 ${person.rank} ${person.name} (${person.type})\n📅 ${date} · ⏰ ${rsoTime}\n📍 ${rsoLocation}\n\nUse /pending to review.`;
      if (mcImage) {
        const b64Data = mcImage.includes('base64,') ? mcImage.split('base64,')[1] : mcImage;
        const imgBuf = Buffer.from(b64Data, 'base64');
        await ctx.telegram.sendPhoto(cmdId, { source: imgBuf }, { caption: notifyText, parse_mode: 'Markdown' });
      } else {
        await ctx.telegram.sendMessage(cmdId, notifyText, { parse_mode: 'Markdown' });
      }
    } catch (_) {}
  }
  return ctx.scene.leave();
});

rsoScene.action('rso_cancel', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText('❌ RSO report cancelled.');
  return ctx.scene.leave();
});

module.exports = { rsoScene };
