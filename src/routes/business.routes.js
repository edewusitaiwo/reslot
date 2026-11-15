import express from "express";
import { registerBusiness } from "../controllers/business.controller.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect);

router.post("/", registerBusiness);

export default router;
