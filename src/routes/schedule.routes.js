import express from "express";

import { protect } from "../middleware/authMiddleware.js";
import { addBookingUrlToSchedule } from "../controllers/schedule.controller.js";

const router = express.Router();

router.patch("/:scheduleId", protect, addBookingUrlToSchedule);

export default router;
