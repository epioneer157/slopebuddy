import { Buffer } from "node:buffer";

const productID = "com.epioneer.slopebuddy.headshots4";
const bundleID = "com.epioneer.slopebuddy";
// Apple Root CA - G3 from https://www.apple.com/certificateauthority/AppleRootCA-G3.cer
const appleRootG3 = "MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==";
let sandboxVerifier;
const jpeg = /^\/9j\/[A-Za-z0-9+/]+={0,2}$/;
const transactionID = /^[0-9]{1,32}$/;
const imageID = /^[a-f0-9-]{36}$/;
const packSize = 4;
const leaseDuration = 180_000;
const encode = value => btoa(value).replace(/=+$/, "").replaceAll("+", "-").replaceAll("/", "_");
const decode = value => atob(value.replaceAll("-", "+").replaceAll("_", "/"));
const json = (body, status = 200) => Response.json(body, {status, headers: {"Cache-Control": "no-store"}});
const fail = status => json({error: status}, status);

function enabled(env) {
  return Boolean(env.OPENAI_API_KEY && env.HEADSHOT_APPLE_KEY_ID &&
    env.HEADSHOT_APPLE_ISSUER_ID && env.HEADSHOT_APPLE_PRIVATE_KEY);
}

async function appleToken(env) {
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(
    env.HEADSHOT_APPLE_PRIVATE_KEY.replace(/-----[^-]+-----|\s/g, "")
  ), char => char.charCodeAt(0)), {name: "ECDSA", namedCurve: "P-256"}, false, ["sign"]);
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    iss: env.HEADSHOT_APPLE_ISSUER_ID, iat, exp: iat + 300,
    aud: "appstoreconnect-v1", bid: bundleID,
  };
  const header = {alg: "ES256", kid: env.HEADSHOT_APPLE_KEY_ID, typ: "JWT"};
  const input = [header, claims].map(value => encode(JSON.stringify(value))).join(".");
  const signature = await crypto.subtle.sign({name: "ECDSA", hash: "SHA-256"}, key, new TextEncoder().encode(input));
  return input + "." + encode(String.fromCharCode(...new Uint8Array(signature)));
}

class HeadshotError extends Error {}

function matchesPurchase(transaction, id, account, sandbox) {
  return transaction.transactionId === id && transaction.appAccountToken?.toLowerCase() === account &&
    transaction.bundleId === bundleID && transaction.productId === productID &&
    transaction.type === "Consumable" && transaction.quantity === 1 && !transaction.revocationDate &&
    transaction.environment === (sandbox ? "Sandbox" : "Production");
}

async function verifyPurchase(env, id, account, sandbox, proof) {
  // TestFlight sends Apple's signed transaction. Keep this path scoped to sandbox purchases.
  if (sandbox && proof !== undefined) {
    if (typeof proof !== "string" || proof.length > 16_000) return false;
    // Apple’s library initializes its crypto dependency on import. Load it inside a request.
    const { Environment, SignedDataVerifier, VerificationException } = await import("@apple/app-store-server-library");
    sandboxVerifier ??= new SignedDataVerifier([Buffer.from(appleRootG3, "base64")], false,
      Environment.SANDBOX, bundleID);
    try {
      const transaction = await sandboxVerifier.verifyAndDecodeTransaction(proof);
      return matchesPurchase(transaction, id, account, true);
    } catch (error) {
      if (error instanceof VerificationException) return false;
      throw error;
    }
  }

  const subdomain = sandbox ? "api.storekit-sandbox" : "api.storekit";
  const token = await appleToken(env).catch(() => {
    throw new HeadshotError("apple_signing_key");
  });
  const lookup = async domain => {
    const response = await fetch("https://" + subdomain + "." + domain + "/inApps/v1/transactions/" + id, {
      headers: {Authorization: "Bearer " + token},
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status >= 300 && response.status < 400) throw new HeadshotError("apple_redirect");
    return response;
  };
  // Apple continues to support the original StoreKit domains.
  const response = await lookup("apple.com").catch(() => lookup("itunes.apple.com")).catch(() => {
    throw new HeadshotError("apple_connection");
  });
  if (response.status === 400 || response.status === 404) return false;
  if (!response.ok) throw new HeadshotError("apple_http_" + response.status);
  // Read only the signed transaction returned by Apple's authenticated HTTPS endpoint.
  const {signedTransactionInfo} = await response.json();
  const transaction = JSON.parse(decode(signedTransactionInfo.split(".")[1]));
  return matchesPurchase(transaction, id, account, sandbox);
}

const portraitPrompt = "Make one original Disney-inspired 3D animated feature-film ski avatar from the uploaded photo. This is an exaggerated cartoon caricature, not a photo filter. Make the face the focal point: a head almost twice its usual relative size, outsized sparkling almond-shaped eyes with strong curved brows, prominently lifted cheekbones, a short rounded chin, and an expressive, slightly asymmetrical grin or smirk. Punch up the subject's most recognizable features and retain their likeness, age, skin tone, hair and identifying accessories. Render sculpted locks of hair, broad soft shapes, handcrafted matte materials and warm light across the face against a simplified, snowy alpine backdrop. Use a vibrant winter palette and a crisp silhouette. Frame a head-and-upper-shoulders portrait with the face, hat and goggles inside a circular crop, leaving room at the top. Keep ski goggles above the eyes. One original animated character, no text, logos, frames, grids, or other people.";
const portraitStyles = [
  "Orange ski jacket with a navy collar, a cheerful grin, and snowy pine trees behind them.",
  "Navy ski jacket, a playful raised eyebrow, and a softly lit blue alpine ridge.",
  "Forest green ski jacket, a bright open smile, and a warm peach-sky mountain backdrop.",
  "Burgundy ski jacket, a relaxed closed-mouth smile, and a pale winter landscape.",
];

async function generateHeadshots(env, source) {
  const signal = AbortSignal.timeout(120_000);
  // JSON data URLs keep transport compatible with the Image Edits API without
  // relying on the Worker's multipart serialization for the buffered selfie.
  const images = [{image_url: "data:image/jpeg;base64," + source}];
  const authorization = "Bearer " + env.OPENAI_API_KEY.trim();
  const results = await Promise.allSettled(portraitStyles.map(async style => {
    const body = JSON.stringify({
      images,
      model: "gpt-image-2.6-flare",
      prompt: portraitPrompt + " " + style,
      size: "1024x1024",
      quality: "low",
      output_format: "jpeg",
      output_compression: 75,
    });
    const request = () => fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: {Authorization: authorization, "Content-Type": "application/json"},
      // Keep authorization on the configured host. The Worker does not follow redirects.
      body, signal, redirect: "manual",
    });
    let response;
    try {
      response = await request();
    } catch (error) {
      if (signal.aborted) throw new HeadshotError("image_timeout");
      console.warn("Headshot transport retry", error?.name);
      try { response = await request(); }
      catch (retryError) {
        console.warn("Headshot transport failed", retryError?.name);
        throw new HeadshotError(signal.aborted ? "image_timeout" : "image_connection");
      }
    }
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      if (["credit_balance_exhausted", "billing_hard_limit_reached", "insufficient_quota"].includes(problem?.error?.code)) {
        throw new HeadshotError("image_billing");
      }
      throw new HeadshotError("image_http_" + response.status);
    }
    const {data} = await response.json();
    const image = data?.[0]?.b64_json;
    if (typeof image !== "string" || image.length > 1_500_000 || !jpeg.test(image)) {
      throw new HeadshotError("image_response");
    }
    return image;
  }));
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

export class Headshots {
  constructor(storage, env) {
    this.storage = storage;
    this.sql = storage.sql;
    this.env = env;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS headshot_packs (
      purchase TEXT PRIMARY KEY, owner TEXT NOT NULL, created INTEGER NOT NULL,
      lease TEXT, expires INTEGER NOT NULL, completed INTEGER NOT NULL DEFAULT 0
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS headshot_images (
      id TEXT PRIMARY KEY, purchase TEXT NOT NULL, position INTEGER NOT NULL, image TEXT NOT NULL
    )`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS headshot_packs_owner ON headshot_packs(owner, completed, created)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS headshot_images_pack ON headshot_images(purchase, position)");
  }

  async handle(action, owner, body) {
    switch (action) {
      case "headshots":
        return json({
          account: owner,
          purchaseAvailable: enabled(this.env),
          sandboxAvailable: this.env.HEADSHOT_ALLOW_SANDBOX === "true",
          images: this.sql.exec(`SELECT images.id FROM headshot_packs AS packs
            JOIN headshot_images AS images ON images.purchase = packs.purchase
            WHERE packs.owner = ? AND packs.completed = 1
            ORDER BY packs.created DESC, packs.purchase DESC, images.position`, owner).toArray().map(row => row.id),
        });
      case "headshot-image": {
        if (typeof body.id !== "string" || !imageID.test(body.id)) return fail(400);
        const row = this.sql.exec(`SELECT image FROM headshot_images AS images
          JOIN headshot_packs AS packs ON packs.purchase = images.purchase
          WHERE images.id = ? AND packs.owner = ? AND packs.completed = 1`, body.id, owner).toArray()[0];
        return row ? json({image: row.image}) : fail(404);
      }
      case "headshot-delete":
        if (typeof body.id !== "string" || !imageID.test(body.id)) return fail(400);
        this.sql.exec(`DELETE FROM headshot_images WHERE id = ? AND purchase IN (
          SELECT purchase FROM headshot_packs WHERE owner = ? AND completed = 1
        )`, body.id, owner);
        return json({deleted:true});
      case "headshot-redeem":
        return this.redeem(owner, body);
      default:
        return fail(404);
    }
  }

  delivered(purchase) {
    const images = this.sql.exec("SELECT id FROM headshot_images WHERE purchase=? ORDER BY position", purchase)
      .toArray().map(row => row.id);
    return json({delivered: true, images});
  }

  async redeem(owner, {id, sandbox, photo, proof}) {
    if (typeof id !== "string" || !transactionID.test(id) || typeof sandbox !== "boolean") return fail(400);
    const purchase = (sandbox ? "sandbox:" : "production:") + id;
    const lookup = () => this.sql.exec("SELECT * FROM headshot_packs WHERE purchase = ?", purchase).toArray()[0];
    const current = lookup();
    if (current?.owner === owner && current.completed) return this.delivered(purchase);
    if (current && current.owner !== owner) return fail(403);
    if (!enabled(this.env) || (sandbox && this.env.HEADSHOT_ALLOW_SANDBOX !== "true")) return fail(503);
    if (typeof photo !== "string" || photo.length > 650_000 || !jpeg.test(photo)) return fail(422);

    const lease = crypto.randomUUID();
    const now = Date.now();
    try {
      if (!await verifyPurchase(this.env, id, owner, sandbox, proof)) {
        return json({error: 403, reason: "apple_transaction"}, 403);
      }
      const acquired = this.storage.transactionSync(() => {
        const row = lookup();
        if (row && (row.owner !== owner || row.completed)) return false;
        if (row && row.expires > Date.now()) return false;
        this.sql.exec(`INSERT INTO headshot_packs (purchase, owner, created, lease, expires)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT(purchase) DO UPDATE SET lease = excluded.lease, expires = excluded.expires`,
          purchase, owner, now, lease, Date.now() + leaseDuration);
        return true;
      });
      if (!acquired) {
        const existing = lookup();
        if (existing?.owner !== owner) return fail(403);
        return existing.completed ? this.delivered(purchase) : fail(409);
      }

      const images = await generateHeadshots(this.env, photo);
      const delivered = this.storage.transactionSync(() => {
        if (lookup()?.lease !== lease) return false;
        images.forEach((image, position) => this.sql.exec(
          "INSERT INTO headshot_images VALUES (?, ?, ?, ?)", crypto.randomUUID(), purchase, position, image
        ));
        this.sql.exec("UPDATE headshot_packs SET completed = 1, lease = NULL, expires = 0 WHERE purchase = ?", purchase);
        return true;
      });
      return delivered ? this.delivered(purchase) : fail(409);
    } catch (error) {
      if (error instanceof HeadshotError) return json({error: 502, reason: error.message}, 502);
      return fail(502);
    } finally {
      this.sql.exec("UPDATE headshot_packs SET lease = NULL, expires = 0 WHERE purchase = ? AND lease = ?", purchase, lease);
    }
  }
}
