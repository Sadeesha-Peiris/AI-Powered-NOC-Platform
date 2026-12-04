const express = require('express');
const { ingestAlert } = require('../alerts/ingest');

function createAlertRouter(db) {

    const router = express.Router();

    router.post('/ingest', (req, res) => {

        try {

            const result = ingestAlert(
                db,
                req.body,
                req.collector
            );

            res.status(
                result.duplicate ? 200 : 201
            ).json(result);

        } catch (error) {

            if (error.status) {
                return res.status(error.status).json({
                    error: error.message
                });
            }

            console.error(error.message);

            res.status(500).json({
                error: 'Alert ingestion failed'
            });
        }
    });

    return router;
}

module.exports = { createAlertRouter };