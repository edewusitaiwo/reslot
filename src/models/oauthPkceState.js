// models/oauthPkceState.model.js
import mongoose from "mongoose";

const oauthPkceStateSchema = new mongoose.Schema({
  state: { type: String, required: true, unique: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  codeVerifier: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, expires: 600 }, // 10 min TTL
});

export default mongoose.model("OAuthPkceState", oauthPkceStateSchema);
