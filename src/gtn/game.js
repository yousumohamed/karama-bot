import { randomInt } from 'node:crypto';
import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { PREFIX } from '../config.js';
import { getGtn, recordRound, updateGtn } from './settings.js';

// Guess The Number: the bot picks a secret number, members type guesses in the game
// channel, and the bot reacts to each one until somebody gets it.

const GAME_COLOR = 0x5865f2;
const WIN_COLOR = 0xf1c40f;
const RESTART_DELAY_MS = 5_000;
// Turn guessing: you can't guess twice in a row — unless nobody else has guessed for this long,
// so a game with one active player (or everyone else out of guesses) never gets stuck.
const TURN_WAIT_MS = 10_000;
// Guesses within 2% of the range (at least 1) count as "very close" for the 🔥 hint.
const CLOSE_SHARE = 0.02;

/**
 * Progress of each server's current round. Kept in memory so a busy game doesn't
 * write to the database on every guess; it's saved to the leaderboard when the round is won.
 */
const rounds = new Map(); // guildId -> { startedAt, counts, lastAt, lastGuesserId, total, solved, warned }

function progress(guildId, round) {
  let p = rounds.get(guildId);
  if (p?.startedAt !== round.startedAt) {
    p = { startedAt: round.startedAt, counts: new Map(), lastAt: new Map(), lastGuesserId: null, total: 0, solved: false, warned: new Set() };
    rounds.set(guildId, p);
  }
  return p;
}

export const randomNumber = (min, max) => randomInt(min, max + 1);
export const fmt = (n) => n.toLocaleString('en-US');

export function formatDuration(ms) {
  const s = Math.max(1, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

export function rulesLines(s) {
  return [
    s.hints && `⬆️ / ⬇️ — wrong, the number is higher / lower${s.oneReaction ? '' : ' (with ❌)'}`,
    !s.hints && '❌ — wrong guess',
    s.hotCold && '🔥 — you’re very close!',
    s.guessLimit && `🔒 — ${s.guessLimit} guesses per person each round`,
    s.turnMode && `🔁 — no guessing twice in a row (unless nobody else guesses for ${TURN_WAIT_MS / 1000}s)`,
    s.cooldown && `⏳ — wait ${s.cooldown}s between your guesses`,
  ].filter(Boolean);
}

function roundStartView(settings, reason) {
  const rules = rulesLines(settings);
  const embed = new EmbedBuilder()
    .setColor(GAME_COLOR)
    .setTitle('🔢 Guess The Number')
    .setDescription(
      [
        reason,
        `I’m thinking of a number between **${fmt(settings.min)}** and **${fmt(settings.max)}**.`,
        'Type your guess in this channel — first one to get it wins!',
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    .setFooter({ text: `${PREFIX}gtn lb — leaderboard • ${PREFIX}gtn info — this round` });
  if (rules.length) embed.addFields({ name: 'Rules', value: rules.join('\n') });
  return { embeds: [embed] };
}

async function gameChannel(guild, settings) {
  return settings.channelId ? guild.channels.fetch(settings.channelId).catch(() => null) : null;
}

/** Starts a new round (random number unless one is given) and announces it in the game channel. */
export async function startRound(guild, { number, reason } = {}) {
  const current = getGtn(guild.id);
  const round = { number: number ?? randomNumber(current.min, current.max), startedAt: Date.now() };
  const settings = updateGtn(guild.id, { enabled: true, round });
  rounds.delete(guild.id);
  const channel = await gameChannel(guild, settings);
  await channel?.send(roundStartView(settings, reason)).catch((err) => console.warn(`[gtn] announce failed: ${err.message}`));
  return settings;
}

/** Stops the game and reveals the number. */
export async function stopGame(guild, byId) {
  const { round, ...settings } = getGtn(guild.id);
  updateGtn(guild.id, { enabled: false, round: null });
  rounds.delete(guild.id);
  const channel = await gameChannel(guild, settings);
  const reveal = round ? ` The number was **${fmt(round.number)}**.` : '';
  await channel?.send({ content: `⏹️ The game was stopped by <@${byId}>.${reveal}`, allowedMentions: { parse: [] } }).catch(() => {});
}

/** Live info about the current round, for ?gtn info. */
export function roundInfo(guildId) {
  const settings = getGtn(guildId);
  if (!settings.enabled || !settings.round) return null;
  const p = progress(guildId, settings.round);
  return {
    settings,
    guesses: p.total,
    players: p.counts.size,
    running: formatDuration(Date.now() - settings.round.startedAt),
  };
}

const react = (message, emojis) =>
  Promise.allSettled(emojis.map((emoji) => message.react(emoji)));

/**
 * Called for every message. Returns true when the message belonged to the game
 * (so it shouldn't be treated as anything else).
 */
export async function handleGuess(message) {
  const settings = getGtn(message.guildId);
  if (!settings.enabled || !settings.round || message.channelId !== settings.channelId) return false;

  const text = message.content.trim().replace(/,/g, '');
  if (!/^-?\d+$/.test(text)) {
    if (message.content.startsWith(PREFIX)) return false; // let commands through
    if (settings.deleteInvalid && !message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) {
      await message.delete().catch(() => {});
    }
    return true;
  }

  const guess = Number(text);
  const { round } = settings;
  const p = progress(message.guildId, round);
  if (p.solved) return true;

  // Out of range: not counted.
  if (guess < settings.min || guess > settings.max) return react(message, ['🚫']).then(() => true);

  const userId = message.author.id;
  const now = Date.now();
  if (settings.turnMode && p.lastGuesserId === userId && now - p.lastAt.get(userId) < TURN_WAIT_MS) {
    return react(message, ['🔁']).then(() => true);
  }
  if (settings.cooldown && now - (p.lastAt.get(userId) ?? 0) < settings.cooldown * 1000) {
    return react(message, ['⏳']).then(() => true);
  }
  const used = p.counts.get(userId) ?? 0;
  if (settings.guessLimit && used >= settings.guessLimit) {
    await react(message, ['🔒']);
    if (!p.warned.has(userId)) {
      p.warned.add(userId);
      const note = await message.reply(`🔒 You’ve used all **${settings.guessLimit}** guesses this round.`).catch(() => null);
      if (note) setTimeout(() => note.delete().catch(() => {}), 8_000);
    }
    return true;
  }

  p.counts.set(userId, used + 1);
  p.lastAt.set(userId, now);
  p.lastGuesserId = userId;
  p.total++;

  if (guess === round.number) {
    // Set before any await, so two correct guesses at the same moment can't both win.
    p.solved = true;
    await win(message, settings, p);
    return true;
  }

  // Discord lets a bot add only about one reaction every 0.25 s per channel, so each extra
  // reaction queues up in a busy game. With hints on, ⬆️ / ⬇️ alone already means "wrong",
  // so One Reaction mode skips the ❌ and the hint shows up straight away.
  const reactions = settings.hints && settings.oneReaction ? [] : ['❌'];
  if (settings.hints) reactions.push(guess < round.number ? '⬆️' : '⬇️');
  const close = Math.max(1, Math.round((settings.max - settings.min) * CLOSE_SHARE));
  if (settings.hotCold && Math.abs(guess - round.number) <= close) reactions.push('🔥');
  await react(message, reactions);
  return true;
}

async function win(message, settings, p) {
  const { guild, author, member } = message;
  const { round } = settings;
  updateGtn(guild.id, { round: null, lastWinnerId: author.id, enabled: settings.autoRestart });

  await react(message, ['✅']);
  const totals = recordRound(guild.id, author.id, p.counts);

  const vars = {
    user: `<@${author.id}>`,
    username: member?.displayName ?? author.username,
    number: fmt(round.number),
    guesses: fmt(p.total),
    userguesses: fmt(p.counts.get(author.id)),
    players: fmt(p.counts.size),
    time: formatDuration(Date.now() - round.startedAt),
  };
  const fill = (text) => text.replace(/\{(\w+)\}/g, (match, key) => vars[key] ?? match);

  const embed = new EmbedBuilder()
    .setColor(WIN_COLOR)
    .setTitle('🏆 We have a winner!')
    .setDescription(fill(settings.winMessage))
    .addFields(
      { name: '🔢 Number', value: vars.number, inline: true },
      { name: '🎯 Total guesses', value: vars.guesses, inline: true },
      { name: `👤 ${vars.username}’s guesses`, value: vars.userguesses, inline: true },
      { name: '👥 Players', value: vars.players, inline: true },
      { name: '⏱️ Time', value: vars.time, inline: true },
      { name: '🏅 Total wins', value: fmt(totals.wins), inline: true },
    )
    .setFooter({ text: settings.autoRestart ? 'A new round starts in a few seconds…' : `The game is over — an admin can start a new one with ${PREFIX}gtn start` });
  await message.channel
    .send({ content: `🎉 <@${author.id}>`, embeds: [embed], allowedMentions: { users: [author.id] } })
    .catch((err) => console.warn(`[gtn] win message failed: ${err.message}`));

  if (settings.winnerRoleId && member) await giveWinnerRole(guild, member, settings);
  if (settings.winDm) await author.send(`${fill(settings.winDm)}\n-# ${guild.name}`).catch(() => {});

  if (settings.autoRestart) {
    setTimeout(() => {
      const now = getGtn(guild.id);
      if (now.enabled && !now.round) startRound(guild).catch((err) => console.error('[gtn] restart failed', err));
    }, RESTART_DELAY_MS);
  }
}

async function giveWinnerRole(guild, member, settings) {
  const role = guild.roles.cache.get(settings.winnerRoleId);
  if (!role) return;
  if (settings.winnerRoleLatestOnly && settings.lastWinnerId && settings.lastWinnerId !== member.id) {
    const previous = await guild.members.fetch(settings.lastWinnerId).catch(() => null);
    await previous?.roles.remove(role, 'Guess The Number: new winner').catch(() => {});
  }
  await member.roles.add(role, 'Guess The Number winner').catch((err) => console.warn(`[gtn] winner role failed: ${err.message}`));
}
