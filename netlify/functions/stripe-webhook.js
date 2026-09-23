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

// Set the PRO bundle flags for an email in Supabase.
// When unlocking and no profile exists yet, a placeholder profile is created
// (it gets linked to the account when the person signs in with that email).
async function setPro(email, value) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = {
    "Content-Type": "application/json",
    "apikey": supabaseKey,
    "Authorization": `Bearer ${supabaseKey}`,
    "Prefer": "return=representation"
  };
  const flags = {
    pro_unlocked: value,
    pro_conjugations: value,
    pro_english: value
  };

  // Update existing profile
  const updateRes = await fetch(
    `${supabaseUrl}/rest/v1/profiles?email=eq.${encodeURIComponent(email)}`,
    { method: "PATCH", headers, body: JSON.stringify(flags) }
  );
  const updated = await updateRes.json();

  // If no rows updated, insert a placeholder profile (unlock only)
  if (value && (!Array.isArray(updated) || updated.length === 0)) {
    const insertRes = await fetch(`${supabaseUrl}/rest/v1/profiles`, {
      method: "POST",
      headers,
      body: JSON.stringify({ email, ...flags })
    });
    if (!insertRes.ok) {
      throw new Error("Supabase insert error: " + (await insertRes.text()));
    }
  }
}

// Minimal Stripe API GET using the secret key (no npm needed)
async function stripeGet(path) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    headers: { "Authorization": `Bearer ${process.env.STRIPE_SECRET_KEY}` }
  });
  if (!res.ok) throw new Error(`Stripe API ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

// Only the quarterly plan (every 3 months) is locked on cancellation.
// Existing annual subscribers are never touched.
function isQuarterly(subscription) {
  return (subscription.items?.data || []).some(item => {
    const r = item.price?.recurring;
    return r && r.interval === "month" && r.interval_count === 3;
  });
}

const LOCKING_STATUSES = ["canceled", "unpaid", "incomplete_expired"];

async function handleSubscriptionChange(subscription) {
  if (!isQuarterly(subscription)) return "Not quarterly — skipped";

  if (!process.env.STRIPE_SECRET_KEY) {
    console.error("STRIPE_SECRET_KEY missing — cannot look up the customer email");
    return "No Stripe key — skipped";
  }

  const customer = await stripeGet(`customers/${subscription.customer}`);
  const email = customer.email;
  if (!email) {
    console.error(`No email for customer ${subscription.customer}`);
    return "No email — skipped";
  }

  if (subscription.status === "active") {
    await setPro(email, true);
    console.log(`PRO active (quarterly) for ${email}`);
    return "Unlocked";
  }

  if (LOCKING_STATUSES.includes(subscription.status)) {
    // Don't lock someone who still has another active subscription
    const active = await stripeGet(`subscriptions?customer=${subscription.customer}&status=active&limit=10`);
    if (active.data.some(s => s.id !== subscription.id)) {
      console.log(`${email} still has another active subscription — kept PRO`);
      return "Other active subscription — kept";
    }
    await setPro(email, false);
    console.log(`PRO locked (quarterly ${subscription.status}) for ${email}`);
    return "Locked";
  }

  // past_due etc.: keep access while Stripe retries the payment
  return `Status ${subscription.status} — no change`;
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

  if (!sig || !verifyStripeSignature(rawBody, sig, secret)) {
    console.error("Invalid Stripe signature");
    return { statusCode: 400, body: "Invalid signature" };
  }

  let stripeEvent;
  try {
    stripeEvent = JSON.parse(rawBody);
  } catch (err) {
    return { statusCode: 400, body: "Invalid JSON" };
  }

  try {
    if (stripeEvent.type === "checkout.session.completed") {
      const session = stripeEvent.data.object;
      const email = session.customer_details?.email || session.customer_email;

      if (!email) {
        console.error("No email in Stripe session");
        return { statusCode: 200, body: "No email — skipped" };
      }

      console.log(`Unlocking PRO for: ${email}`);
      await setPro(email, true);
      console.log(`PRO activated for ${email}`);
    }

    if (stripeEvent.type === "customer.subscription.deleted" ||
        stripeEvent.type === "customer.subscription.updated") {
      const result = await handleSubscriptionChange(stripeEvent.data.object);
      return { statusCode: 200, body: result };
    }
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: "Webhook handler error" };
  }

  return { statusCode: 200, body: "OK" };
};
