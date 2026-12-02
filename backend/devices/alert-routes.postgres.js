const express = require('express');

const {
    ingestAlert
} = require('../alerts/ingest.postgres');

function createAlertRouter(pool) {

    const router = express.Router();

    router.post('/ingest', async (req, res) => {

        try {

            const result = await ingestAlert(
                pool,
                req.body,
                req.collector
            );

            res.status(
                result.duplicate ? 200 : 201
            ).json(result);

        } catch (error) {

            if (!error.status) {
                console.error(error.message);
            }

            res.status(error.status || 500).json({
                error: error.status
                    ? error.message
                    : 'Alert ingestion failed'
            });
        }
    });

    return router;
}

module.exports = { createAlertRouter };