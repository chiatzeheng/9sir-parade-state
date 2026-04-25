'use strict';

const { Scenes, Markup } = require('telegraf');
const { getDocs, getDoc, addDoc } = require('../../firebase');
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

const mcScene = new Scenes.WizardScene(
  'mc_scene',
  
  async (ctx) => {
    ctx.wizard.state.date = getTodayDDMMYY();
    await ctx.reply('*Upload your MC*\n\nPlease send a photo of your Medical Certificate.\n_The image will be compressed automatically._', { parse_mode: 'Markdown' });
    return ctx.wizard.next();
  },

  async (ctx) => {
    if (!ctx.message?.photo) {
      await ctx.reply('Please send a *photo* of your MC (not a document).', { parse_mode: 'Markdown' });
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
      await ctx.reply(`Failed to process image: ${err.message}\n\nPlease try again.`);
      return;
    }

    await ctx.reply(
      `*Confirm MC Submission*\n\nSubmit your Medical Certificate?`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('Submit', 'mc_confirm')],
          [Markup.button.callback('Cancel', 'mc_cancel')],
        ]),
      }
    );
    return ctx.wizard.next();
  },

  async () => {}
);

mcScene.action('mc_confirm', async (ctx) => {
  await ctx.answerCbQuery();
  const { date, mcImage } = ctx.wizard.state;
  const telegramId = ctx.from.id;

  const personnel = await getDocs('personnel', [['telegramUserId', '==', telegramId]]);
  if (!personnel.length) {
    await ctx.editMessageText('Your Telegram account is not linked. Contact your commander.');
    return ctx.scene.leave();
  }
  const person = personnel[0];

  let exerciseId = 'OPS';
  const activeEx = await getActiveExercise();
  if (activeEx && activeEx.exerciseType !== 'DAILY_OPS') exerciseId = activeEx.id;

  await addDoc('pendingReports', {
    personnelId:   person.id,
    personnelName: `${person.rank} ${person.name}`,
    personnelType: person.type,
    telegramUserId: telegramId,
    exerciseId,
    date,
    reportType: 'RSO',
    status:     'PENDING',
    mcImage: mcImage || null,
  });

  await ctx.editMessageText(`✅ MC image submitted for commander review.`);

  for (const cmdId of getCommanderIds()) {
    try {
      const notifyText = `*MC Submitted*\n\n${person.rank} ${person.name} (${person.type})\nUse /pending to review.`;
      const b64Data = mcImage.includes('base64,') ? mcImage.split('base64,')[1] : mcImage;
      const imgBuf = Buffer.from(b64Data, 'base64');
      await ctx.telegram.sendPhoto(cmdId, { source: imgBuf }, { caption: notifyText, parse_mode: 'Markdown' });
    } catch (_) {}
  }
  return ctx.scene.leave();
});

mcScene.action('mc_cancel', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText('MC upload cancelled.');
  return ctx.scene.leave();
});

module.exports = { mcScene };
