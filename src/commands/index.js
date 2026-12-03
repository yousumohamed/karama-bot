import gtn from './gtn.js';
import help from './help.js';
import invite from './invite.js';
import ping from './ping.js';
import taraq from './taraq.js';
import ticket from './ticket.js';
import trq from './trq.js';
import { join, leaveCommand } from './voice.js';
import welcome from './welcome.js';

// Add new commands here — this is also the order ?help lists them in (hidden ones are left out).
export const commandList = [welcome, ticket, invite, taraq, trq, gtn, join, leaveCommand, ping, help];

// Looked up by name and by alias.
export const commands = new Map(
  commandList.flatMap((command) => [command.name, ...(command.aliases ?? [])].map((name) => [name, command])),
);
