import express from "express";
import {
  addToWaitlist,
  getWaitlistEntries,
  updateWaitlistEntry,
  deleteWaitlistEntry,
} from "../controllers/waitlist.controller.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect);

router.route("/").post(addToWaitlist).get(getWaitlistEntries);

router.route("/:id").patch(updateWaitlistEntry).delete(deleteWaitlistEntry);

export default router;
