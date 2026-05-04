const { Telegraf, Markup, session } = require('telegraf');
const express = require('express');
const path = require('path');
const fs = require('fs');
const morgan = require('morgan');
const bodyParser = require('body-parser');
const cors = require('cors');

const TOKEN = process.env.BOT_TOKEN || '';
const WEB_APP_URL = process.env.WEB_APP_URL || '';
const PORT = process.env.PORT || 3000;

const bot = new Telegraf(TOKEN);
const app = express();

// In-memory Store
const rooms = new Map();
const userStats = new Map();

app.use(cors());
app.use(morgan('dev'));
app.use(bodyParser.json());

// Cleanup old rooms every 10 minutes
setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    if (now - room.createdAt > 3600000) rooms.delete(id); 
  }
}, 600000);

// API Endpoints
app.post('/api/rooms/create', (req, res) => {
  const { userId, username, carEmoji } = req.body;
  const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
  const room = {
    id: roomId,
    host: userId,
    status: 'waiting',
    players: [{ id: userId, name: username, progress: 0, car: carEmoji || '🏎️' }],
    createdAt: Date.now(),
    countdown: null
  };
  rooms.set(roomId, room);
  res.json(room);
});

app.post('/api/rooms/join', (req, res) => {
  const { userId, username, roomId, carEmoji } = req.body;
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Комната не найдена' });
  if (room.status !== 'waiting') return res.status(400).json({ error: 'Гонка уже началась' });
  if (room.players.length >= 5) return res.status(400).json({ error: 'Комната заполнена' });

  if (!room.players.find(p => p.id === userId)) {
    room.players.push({ id: userId, name: username, progress: 0, car: carEmoji || '🏎️' });
  }
  res.json(room);
});

app.post('/api/rooms/start', (req, res) => {
  const { roomId, userId } = req.body;
  const room = rooms.get(roomId);
  if (room && room.host === userId) {
    room.status = 'countdown';
    room.startTime = Date.now() + 3000;
    setTimeout(() => { room.status = 'racing'; }, 3000);
    res.json({ status: 'ok' });
  } else {
    res.status(403).json({ error: 'Доступ запрещен' });
  }
});

app.post('/api/rooms/update', (req, res) => {
  const { roomId, userId, progress } = req.body;
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Комната не найдена' });

  const player = room.players.find(p => p.id === userId);
  if (player && room.status === 'racing') {
    player.progress = Math.min(progress, 100);
    if (player.progress >= 100) {
      room.status = 'finished';
      room.winner = player.name;
      // Update stats
      const stats = userStats.get(userId) || { wins: 0, races: 0 };
      stats.wins++;
      stats.races++;
      userStats.set(userId, stats);
    }
  }
  res.json(room);
});

app.get('/api/rooms/:id', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Не найдено' });
  res.json(room);
});

app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.send(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'));
});

// Bot Commands
bot.start((ctx) => {
  ctx.replyWithPhoto('https://images.unsplash.com/photo-1547915707-14971092e944?auto=format&fit=crop&q=80&w=1000', {
    caption: `🏁 *TURBO RACE PRO* 🏁\n\nПривет, ${ctx.from.first_name}! Это самая быстрая игра в Telegram.\n\n🏎 *Твои возможности:*\n• Создавай приватные лобби для друзей\n• Соревнуйся с игроками по всему миру\n• Собирай достижения и победы\n\nГотов нажать на газ?`,
    parse_mode: 'Markdown',
    ...Markup.inlineKeyboard([
      [Markup.button.webApp('🚀 ИГРАТЬ СЕЙЧАС', WEB_APP_URL)],
      [Markup.button.callback('📊 Моя статистика', 'stats'), Markup.button.callback('❓ Помощь', 'help')]
    ])
  });
});

bot.action('stats', (ctx) => {
  const stats = userStats.get(ctx.from.id) || { wins: 0, races: 0 };
  ctx.answerCbQuery();
  ctx.replyWithMarkdown(`🏆 *Твоя Статистика:*\n\n🏁 Всего гонок: ${stats.races}\n🥇 Побед: ${stats.wins}\n🔥 Винрейт: ${stats.races > 0 ? ((stats.wins/stats.races)*100).toFixed(1) : 0}%`);
});

bot.action('help', (ctx) => {
  ctx.answerCbQuery();
  ctx.replyWithMarkdown(`*Как играть:*\n1. Нажми кнопку ИГРАТЬ\n2. Создай комнату и скинь код другу\n3. Или введи код друга\n4. После старта ЖМИ БЫСТРО на кнопку GAS!`);
});

bot.catch((err, ctx) => {
  console.error(`Error for ${ctx.updateType}`, err);
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[SERVER] Online on port ${PORT}`);
});

bot.launch();

process.once('SIGINT', () => { bot.stop('SIGINT'); server.close(); });
process.once('SIGTERM', () => { bot.stop('SIGTERM'); server.close(); });