const crypto = require("crypto");

// Verify Stripe webhook signature using built-in crypto (no npm needed)
function verifyStripeSignature(payload, header, secret) {
  const parts = {};
  header.split(",").forEach(p => {
    const [k, v] = p.split("=");
    parts[k] = v;
  });
  const timestamp = parts["t"];
  const sig = parts["v1"];
  if (!timestamp || !sig) return false;

  const signed = `${timestamp}.${payload}`;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(signed, "utf8")
    .digest("hex");

  // Constant-time comparison to prevent timing attacks
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected, "hex"),
      Buffer.from(sig, "hex")
    );
  } catch {
    return false;
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  const sig = event.headers["stripe-signature"];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  // Netlify may base64-encode the raw body — decode it first so the
  // HMAC is computed on the exact bytes Stripe signed.
  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;

  if (!verifyStripeSignature(rawBody, sig, secret)) {
    console.error("Invalid Stripe signature");
    return { statusCode: 400, body: "Invalid signature" };
  }

  let stripeEvent;
  try {
    stripeEvent = JSON.parse(rawBody);
  } catch (err) {
    return { statusCode: 400, body: "Invalid JSON" };
  }

  if (stripeEvent.type === "checkout.session.completed") {
    const session = stripeEvent.data.object;
    const email = session.customer_details?.email || session.customer_email;

    if (!email) {
      console.error("No email in Stripe session");
      return { statusCode: 200, body: "No email — skipped" };
    }

    console.log(`Unlocking PRO for: ${email}`);

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      "Content-Type": "application/json",
      "apikey": supabaseKey,
      "Authorization": `Bearer ${supabaseKey}`,
      "Prefer": "return=representation"
    };

    // Update existing profile
    const updateRes = await fetch(
      `${supabaseUrl}/rest/v1/profiles?email=eq.${encodeURIComponent(email)}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          pro_unlocked: true,
          pro_conjugations: true,
          pro_english: true
        })
      }
    );

    const updated = await updateRes.json();

    // If no rows updated, insert a placeholder profile
    if (!Array.isArray(updated) || updated.length === 0) {
      const insertRes = await fetch(`${supabaseUrl}/rest/v1/profiles`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          email,
          pro_unlocked: true,
          pro_conjugations: true,
          pro_english: true
        })
      });

      if (!insertRes.ok) {
        const err = await insertRes.text();
        console.error("Supabase insert error:", err);
        return { statusCode: 500, body: "DB insert error" };
      }
    }

    console.log(`PRO activated for ${email}`);
  }

  return { statusCode: 200, body: "OK" };
};
