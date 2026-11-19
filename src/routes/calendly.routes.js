import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  redirectToCalendly,
  handleCalendlyCallback,
  getBusinessAppointments,
  getCalendlyCalendarEvents,
} from "../controllers/calendyIntegration.controller.js";
import {
  handleCalendlyWebhook,
  setupCalendlyWebhookWatch,
} from "../webhook/calendly.webhook.js";

const router = express.Router();

router.get("/appointments", protect, getBusinessAppointments);
router.get("/events", protect, getCalendlyCalendarEvents);

router.get("/callback", handleCalendlyCallback);

router.get("/auth", protect, redirectToCalendly);

router.post("/watch", protect, setupCalendlyWebhookWatch);
router.post("/webhook", handleCalendlyWebhook);

export default router;
