import { randomInt } from 'node:crypto';
import { ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { BRAND_COLOR, PREFIX } from '../config.js';
import { ephemeral, row } from '../ui.js';
import { createLudoGame, handleLudoInteraction } from './ludo.js';

// Shared Taraq lobby: ?taraq shows only the shuffled order; ?trq hands that
// order into the Ludo game. Players join with a button and the host starts.
// Lobbies only live in memory — they are short-lived, so a restart just ends them.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 50;
const EXPIRE_MINUTES = 60;
const SHUFFLE_FRAMES = 3;
const FRAME_MS = 700;

/** Open lobbies, keyed by the lobby message ID. */
const lobbies = new Map();

const button = (action, label, emoji, style) =>
  new ButtonBuilder().setCustomId(`taraq:${action}`).setLabel(label).setEmoji(emoji).setStyle(style);

/** Fisher–Yates shuffle using a crypto-strength random source. */
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const orderLines = (ids) =>
  ids
    .map((id, n) => {
      const tag = n === 0 ? ' — **first**' : n === ids.length - 1 ? ' — **last**' : '';
      return `**${n + 1}.** <@${id}>${tag}`;
    })
    .join('\n');

// ─── Views ──────────────────────────────────────────────────────────────────

function lobbyView(lobby) {
  const count = lobby.max ? `${lobby.players.length}/${lobby.max}` : `${lobby.players.length}`;
  const playerFields = [];
  let fieldValue = '';
  for (const id of lobby.players) {
    const line = `• <@${id}>`;
    if (fieldValue && fieldValue.length + line.length + 1 > 1024) {
      playerFields.push({ name: `👥 Players (${count})`, value: fieldValue });
      fieldValue = '';
    }
    fieldValue += `${fieldValue ? '\n' : ''}${line}`;
  }
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle('🎲 Taraq Lobby')
    .setDescription(
      [
        `**Host:** <@${lobby.hostId}>`,
        '',
        'Click **Join** to get in. When everyone is in, the host presses **Start**',
        'and the bot shuffles all players into a random order.',
        lobby.playLudo ? 'The first player then starts the Ludo game.' : 'The final order is shown; no Ludo game starts.',
      ].join('\n'),
    )
    .setFooter({ text: `Needs at least ${MIN_PLAYERS} players • Closes after ${EXPIRE_MINUTES} minutes` });
  embed.addFields(playerFields.length ? [...playerFields, ...(fieldValue ? [{ name: `👥 Players (${count})`, value: fieldValue }] : [])] : [{ name: `👥 Players (${count})`, value: fieldValue || 'No players yet.' }]);

  const full = lobby.max && lobby.players.length >= lobby.max;
  return {
    embeds: [embed],
    components: [
      row(
        button('join', full ? 'Full' : 'Join', '✅', ButtonStyle.Success).setDisabled(Boolean(full)),
        button('leave', 'Leave', '🚪', ButtonStyle.Secondary),
        button('start', 'Start', '🎲', ButtonStyle.Primary).setDisabled(lobby.players.length < MIN_PLAYERS),
        button('cancel', 'Cancel', '✖️', ButtonStyle.Danger),
      ),
    ],
    allowedMentions: { parse: [] },
  };
}

function shufflingView(lobby, frame) {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(`🎲 Shuffling${'.'.repeat(frame + 1)}`)
        .setDescription(orderLines(shuffle(lobby.players)).replace(/ — \*\*(first|last)\*\*/g, '')),
    ],
    components: [],
    allowedMentions: { parse: [] },
  };
}

function resultView(lobby, order) {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle('🎲 Taraq — Final Order')
        .setDescription(orderLines(order))
        .setFooter({ text: `${order.length} players • Host: ${lobby.hostName}` })
        .setTimestamp(),
    ],
    components: [],
    allowedMentions: { parse: [] },
  };
}

const closedView = (text) => ({
  embeds: [new EmbedBuilder().setColor(0x99aab5).setTitle('🎲 Taraq Lobby').setDescription(text)],
  components: [],
  allowedMentions: { parse: [] },
});

// ─── Lifecycle ──────────────────────────────────────────────────────────────

function closeLobby(lobby) {
  clearTimeout(lobby.timer);
  lobbies.delete(lobby.messageId);
}

/** Posts a new lobby in the channel of `message`, with its author as host. */
export async function createLobby(message, max, { playLudo = false } = {}) {
  const lobby = {
    hostId: message.author.id,
    hostName: message.member?.displayName ?? message.author.username,
    players: [message.author.id],
    playerNames: { [message.author.id]: message.member?.displayName ?? message.author.username },
    max,
    playLudo,
    started: false,
  };
  const sent = await message.channel.send(lobbyView(lobby));
  lobby.messageId = sent.id;
  lobby.timer = setTimeout(() => {
    if (lobbies.get(sent.id) !== lobby) return;
    closeLobby(lobby);
    sent.edit(closedView(`⌛ This lobby closed after ${EXPIRE_MINUTES} minutes without starting.`)).catch(() => {});
  }, EXPIRE_MINUTES * 60_000);
  lobbies.set(sent.id, lobby);
  return sent;
}

const canManage = (i, lobby) =>
  i.user.id === lobby.hostId || i.memberPermissions?.has(PermissionFlagsBits.ManageMessages);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ─── Buttons ────────────────────────────────────────────────────────────────

const handlers = {
  join(i, lobby) {
    if (lobby.players.includes(i.user.id)) return i.reply(ephemeral('ℹ️ You’re already in this lobby.'));
    if (lobby.max && lobby.players.length >= lobby.max) return i.reply(ephemeral('❌ This lobby is full.'));
    lobby.players.push(i.user.id);
    lobby.playerNames[i.user.id] = i.member?.displayName ?? i.user.globalName ?? i.user.username;
    return i.update(lobbyView(lobby));
  },

  leave(i, lobby) {
    if (i.user.id === lobby.hostId) {
      return i.reply(ephemeral('❌ You’re the host — press **Cancel** if you want to close the lobby.'));
    }
    if (!lobby.players.includes(i.user.id)) return i.reply(ephemeral('ℹ️ You’re not in this lobby.'));
    lobby.players = lobby.players.filter((id) => id !== i.user.id);
    delete lobby.playerNames[i.user.id];
    return i.update(lobbyView(lobby));
  },

  async start(i, lobby) {
    if (!canManage(i, lobby)) return i.reply(ephemeral('❌ Only the host can start the lobby.'));
    if (lobby.players.length < MIN_PLAYERS) {
      return i.reply(ephemeral(`❌ You need at least ${MIN_PLAYERS} players to start.`));
    }
    // Mark it started before any await so a double click can't shuffle twice.
    lobby.started = true;
    clearTimeout(lobby.timer);
    try {
      await i.update(shufflingView(lobby, 0));
      for (let frame = 1; frame < SHUFFLE_FRAMES; frame++) {
        await wait(FRAME_MS);
        await i.message.edit(shufflingView(lobby, frame)).catch(() => {});
      }
      await wait(FRAME_MS);
      const order = shuffle(lobby.players);
      if (lobby.playLudo) await createLudoGame(i.message, lobby, order);
      else await i.message.edit(resultView(lobby, order));
    } finally {
      closeLobby(lobby);
    }
  },

  cancel(i, lobby) {
    if (!canManage(i, lobby)) return i.reply(ephemeral('❌ Only the host can cancel the lobby.'));
    closeLobby(lobby);
    return i.update(closedView(`✖️ This lobby was cancelled by <@${i.user.id}>.`));
  },
};

export async function handleTaraqInteraction(i) {
  if (!i.inCachedGuild()) return;
  if ((i.isButton() || i.isStringSelectMenu()) && i.customId.startsWith('taraq:ludo_')) {
    return handleLudoInteraction(i);
  }
  if (!i.isButton()) return;
  const handler = handlers[i.customId.split(':')[1]];
  if (!handler) return;

  const lobby = lobbies.get(i.message.id);
  if (!lobby) {
    // Lobby ended or the bot restarted — remove the dead buttons.
    return i.update(closedView(`⌛ This lobby is no longer active. Start a new one with \`${PREFIX}taraq\`.`));
  }
  if (lobby.started) return i.reply(ephemeral('🎲 The lobby is already being shuffled.'));
  return handler(i, lobby);
}
