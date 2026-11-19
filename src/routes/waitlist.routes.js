import express from "express";
import {
  joinWaitlist,
  getWaitlistEntries,
  updateWaitlistEntry,
  deleteWaitlistEntry,
} from "../controllers/waitlist.controller.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.route("/").post(joinWaitlist).get(getWaitlistEntries);

router.use(protect);

router.route("/:id").patch(updateWaitlistEntry).delete(deleteWaitlistEntry);

export default router;
