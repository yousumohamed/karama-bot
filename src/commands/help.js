import { EmbedBuilder } from 'discord.js';
import { BRAND_COLOR, PREFIX } from '../config.js';

// Short "how to use" guide shown at the top of ?help.
const QUICK_GUIDE = [
  `**🔢 Guess The Number** — guess the secret number in the game channel! \`${PREFIX}gtn lb\` leaderboard • \`${PREFIX}gtn stats\` your stats • \`${PREFIX}gtn info\` current round`,
  `**🎲 Taraq Shuffle** — \`${PREFIX}taraq\` shuffles the lobby order only`,
  `**🎲 Taraq Ludo** — \`${PREFIX}trq\` shuffles, then starts Ludo (\`${PREFIX}trq 8\` = max 8 players)`,
  `**🔊 Voice** — \`${PREFIX}join\` makes the bot join your voice channel 24/7 • \`${PREFIX}leave\` makes it leave *(admins)*`,
  `**📶 Status** — \`${PREFIX}ping\` shows the bot status • \`${PREFIX}help\` lists every command`,
].join('\n');

export default {
  name: 'help',
  aliases: ['commands', 'h'],
  title: '📖 Help',
  usage: [['help [command]', 'Show all commands, or details for one']],

  run(message, args) {
    const { client } = message;
    const wanted = args[0]?.toLowerCase().replace(PREFIX, '');
    const list = wanted ? [client.commands.get(wanted)].filter(Boolean) : client.commandList.filter((c) => !c.hidden);
    if (!list.length) return message.reply(`❓ No command called \`${wanted}\`. Type \`${PREFIX}help\` to see them all.`);

    const embed = new EmbedBuilder()
      .setColor(BRAND_COLOR)
      .setTitle(`📖 ${client.user.username} — Commands`)
      .setThumbnail(client.user.displayAvatarURL())
      .setDescription(
        `Prefix: \`${PREFIX}\`\n` +
          (wanted ? '' : `Type \`${PREFIX}help <command>\` to see one command, e.g. \`${PREFIX}help ticket\`.`),
      )
      .setFooter({ text: 'Setup commands need the Manage Server permission' });

    if (!wanted) embed.addFields({ name: '⚡ Quick guide', value: QUICK_GUIDE });

    for (const command of list) {
      const aliases = command.aliases?.length ? ` *(also ${command.aliases.map((a) => `\`${PREFIX}${a}\``).join(', ')})*` : '';
      embed.addFields({
        name: command.title ?? `${PREFIX}${command.name}`,
        value: command.usage.map(([usage, info]) => `\`${PREFIX}${usage}\` — ${info}`).join('\n') + (wanted ? aliases : ''),
      });
    }
    return message.reply({ embeds: [embed] });
  },
};
