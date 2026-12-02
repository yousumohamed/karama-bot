import { entersState, getVoiceConnection, joinVoiceChannel, VoiceConnectionStatus } from '@discordjs/voice';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { getSection, setSection } from '../storage.js';

// Keeps the bot sitting in one voice channel per server, 24/7, until ?leave.
// If it gets kicked, moved, or loses connection, it comes back on its own.
// The chosen channel is saved, so it also rejoins after a restart.

const VOICE_TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];
const MAX_RETRY_MS = 5 * 60_000;

export const getVoiceSettings = (guildId) => getSection(guildId, 'voice', { channelId: null });
const setVoiceChannel = (guildId, channelId) => setSection(guildId, 'voice', { channelId });

const retries = new Map(); // guildId -> { timer, attempts }
const wired = new WeakSet(); // connections we've already attached listeners to

/** Finds a voice channel from a #mention, an ID or a name; with no text, the author's current voice channel. */
export function resolveVoiceChannel(message, text) {
  if (!text) return message.member.voice.channel;
  const name = text.replace(/^#/, '').toLowerCase();
  const channel =
    message.mentions.channels.first() ??
    message.guild.channels.cache.get(text.replace(/\D/g, '')) ??
    message.guild.channels.cache.find((c) => VOICE_TYPES.includes(c.type) && c.name.toLowerCase() === name);
  return VOICE_TYPES.includes(channel?.type) ? channel : null;
}

/** Returns why the bot can't join the channel, or null when it can. */
export function voiceProblem(channel) {
  const perms = channel.permissionsFor(channel.guild.members.me);
  if (!perms?.has(PermissionFlagsBits.ViewChannel)) return `I can’t see ${channel}.`;
  if (!perms.has(PermissionFlagsBits.Connect)) return `I’m missing the **Connect** permission in ${channel}.`;
  if (channel.full && !perms.has(PermissionFlagsBits.MoveMembers)) return `${channel} is full.`;
  return null;
}

function connect(channel) {
  const { guild } = channel;
  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
    selfMute: true,
  });
  if (wired.has(connection)) return;
  wired.add(connection);

  connection.on(VoiceConnectionStatus.Ready, () => retries.delete(guild.id));
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      // A short drop or a server-side move reconnects by itself within a few seconds.
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      connection.destroy();
    }
  });
  connection.on(VoiceConnectionStatus.Destroyed, () => scheduleRejoin(guild.client, guild.id));
  connection.on('error', (err) => console.warn(`[voice] ${guild.name}: ${err.message}`));
}

/** Rejoins the saved channel after a delay that grows with each failed try (5 s … 5 min). */
function scheduleRejoin(client, guildId) {
  if (!getVoiceSettings(guildId).channelId) return;
  const retry = retries.get(guildId) ?? { attempts: 0 };
  clearTimeout(retry.timer);
  const delay = Math.min(5_000 * 2 ** retry.attempts, MAX_RETRY_MS);
  retry.attempts++;
  retry.timer = setTimeout(() => rejoin(client, guildId), delay);
  retries.set(guildId, retry);
}

async function rejoin(client, guildId) {
  const { channelId } = getVoiceSettings(guildId);
  if (!channelId) return;
  const channel = await client.channels.fetch(channelId).catch((err) => (err.status === 404 ? null : undefined));
  if (channel === null) {
    // The channel was deleted — stop trying.
    setVoiceChannel(guildId, null);
    return console.warn(`[voice] saved voice channel ${channelId} no longer exists, forgetting it`);
  }
  if (!channel) return scheduleRejoin(client, guildId); // Discord hiccup, try again later
  connect(channel);
}

/** ?join — saves the channel and connects. */
export function stayIn(channel) {
  const { guild } = channel;
  clearTimeout(retries.get(guild.id)?.timer);
  retries.delete(guild.id);
  setVoiceChannel(guild.id, channel.id);
  connect(channel);
}

/** ?leave — forgets the channel first (so nothing rejoins), then disconnects. Returns false if it wasn't in one. */
export function leave(guild) {
  const wasSet = Boolean(getVoiceSettings(guild.id).channelId);
  clearTimeout(retries.get(guild.id)?.timer);
  retries.delete(guild.id);
  setVoiceChannel(guild.id, null);
  const connection = getVoiceConnection(guild.id);
  connection?.destroy();
  return wasSet || Boolean(connection);
}

/** On startup: rejoin every server's saved channel. */
export function rejoinAll(client) {
  for (const guildId of client.guilds.cache.keys()) {
    if (getVoiceSettings(guildId).channelId) rejoin(client, guildId);
  }
}

/** Voice state changes: if someone kicks or drags the bot elsewhere, go back to the saved channel. */
export function onVoiceStateUpdate(oldState, newState) {
  if (newState.id !== newState.client.user.id) return;
  const { channelId } = getVoiceSettings(newState.guild.id);
  if (!channelId || newState.channelId === channelId) return;
  scheduleRejoin(newState.client, newState.guild.id);
}
