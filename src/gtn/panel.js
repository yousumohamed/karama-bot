import {
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputStyle,
} from 'discord.js';
import { BRAND_COLOR, PREFIX } from '../config.js';
import { row, textField } from '../ui.js';
import { fmt } from './game.js';
import { getGtnStats, leaderboard, LIMITS, PLACEHOLDER_HELP } from './settings.js';

// Every custom ID is "gtn:<action>[:<panelMessageId>]".
const id = (action, panelId) => (panelId ? `gtn:${action}:${panelId}` : `gtn:${action}`);

const button = (action, label, emoji, style = ButtonStyle.Secondary, panelId) =>
  new ButtonBuilder().setCustomId(id(action, panelId)).setLabel(label).setEmoji(emoji).setStyle(style);

const onOff = (on) => (on ? '🟢 On' : '🔴 Off');
const MEDALS = ['🥇', '🥈', '🥉'];

// The settings menu: [value, label, description, emoji]
const MENU = [
  ['channel', 'Game Channel', 'Change the channel the game is played in', '💬'],
  ['range', 'Number Range', 'Change the lowest and highest number', '🔢'],
  ['set_number', 'Set the Number', 'Pick the secret number yourself', '1️⃣'],
  ['hints', 'Higher or Lower Hints', 'React ⬆️ / ⬇️ on wrong guesses', '⬆️'],
  ['one_reaction', 'One Reaction Only', 'Faster: only ⬆️ / ⬇️ on wrong guesses, no ❌', '⚡'],
  ['hot_cold', 'Hot / Cold Hint', 'React 🔥 when a guess is very close', '🔥'],
  ['delete_invalid', 'Delete Non-Numbers', 'Delete messages in the game channel that aren’t guesses', '🗑️'],
  ['turn', 'Turn Guessing', 'Nobody can guess twice in a row', '🔁'],
  ['limit', 'Limited Guesses', 'Each member gets a set number of guesses per round', '🔒'],
  ['cooldown', 'Guess Cooldown', 'Seconds a member waits between guesses', '⏳'],
  ['auto_restart', 'Auto New Round', 'Start a new round right after someone wins', '♻️'],
  ['win_message', 'Win Message', 'Customize the winner announcement', '✍️'],
  ['win_dm', 'Win DM', 'Send the winner a private message', '📩'],
  ['winner_role', 'Winner Role', 'Give the winner a role', '👑'],
  ['reset_stats', 'Reset Leaderboard', 'Clear all wins and guesses', '🧹'],
];

export function buildSetupPanel(settings) {
  const running = settings.enabled && settings.round;
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle('🔢 Guess The Number — Setup')
    .setDescription(
      [
        `• **Status:** ${running ? '🟢 Running' : '🔴 Stopped'}`,
        `• **Channel:** ${settings.channelId ? `<#${settings.channelId}>` : '`None` — pick one first'}`,
        `• **Range:** ${fmt(settings.min)} – ${fmt(settings.max)}`,
        `• **Hints:** ${onOff(settings.hints)}  •  **One Reaction Only:** ${onOff(settings.oneReaction)}  •  **Hot / Cold:** ${onOff(settings.hotCold)}`,
        `• **Delete Non-Numbers:** ${onOff(settings.deleteInvalid)}  •  **Turn Guessing:** ${onOff(settings.turnMode)}`,
        `• **Guess Limit:** ${settings.guessLimit ? `${settings.guessLimit} per round` : 'Unlimited'}  •  **Cooldown:** ${settings.cooldown ? `${settings.cooldown}s` : 'Off'}`,
        `• **Auto New Round:** ${onOff(settings.autoRestart)}  •  **Win DM:** ${onOff(Boolean(settings.winDm))}`,
        `• **Winner Role:** ${settings.winnerRoleId ? `<@&${settings.winnerRoleId}>${settings.winnerRoleLatestOnly ? ' (latest winner only)' : ''}` : '`None`'}`,
        '',
        '💡 *Pick a setting from the menu below.*',
        `💡 *Players use \`${PREFIX}gtn lb\` for the leaderboard and \`${PREFIX}gtn info\` for the current round.*`,
      ].join('\n'),
    );

  const menu = new StringSelectMenuBuilder()
    .setCustomId(id('menu'))
    .setPlaceholder('Select a setting')
    .addOptions(MENU.map(([value, label, description, emoji]) => ({ value, label, description, emoji })));

  return {
    embeds: [embed],
    components: [
      row(menu),
      row(
        running
          ? button('stop', 'Stop Game', '⏹️', ButtonStyle.Danger)
          : button('start', 'Start Game', '▶️', ButtonStyle.Success),
        button('new_number', 'New Number', '🔄'),
        button('show_number', 'Show Number', '🤫'),
        button('leaderboard', 'Leaderboard', '🏆', ButtonStyle.Primary),
      ),
    ],
    allowedMentions: { parse: [] },
  };
}

export function channelView(panelId) {
  return {
    content: '💬 Pick the channel the game is played in:',
    components: [
      row(
        new ChannelSelectMenuBuilder()
          .setCustomId(id('set_channel', panelId))
          .setChannelTypes(ChannelType.GuildText)
          .setPlaceholder('Select a channel'),
      ),
    ],
  };
}

export function roleView(settings, panelId) {
  const select = new RoleSelectMenuBuilder().setCustomId(id('set_role', panelId)).setPlaceholder('Select the winner role');
  if (settings.winnerRoleId) select.setDefaultRoles(settings.winnerRoleId);
  return {
    content:
      '👑 Pick the role winners get.\n' +
      `**Latest winner only:** ${onOff(settings.winnerRoleLatestOnly)} — when on, the previous winner loses the role.`,
    components: [
      row(select),
      row(
        button('t_latest', `Latest Winner Only: ${settings.winnerRoleLatestOnly ? 'On' : 'Off'}`, '🔁', ButtonStyle.Secondary, panelId),
        button('clear_role', 'No Role', '🗑️', ButtonStyle.Danger, panelId),
      ),
    ],
    allowedMentions: { parse: [] },
  };
}

export function resetStatsView() {
  return {
    content: '🧹 This clears **all** wins and guesses from the leaderboard. It can’t be undone.',
    components: [row(button('reset_stats_confirm', 'Yes, reset the leaderboard', '🧹', ButtonStyle.Danger))],
  };
}

const modal = (action, title, ...fields) =>
  new ModalBuilder().setCustomId(id(action)).setTitle(title).addLabelComponents(...fields);

export const rangeModal = (s) =>
  modal(
    'm_range',
    'Number Range',
    textField('min', 'Lowest number', { value: String(s.min), required: true, max: 10 }),
    textField('max', 'Highest number', { value: String(s.max), required: true, max: 10, description: `Up to ${fmt(LIMITS.maxNumber)}` }),
  );

export const numberModal = (s) =>
  modal(
    'm_number',
    'Set the Number',
    textField('number', `Secret number (${fmt(s.min)} – ${fmt(s.max)})`, {
      required: true,
      max: 10,
      description: 'This starts a new round with your number.',
    }),
  );

export const limitModal = (s) =>
  modal(
    'm_limit',
    'Limited Guesses',
    textField('limit', 'Guesses per member each round', {
      value: String(s.guessLimit),
      required: true,
      max: 3,
      description: `0 = unlimited, up to ${LIMITS.maxGuesses}`,
    }),
  );

export const cooldownModal = (s) =>
  modal(
    'm_cooldown',
    'Guess Cooldown',
    textField('cooldown', 'Seconds between a member’s guesses', {
      value: String(s.cooldown),
      required: true,
      max: 4,
      description: `0 = off, up to ${LIMITS.maxCooldown}`,
    }),
  );

export const winMessageModal = (s) =>
  modal(
    'm_win',
    'Win Message',
    textField('message', 'Winner announcement', {
      style: TextInputStyle.Paragraph,
      value: s.winMessage,
      required: true,
      max: LIMITS.winMessage,
      description: `Placeholders: ${PLACEHOLDER_HELP}`,
    }),
  );

export const winDmModal = (s) =>
  modal(
    'm_dm',
    'Win DM',
    textField('message', 'Private message to the winner', {
      style: TextInputStyle.Paragraph,
      value: s.winDm || undefined,
      placeholder: 'Leave empty to turn Win DMs off',
      max: LIMITS.winMessage,
      description: `Placeholders: ${PLACEHOLDER_HELP}`,
    }),
  );

// ─── Leaderboard & stats (also used by ?gtn lb / ?gtn stats) ─────────────────

export function leaderboardView(guild) {
  const board = leaderboard(guild.id);
  const { rounds } = getGtnStats(guild.id);
  const lines = board
    .slice(0, 10)
    .map(
      (s, i) =>
        `${MEDALS[i] ?? `**${i + 1}.**`} <@${s.id}> — **${fmt(s.wins)}** win${s.wins === 1 ? '' : 's'} · ${fmt(s.guesses)} guesses`,
    );
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle('🏆 Guess The Number — Leaderboard')
        .setDescription(lines.length ? lines.join('\n') : '*No winners yet — be the first!*')
        .setFooter({ text: `${fmt(rounds)} round${rounds === 1 ? '' : 's'} played • ${guild.name}` }),
    ],
    allowedMentions: { parse: [] },
  };
}

export function statsView(guild, member) {
  const stats = getGtnStats(guild.id).users[member.id] ?? { wins: 0, guesses: 0 };
  const rank = leaderboard(guild.id).findIndex((s) => s.id === member.id);
  const perWin = stats.wins ? (stats.guesses / stats.wins).toFixed(1) : '—';
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(`📊 ${member.displayName} — Guess The Number`)
        .addFields(
          { name: '🏅 Wins', value: fmt(stats.wins), inline: true },
          { name: '🎯 Guesses', value: fmt(stats.guesses), inline: true },
          { name: '📈 Guesses per win', value: perWin, inline: true },
          { name: '🏆 Rank', value: rank >= 0 ? `#${rank + 1}` : 'Unranked', inline: true },
        ),
    ],
  };
}
