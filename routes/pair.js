const express = require('express');
const router = express.Router();

const { startSession } = require('../bot/whatsapp');

router.post('/pair', async (req, res) => {
    try {
        const { userId, phoneNumber } = req.body;

        if (!userId || !phoneNumber) {
            return res.status(400).json({ error: 'Missing data' });
        }

        const code = await startSession(userId, phoneNumber);

        if (code === "ALREADY_RUNNING") {
            return res.json({ code: "Session already running" });
        }

        return res.json({ code });

    } catch (err) {
        console.error("Pair route error:", err);
        return res.json({ code: "Retrying... click again" });
    }
});

module.exports = router;
