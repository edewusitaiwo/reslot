import express from "express";
import {
  createAppointment,
  getAppointments,
  getAppointmentById,
  updateAppointment,
  cancelAppointment,
} from "../controllers/appointment.controller.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect);

router.route("/").post(createAppointment).get(getAppointments);

router.route("/:id").get(getAppointmentById).patch(updateAppointment);

router.patch("/:id/cancel", cancelAppointment);

export default router;
