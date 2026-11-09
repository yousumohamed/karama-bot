import { EmbedBuilder, Routes } from 'discord.js';
import { getSection, setSection } from '../storage.js';

export const UPDATE_MINUTES = 30;
// The ping is sampled every SAMPLE_MINUTES; the card shows avg/low/high of the last hour.
const SAMPLE_MINUTES = 5;
const HISTORY = 12;
// Below this many samples the "last hour" numbers would be meaningless, so they're hidden.
const MIN_SAMPLES = 3;

// Gateway ping samples, oldest first.
const pings = [];

const DEFAULT_STATUS = { channelId: null, messageId: null };
export const getStatusSettings = (guildId) => getSection(guildId, 'status', DEFAULT_STATUS);
export const setStatusSettings = (guildId, settings) => setSection(guildId, 'status', settings);

// [upper limit in ms, label, emoji, embed colour, signal bars out of 5]
const LEVELS = [
  [100, 'Excellent', '🟢', 0x57f287, 5],
  [200, 'Good', '🟢', 0x57f287, 4],
  [300, 'Fair', '🟡', 0xfee75c, 3],
  [400, 'Slow', '🟠', 0xf0883e, 2],
  [Infinity, 'Very slow', '🔴', 0xed4245, 1],
];
const level = (ms) => LEVELS.find(([limit]) => ms < limit);
const signal = (bars) => '▰'.repeat(bars) + '▱'.repeat(5 - bars);

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m} min`;
  return 'just started (hadda bilaabay)';
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Discord only reports the gateway ping after the first heartbeat, up to ~45 s after
 * the bot starts. Wait a little for it; if it still isn't there, time a request to
 * Discord's API ourselves so the card never gets stuck on "Checking…".
 */
async function measurePing(client, waitMs = 10_000) {
  for (const end = Date.now() + waitMs; client.ws.ping < 0 && Date.now() < end; ) await wait(1000);
  if (client.ws.ping >= 0) return Math.round(client.ws.ping);
  try {
    const start = performance.now();
    await client.rest.get(Routes.gateway());
    return Math.round(performance.now() - start);
  } catch {
    return -1;
  }
}

/**
 * Builds the status card. The ping is the headline: big number, quality label and
 * signal bars, with the embed colour following it (green / yellow / orange / red).
 * live = the 30-minute post (shows when the next one comes); otherwise a one-off ?ping reply.
 */
export async function buildStatusMessage(client, { live = false } = {}) {
  const ping = await measurePing(client);
  const users = client.guilds.cache.reduce((sum, g) => sum + g.memberCount, 0);
  const [, label, emoji, color, bars] = ping >= 0 ? level(ping) : [0, 'Checking…', '⚪', 0x99aab5, 0];

  const pingLines = [
    '📶 **Ping (Xawaaraha)**',
    ping >= 0 ? `## ${emoji} ${ping} ms` : '## ⚪ Checking…',
    ping >= 0 ? `\`${signal(bars)}\` **${label}**` : 'Measuring the connection, try again in a few seconds.',
  ];
  if (pings.length >= MIN_SAMPLES) {
    const avg = Math.round(pings.reduce((sum, ms) => sum + ms, 0) / pings.length);
    pingLines.push(`-# Last hour: avg ${avg} ms · low ${Math.min(...pings)} ms · high ${Math.max(...pings)} ms`);
  }

  const nextAt = Math.floor(Date.now() / 1000) + UPDATE_MINUTES * 60;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${client.user.username} Bot Status`)
    .setDescription(
      [
        '**Bot-ku waa mid firfircoon oo shaqeynaya.**',
        pingLines.join('\n'),
        [
          `⏱️ **Uptime (Tan iyo markii uu shaqo bilaabay):** ${formatUptime(process.uptime())}`,
          `🌐 **Servers (Server-rada):** ${client.guilds.cache.size}`,
          `👥 **Users (Isticmaalayaasha):** ${users.toLocaleString('en-US')}`,
          live
            ? `🔄 **Next Update (Cusboonaysiinta Xigta):** <t:${nextAt}:R>`
            : `💾 **Memory (Xusuusta):** ${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB`,
        ].join('\n'),
      ].join('\n\n'),
    )
    .setFooter({ text: `${client.user.username} status monitor` })
    .setTimestamp();

  return { embeds: [embed] };
}

/** Posts a fresh status message in one server and deletes the previous one, so only the latest stays. */
export async function updateStatusMessage(client, guildId) {
  const settings = getStatusSettings(guildId);
  if (!settings.channelId) return;
  const channel = await client.channels.fetch(settings.channelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const sent = await channel
    .send(await buildStatusMessage(client, { live: true }))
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
  // First post once the gateway has measured a ping (up to ~1 minute after start), then every UPDATE_MINUTES.
  setTimeout(async () => {
    for (let i = 0; i < 60 && client.ws.ping < 0; i++) await wait(1000);
    sample();
    await tick();
    setInterval(tick, UPDATE_MINUTES * 60_000);
  }, 5_000);
}
