import axios from "axios";

const CALENDLY_API_BASE = "https://api.calendly.com";
const CALENDLY_AUTH_BASE = "https://auth.calendly.com";

export const exchangeCalendlyCodeForToken = async (code, codeVerifier) => {
  if (!codeVerifier) {
    throw new Error("Missing PKCE code_verifier for Calendly token exchange");
  }

  try {
    const response = await axios.post(
      `${CALENDLY_AUTH_BASE}/oauth/token`,
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: process.env.CALENDLY_CLIENT_ID,
        client_secret: process.env.CALENDLY_CLIENT_SECRET,
        redirect_uri: process.env.CALENDLY_REDIRECT_URI,
        code,
        code_verifier: codeVerifier,
      }),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      },
    );
    return response.data;
  } catch (error) {
    console.error(
      "[Calendly] Token exchange failed:",
      error.response?.data || error.message,
    );
    throw new Error("Failed to exchange Calendly authorization code");
  }
};

export const getCalendlyUser = async (accessToken) => {
  try {
    const response = await axios.get(`${CALENDLY_API_BASE}/users/me`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
    });

    return response.data.resource;
  } catch (error) {
    console.error(
      "[Calendly] User fetch failed:",
      error.response?.data || error.message,
    );
    throw new Error("Failed to fetch Calendly user profile");
  }
};

export const registerCalendlyWebhook = async (
  accessToken,
  organizationUri,
  webhookCallbackUrl,
) => {
  try {
    // 1. Fetch existing webhooks for this organization
    const listResponse = await axios.get(
      `${CALENDLY_API_BASE}/webhook_subscriptions`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        params: { organization: organizationUri, scope: "organization" },
      },
    );

    const existingHooks = listResponse.data.collection || [];

    // 2. Delete ANY previous ReSlot webhook regardless of old tunnel subdomain
    for (const hook of existingHooks) {
      if (hook.callback_url?.includes("/calendlys/webhook")) {
        const hookUuid = hook.uri.split("/").pop();
        await axios.delete(
          `${CALENDLY_API_BASE}/webhook_subscriptions/${hookUuid}`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        console.log(`[Calendly] Deleted stale webhook: ${hook.callback_url}`);
      }
    }

    // 3. Register the fresh webhook subscription
    const response = await axios.post(
      `${CALENDLY_API_BASE}/webhook_subscriptions`,
      {
        url: webhookCallbackUrl,
        events: ["invitee.created", "invitee.canceled"],
        organization: organizationUri,
        scope: "organization",
        ...(process.env.CALENDLY_WEBHOOK_SIGNING_KEY && {
          signing_key: process.env.CALENDLY_WEBHOOK_SIGNING_KEY,
        }),
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    console.log(`[Calendly] Registered live webhook: ${webhookCallbackUrl}`);
    return response.data.resource;
  } catch (error) {
    const apiError = error.response?.data || error.message;
    console.error("[Calendly] Webhook registration failed:", apiError);
    throw new Error(
      typeof apiError === "object" ? JSON.stringify(apiError) : apiError,
    );
  }
};
