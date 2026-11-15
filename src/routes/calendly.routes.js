import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  redirectToCalendly,
  handleCalendlyCallback,
  handleCalendlyWebhook,
  getBusinessAppointments,
  getCalendlyCalendarEvents,
} from "../controllers/calendyIntegration.controller.js";

const router = express.Router();

router.get("/appointments", protect, getBusinessAppointments);
router.get("/events", protect, getCalendlyCalendarEvents);

router.post("/webhook", handleCalendlyWebhook);
router.get("/callback", handleCalendlyCallback);

router.get("/auth", protect, redirectToCalendly);

export default router;
