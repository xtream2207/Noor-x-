const makeWASocket = require('@whiskeysockets/baileys').default;
const { useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const logger = require('../utils/logger');

const fs = require('fs');
const path = require('path');

const sessions = {};
const PREFIX = "!";

// 📦 LOAD COMMANDS
const commands = new Map();

const commandFiles = fs.readdirSync(path.join(__dirname, '../commands'));

for (const file of commandFiles) {
    try {
        const cmd = require(`../commands/${file}`);
        if (cmd.name) {
            commands.set(cmd.name, cmd);
        }
    } catch (err) {
        console.error("Command load error:", file, err);
    }
}

async function startSession(userId, phoneNumber) {
    if (sessions[userId]) {
        return "ALREADY_RUNNING";
    }

    const { state, saveCreds } = await useMultiFileAuthState(`./src/sessions/${userId}`);

   const sock = makeWASocket({
    auth: state,
    logger,
    browser: ['NOOR-X', 'Chrome', '1.0.0'],
    keepAliveIntervalMs: 30000
});

    sessions[userId] = sock;

    sock.ev.on('creds.update', saveCreds);

    return new Promise((resolve, reject) => {

        let paired = false;

        // 🔌 CONNECTION HANDLER
        sock.ev.on('connection.update', async (update) => {
            try {
                const { connection, lastDisconnect } = update;

                if (connection === 'open') {
                    logger.info(`✅ ${userId} connected`);
                    return;
                }

                if (connection === 'close') {
                    const reason = lastDisconnect?.error?.output?.statusCode;

                    logger.error(`❌ ${userId} disconnected: ${reason}`);

                    delete sessions[userId];

                    if (reason !== DisconnectReason.loggedOut) {
                        setTimeout(() => {
                            startSession(userId, phoneNumber);
                        }, 3000);
                    }
                }

                // 🔑 SAFE PAIRING
                if (!paired && connection === 'connecting') {
    paired = true;

    let attempts = 0;

    const tryPair = async () => {
        try {
            const code = await sock.requestPairingCode(phoneNumber);
            resolve(code);
        } catch (err) {
            attempts++;

            logger.error(`Pairing attempt ${attempts} failed`);

            if (attempts < 3) {
                setTimeout(tryPair, 4000); // retry
            } else {
                reject("PAIR_FAILED");
            }
        }
    };

    setTimeout(tryPair, 5000); // longer delay
}
            } catch (err) {
                logger.error("Connection handler crash:", err);
            }
        });

        // 💬 MESSAGE + COMMAND HANDLER
        sock.ev.on('messages.upsert', async ({ messages }) => {
            try {
                const msg = messages[0];
                if (!msg.message) return;

                const text =
                    msg.message.conversation ||
                    msg.message.extendedTextMessage?.text;

                if (!text) return;

                const jid = msg.key.remoteJid;

                logger.info(`📩 ${userId}: ${text}`);

                // ❌ Ignore non-commands
                if (!text.startsWith(PREFIX)) return;

                const args = text.slice(PREFIX.length).trim().split(/ +/);
                const cmdName = args.shift().toLowerCase();

                const command = commands.get(cmdName);

                if (!command) {
                    return await sock.sendMessage(jid, {
                        text: `❌ Unknown command: ${cmdName}`
                    });
                }

                // ⚙️ EXECUTE COMMAND SAFELY
                try {
                    await command.execute(sock, msg, args);
                } catch (cmdErr) {
                    logger.error("Command crash:", cmdErr);

                    await sock.sendMessage(jid, {
                        text: "⚠️ Command error occurred"
                    });
                }

            } catch (err) {
                logger.error("Message handler crash:", err);
            }
        });

    });
}

module.exports = { startSession, sessions };
