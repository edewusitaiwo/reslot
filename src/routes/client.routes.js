import express from "express";
import {
  createClient,
  getClients,
  getClientById,
  updateClient,
  deleteClient,
} from "../controllers/client.controller.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect);

router.route("/").post(createClient).get(getClients);

router
  .route("/:id")
  .get(getClientById)
  .patch(updateClient)
  .delete(deleteClient);

export default router;
