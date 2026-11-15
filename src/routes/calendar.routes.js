import express from "express";
import {
  initiateGoogleAuth,
  googleAuthCallback,
  getCalendarStatus,
  listGoogleCalendars,
  selectGoogleCalendar,
  getGoogleCalendarEvents,
} from "../controllers/calendar.controller.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/callback", googleAuthCallback);

router.use(protect);

router.get("/google/connect", initiateGoogleAuth);
router.get("/status", getCalendarStatus);
router.get("/google/list", listGoogleCalendars);
router.patch("/google/select", selectGoogleCalendar);
router.get("/google/events", getGoogleCalendarEvents);

export default router;
