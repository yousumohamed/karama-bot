import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { ephemeral } from '../ui.js';
import { autoRoleProblem, channelWarning } from '../welcome/checks.js';
import { fmt, startRound, stopGame } from './game.js';
import {
  buildSetupPanel,
  channelView,
  cooldownModal,
  leaderboardView,
  limitModal,
  numberModal,
  rangeModal,
  resetStatsView,
  roleView,
  winDmModal,
  winMessageModal,
} from './panel.js';
import { getGtn, LIMITS, resetGtnStats, updateGtn } from './settings.js';

const running = (s) => s.enabled && s.round;

/** Re-renders the setup panel after a change made from an ephemeral sub-menu. */
async function refreshPanel(i, panelId) {
  if (!panelId) return;
  const message = await i.channel?.messages.fetch(panelId).catch(() => null);
  await message?.edit(buildSetupPanel(getGtn(i.guildId))).catch(() => {});
}

/** Saves a change and re-renders the panel the interaction came from. */
const updatePanel = (i, patch) => i.update(buildSetupPanel(updateGtn(i.guildId, patch)));

const toggle = (key) => (i) => updatePanel(i, { [key]: !getGtn(i.guildId)[key] });

/** For modal submits: a whole number in [min, max], or null. */
function wholeNumber(text, min, max) {
  const n = Number(text.trim().replace(/,/g, ''));
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

// ─── Settings menu ──────────────────────────────────────────────────────────

const menuHandlers = {
  channel: (i) => i.reply(ephemeral(channelView(i.message.id))),
  range: (i) => i.showModal(rangeModal(getGtn(i.guildId))),
  set_number: (i) => i.showModal(numberModal(getGtn(i.guildId))),
  hints: toggle('hints'),
  one_reaction: toggle('oneReaction'),
  hot_cold: toggle('hotCold'),
  delete_invalid: toggle('deleteInvalid'),
  turn: toggle('turnMode'),
  limit: (i) => i.showModal(limitModal(getGtn(i.guildId))),
  cooldown: (i) => i.showModal(cooldownModal(getGtn(i.guildId))),
  auto_restart: toggle('autoRestart'),
  win_message: (i) => i.showModal(winMessageModal(getGtn(i.guildId))),
  win_dm: (i) => i.showModal(winDmModal(getGtn(i.guildId))),
  winner_role: (i) => i.reply(ephemeral(roleView(getGtn(i.guildId), i.message.id))),
  reset_stats: (i) => i.reply(ephemeral(resetStatsView())),
};

// ─── Buttons, sub-menus and modals ──────────────────────────────────────────

const handlers = {
  menu: (i) => menuHandlers[i.values[0]]?.(i),

  async start(i) {
    const settings = getGtn(i.guildId);
    if (!settings.channelId) return i.reply(ephemeral('❌ Pick a **Game Channel** from the menu first.'));
    await i.deferUpdate();
    await startRound(i.guild, { reason: `▶️ A new game was started by <@${i.user.id}>!` });
    await i.editReply(buildSetupPanel(getGtn(i.guildId)));
    const channel = i.guild.channels.cache.get(settings.channelId);
    const warning = channel ? channelWarning(channel) : '';
    await i.followUp(ephemeral(`✅ Game started in <#${settings.channelId}>.${warning}`));
  },

  async stop(i) {
    await i.deferUpdate();
    await stopGame(i.guild, i.user.id);
    await i.editReply(buildSetupPanel(getGtn(i.guildId)));
  },

  async new_number(i) {
    if (!running(getGtn(i.guildId))) return i.reply(ephemeral('❌ The game isn’t running. Press **Start Game** first.'));
    await i.deferUpdate();
    await startRound(i.guild, { reason: '🔄 An admin picked a new number — new round!' });
    await i.followUp(ephemeral('✅ New random number picked and a new round started.'));
  },

  show_number(i) {
    const { round } = getGtn(i.guildId);
    if (!round) return i.reply(ephemeral('❌ There’s no round running right now.'));
    return i.reply(ephemeral(`🤫 The secret number is **${fmt(round.number)}**. Don’t tell anyone!`));
  },

  leaderboard: (i) => i.reply(ephemeral(leaderboardView(i.guild))),

  async set_channel(i, panelId) {
    const channel = i.channels.first();
    const settings = updateGtn(i.guildId, { channelId: channel.id });
    await i.update({ content: `✅ The game will be played in ${channel}.${channelWarning(channel)}`, components: [] });
    await refreshPanel(i, panelId);
    // Move a running game to the new channel straight away.
    if (running(settings)) await startRound(i.guild, { reason: '💬 The game moved to this channel — new round!' });
  },

  async set_role(i, panelId) {
    const role = i.roles.first();
    const problem = autoRoleProblem(role)?.replace('an auto role', 'a winner role');
    if (problem) return i.update({ content: `❌ ${problem}`, components: [] });
    const settings = updateGtn(i.guildId, { winnerRoleId: role.id });
    await i.update(roleView(settings, panelId));
    await i.followUp(ephemeral(`✅ Winners will get ${role}.`));
    await refreshPanel(i, panelId);
  },

  async clear_role(i, panelId) {
    updateGtn(i.guildId, { winnerRoleId: null });
    await i.update({ content: '✅ Winners won’t get a role any more.', components: [] });
    await refreshPanel(i, panelId);
  },

  async t_latest(i, panelId) {
    const settings = updateGtn(i.guildId, { winnerRoleLatestOnly: !getGtn(i.guildId).winnerRoleLatestOnly });
    await i.update(roleView(settings, panelId));
    await refreshPanel(i, panelId);
  },

  reset_stats_confirm(i) {
    resetGtnStats(i.guildId);
    return i.update({ content: '🧹 The leaderboard has been reset.', components: [] });
  },

  // Modals opened from the panel's menu: save, then re-render that panel.
  async m_range(i) {
    const min = wholeNumber(i.fields.getTextInputValue('min'), 0, LIMITS.maxNumber);
    const max = wholeNumber(i.fields.getTextInputValue('max'), 0, LIMITS.maxNumber);
    if (min === null || max === null || max <= min) {
      return i.reply(ephemeral(`❌ Enter two whole numbers from 0 to ${fmt(LIMITS.maxNumber)}, with the highest above the lowest.`));
    }
    const settings = updateGtn(i.guildId, { min, max });
    await i.deferUpdate();
    if (running(settings)) await startRound(i.guild, { reason: `🔢 The range changed to **${fmt(min)} – ${fmt(max)}** — new round!` });
    await i.editReply(buildSetupPanel(getGtn(i.guildId)));
    await i.followUp(ephemeral(`✅ Range set to **${fmt(min)} – ${fmt(max)}**.${running(settings) ? ' A new round started.' : ''}`));
  },

  async m_number(i) {
    const settings = getGtn(i.guildId);
    const number = wholeNumber(i.fields.getTextInputValue('number'), settings.min, settings.max);
    if (number === null) return i.reply(ephemeral(`❌ Enter a whole number from ${fmt(settings.min)} to ${fmt(settings.max)}.`));
    if (!settings.channelId) return i.reply(ephemeral('❌ Pick a **Game Channel** from the menu first.'));
    await i.deferUpdate();
    await startRound(i.guild, { number, reason: '🔄 New round!' });
    await i.editReply(buildSetupPanel(getGtn(i.guildId)));
    await i.followUp(ephemeral(`✅ A new round started with the number **${fmt(number)}**. 🤫`));
  },

  async m_limit(i) {
    const limit = wholeNumber(i.fields.getTextInputValue('limit'), 0, LIMITS.maxGuesses);
    if (limit === null) return i.reply(ephemeral(`❌ Enter a whole number from 0 to ${LIMITS.maxGuesses}.`));
    await updatePanel(i, { guessLimit: limit });
  },

  async m_cooldown(i) {
    const cooldown = wholeNumber(i.fields.getTextInputValue('cooldown'), 0, LIMITS.maxCooldown);
    if (cooldown === null) return i.reply(ephemeral(`❌ Enter a whole number of seconds from 0 to ${LIMITS.maxCooldown}.`));
    await updatePanel(i, { cooldown });
  },

  async m_win(i) {
    await updatePanel(i, { winMessage: i.fields.getTextInputValue('message').trim() });
    await i.followUp(ephemeral('✅ Win message updated.'));
  },

  async m_dm(i) {
    const winDm = i.fields.getTextInputValue('message').trim();
    await updatePanel(i, { winDm });
    await i.followUp(ephemeral(winDm ? '✅ Winners will get this DM.' : '✅ Win DMs turned off.'));
  },
};

export async function handleGtnInteraction(i) {
  if (!i.inCachedGuild()) return;
  const [, action, panelId] = i.customId.split(':');
  const handler = handlers[action];
  if (!handler) return;
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
    return i.reply({ content: '❌ You need the **Manage Server** permission to use this.', flags: MessageFlags.Ephemeral });
  }
  return handler(i, panelId);
}
