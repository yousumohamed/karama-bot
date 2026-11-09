import { EmbedBuilder } from 'discord.js';
import { getSection, setSection } from '../storage.js';
import { resolveImage } from '../welcome/images.js';
import { parseColor } from '../welcome/message.js';
import { getWelcome } from '../welcome/settings.js';

export const UPDATE_MINUTES = 30;
// The ping is sampled every SAMPLE_MINUTES; the graph shows the last HISTORY samples (1 hour).
const SAMPLE_MINUTES = 5;
const HISTORY = 12;

// Gateway ping samples, oldest first — drawn as the graph.
const pings = [];

const DEFAULT_STATUS = { channelId: null, messageId: null };
export const getStatusSettings = (guildId) => getSection(guildId, 'status', DEFAULT_STATUS);
export const setStatusSettings = (guildId, settings) => setSection(guildId, 'status', settings);

const BLOCKS = '▁▂▃▄▅▆▇█';

const quality = (ms) =>
  ms < 0 ? '⚪ Checking…' : ms < 100 ? '🟢 Excellent' : ms < 200 ? '🟢 Good' : ms < 400 ? '🟡 Fair' : '🔴 Slow';

/**
 * A small line graph of recent pings, plus avg/low/high, in a code block.
 * Bars are scaled over at least 50 ms so tiny jitter (40 vs 42 ms) doesn't look like a spike.
 */
function pingGraph(history) {
  if (!history.length) return '```\nCollecting ping data…\n```';
  const low = Math.min(...history);
  const high = Math.max(...history);
  const span = Math.max(high - low, 50);
  const bars = history.map((ms) => BLOCKS[Math.round(((ms - low) / span) * (BLOCKS.length - 1))]).join('');
  const avg = Math.round(history.reduce((sum, ms) => sum + ms, 0) / history.length);
  return [
    '```',
    `${'·'.repeat(HISTORY - history.length)}${bars}  last hour`,
    `avg ${avg} ms · low ${low} ms · high ${high} ms`,
    '```',
  ].join('\n');
}

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${d}d ${h}h ${m}m`;
}

/**
 * Builds the status message in the same card style as the welcome message:
 * bold title, short text blocks, and the server's welcome background image at the bottom.
 * live = the 30-minute post (shows "Next update"); otherwise a one-off ?ping reply.
 */
export async function buildStatusMessage(client, guild, { live = false } = {}) {
  const ping = Math.round(client.ws.ping);
  const history = (ping >= 0 ? [...pings, ping] : pings).slice(-HISTORY);
  const users = client.guilds.cache.reduce((sum, g) => sum + g.memberCount, 0);
  const welcome = getWelcome(guild.id);

  const embed = new EmbedBuilder()
    .setColor(parseColor(welcome.color))
    .setTitle(`🟢 ${client.user.username} Bot Status`)
    .setDescription(
      [
        '**Bot-ku waa mid firfircoon oo shaqeynaya.**',
        [`📶 **Gateway Ping:** ${ping >= 0 ? `\`${ping} ms\` ` : ''}${quality(ping)}`, pingGraph(history)].join('\n'),
        `⏱️ **Uptime (Tan iyo markii uu shaqo bilaabay):** ${formatUptime(process.uptime())}`,
        [
          `🌐 **Servers (Server-rada):** ${client.guilds.cache.size}`,
          `👥 **Users (Isticmaalayaasha):** ${users.toLocaleString('en-US')}`,
        ].join('\n'),
        live
          ? `🔄 **Next Update (Cusboonaysiinta Xigta):** ${UPDATE_MINUTES} daqiiqo`
          : `💾 **Memory (Xusuusta):** ${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB`,
      ].join('\n\n'),
    )
    .setFooter({ text: `${client.user.username} status monitor` })
    .setTimestamp();

  // Reuse the welcome background so both cards look alike ("avatar" = the bot's avatar here).
  const image = await resolveImage(welcome.image, guild.members.me).catch(() => null);
  if (image) embed.setImage(image.url);

  return { embeds: [embed], files: image?.file ? [image.file] : [] };
}

/** Posts a fresh status message in one server and deletes the previous one, so only the latest stays. */
export async function updateStatusMessage(client, guildId) {
  const settings = getStatusSettings(guildId);
  if (!settings.channelId) return;
  const channel = await client.channels.fetch(settings.channelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const sent = await channel
    .send(await buildStatusMessage(client, channel.guild, { live: true }))
    .catch((err) => console.warn(`[status] send failed: ${err.message}`));
  if (!sent) return;
  if (settings.messageId) await channel.messages.delete(settings.messageId).catch(() => {});
  setStatusSettings(guildId, { ...settings, messageId: sent.id });
}

export function startStatusUpdater(client) {
  const sample = () => {
    if (client.ws.ping < 0) return;
    pings.push(Math.round(client.ws.ping));
    if (pings.length > HISTORY) pings.shift();
  };
  const tick = async () => {
    for (const guildId of client.guilds.cache.keys()) await updateStatusMessage(client, guildId);
  };
  setInterval(sample, SAMPLE_MINUTES * 60_000);
  // First post once the gateway has measured a ping, then every UPDATE_MINUTES.
  setTimeout(tick, 15_000);
  setInterval(tick, UPDATE_MINUTES * 60_000);
}
