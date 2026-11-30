import express from "express";
import { triggerWebhookRenewalCron } from "../controllers/calendar.controller.js";

const router = express.Router();

router.post("/webhooks/renew", triggerWebhookRenewalCron);

export default router;
