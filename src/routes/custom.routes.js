import express from "express";

import { protect } from "../middleware/authMiddleware.js";
import { connectCustomCalendar } from "../controllers/customCalendar.controller.js";
import { receiveCustomBookingWebhook } from "../controllers/webhookReceiver.controller.js";

const router = express.Router();

router.post("/connect", protect, connectCustomCalendar);
router.post("/webhooks/incoming/:businessId", receiveCustomBookingWebhook);

export default router;
