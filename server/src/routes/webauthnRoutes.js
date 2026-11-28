import { Router } from "express";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse
} from "@simplewebauthn/server";
import { one, query, run } from "../db.js";
import { safeCustomer, getCustomerPreferences } from "../services/CustomerService.js";
import { recordAuditLog } from "../services/AuditService.js";

const router = Router();

const RP_NAME = process.env.RP_NAME || "AccessAble Banking";
const RP_ID = process.env.RP_ID || "localhost";
const ORIGIN = process.env.EXPECTED_ORIGIN || "http://localhost:5174";
const JWT_SECRET = process.env.JWT_SECRET || "accessable-super-secure-jwt-key-2026";

/**
 * Derives RP_ID and ORIGIN dynamically from request headers if running
 * on cloud hosting (e.g. accessable-pwa.onrender.com) without static env override.
 */
function getRpConfig(req) {
  const originHeader = req.headers.origin || req.headers.referer || "";
  let detectedHost = RP_ID;
  let detectedOrigin = ORIGIN;

  if (originHeader) {
    try {
      const u = new URL(originHeader);
      detectedHost = u.hostname;
      detectedOrigin = u.origin;
    } catch {}
  }

  return {
    rpName: RP_NAME,
    rpId: process.env.RP_ID || detectedHost,
    origin: process.env.EXPECTED_ORIGIN || detectedOrigin
  };
}

// Challenge store with 5-minute TTL
const challenges = new Map();
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

function setChallenge(key, challenge) {
  challenges.set(key, { challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS });
}

function getChallenge(key) {
  const item = challenges.get(key);
  if (!item) return null;
  if (Date.now() > item.expiresAt) {
    challenges.delete(key);
    return null;
  }
  return item.challenge;
}

// 1. Passkey registration options
router.post("/webauthn/register/options", async (req, res) => {
  try {
    const cfg = getRpConfig(req);
    const c = one(
      "SELECT * FROM customers WHERE activation_token = ? AND (deleted_at IS NULL)",
      [req.body.token]
    );
    if (!c) return res.status(404).json({ error: "Activation link not found." });
    if (c.status !== "active") return res.status(403).json({ error: "Account is inactive." });

    const existing = query("SELECT credential_id FROM credentials WHERE customer_id = ?", [c.id])
      .map(x => ({ id: x.credential_id, type: "public-key" }));

    const options = await generateRegistrationOptions({
      rpName: cfg.rpName,
      rpID: cfg.rpId,
      userName: c.account_number,
      userDisplayName: c.name,
      userID: new TextEncoder().encode(c.id),
      attestationType: "none",
      excludeCredentials: existing,
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "preferred",
        userVerification: "required"
      }
    });

    setChallenge(`reg:${c.id}`, options.challenge);
    res.json(options);
  } catch (e) {
    console.error("WebAuthn register options error:", e);
    res.status(500).json({ error: "Could not initialize biometric registration." });
  }
});

// 2. Passkey registration verification
router.post("/webauthn/register/verify", async (req, res) => {
  try {
    const cfg = getRpConfig(req);
    const c = one(
      "SELECT * FROM customers WHERE activation_token = ? AND (deleted_at IS NULL)",
      [req.body.token]
    );
    if (!c) return res.status(404).json({ error: "Activation link not found." });
    if (c.status !== "active") return res.status(403).json({ error: "Account is inactive." });

    const expectedChallenge = getChallenge(`reg:${c.id}`);
    if (!expectedChallenge) {
      return res.status(400).json({ error: "Registration session expired. Please tap the button again." });
    }

    const verification = await verifyRegistrationResponse({
      response: req.body.response,
      expectedChallenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpId,
      requireUserVerification: true
    });

    challenges.delete(`reg:${c.id}`);

    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ error: "Biometric registration was not verified." });
    }

    const info = verification.registrationInfo;
    const credential = info.credential || {
      id: info.credentialID ? Buffer.from(info.credentialID).toString("base64url") : req.body.response.id,
      publicKey: info.credentialPublicKey,
      counter: info.counter
    };

    const credentialId = credential.id;
    const publicKey = Buffer.from(credential.publicKey).toString("base64");
    const now = new Date().toISOString();

    run(
      `INSERT OR REPLACE INTO credentials
        (id, customer_id, credential_id, public_key, counter, transports, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        randomUUID(),
        c.id,
        credentialId,
        publicKey,
        credential.counter || 0,
        JSON.stringify(req.body.response.response?.transports || []),
        now
      ]
    );

    recordAuditLog({
      actorType: "customer",
      actorId: c.id,
      action: "PASSKEY_ENROLLED",
      details: { customerId: c.id, credentialId },
      ipAddress: req.ip
    });

    const token = jwt.sign({ sub: c.id }, JWT_SECRET, { expiresIn: "1h" });
    const prefs = getCustomerPreferences(c.id);

    res.json({
      verified: true,
      token,
      customer: safeCustomer(c, prefs),
      accessibilityPreferences: prefs
    });
  } catch (e) {
    console.error("WebAuthn register verify error:", e);
    res.status(400).json({ error: "Biometric registration failed. Please try again on a supported device." });
  }
});

// 3. Passkey auth options
router.post("/webauthn/auth/options", async (req, res) => {
  try {
    const cfg = getRpConfig(req);
    const c = one(
      "SELECT * FROM customers WHERE activation_token = ? AND (deleted_at IS NULL)",
      [req.body.token]
    );
    if (!c) return res.status(404).json({ error: "Activation link not found." });
    if (c.status !== "active") return res.status(403).json({ error: "Account is inactive." });

    const credentials = query("SELECT * FROM credentials WHERE customer_id = ?", [c.id]);
    if (!credentials.length) {
      return res.status(409).json({ error: "No passkey is registered for this customer yet." });
    }

    const options = await generateAuthenticationOptions({
      rpID: cfg.rpId,
      allowCredentials: credentials.map(k => ({
        id: k.credential_id,
        type: "public-key",
        transports: JSON.parse(k.transports || "[]")
      })),
      userVerification: "required"
    });

    setChallenge(`auth:${c.id}`, options.challenge);
    res.json(options);
  } catch (e) {
    console.error("WebAuthn auth options error:", e);
    res.status(500).json({ error: "Could not start biometric authentication." });
  }
});

// 4. Passkey auth verify
router.post("/webauthn/auth/verify", async (req, res) => {
  try {
    const cfg = getRpConfig(req);
    const c = one(
      "SELECT * FROM customers WHERE activation_token = ? AND (deleted_at IS NULL)",
      [req.body.token]
    );
    if (!c) return res.status(404).json({ error: "Activation link not found." });
    if (c.status !== "active") return res.status(403).json({ error: "Account is inactive." });

    const stored = one("SELECT * FROM credentials WHERE customer_id = ? AND credential_id = ?", [c.id, req.body.response.id]);
    if (!stored) return res.status(401).json({ error: "This device passkey is not recognized." });

    const expectedChallenge = getChallenge(`auth:${c.id}`);
    if (!expectedChallenge) {
      return res.status(400).json({ error: "Authentication challenge expired. Please try again." });
    }

    const verification = await verifyAuthenticationResponse({
      response: req.body.response,
      expectedChallenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpId,
      credential: {
        id: stored.credential_id,
        publicKey: Buffer.from(stored.public_key, "base64"),
        counter: stored.counter,
        transports: JSON.parse(stored.transports || "[]")
      },
      requireUserVerification: true
    });

    challenges.delete(`auth:${c.id}`);

    if (!verification.verified) return res.status(401).json({ error: "Biometric verification failed." });

    run("UPDATE credentials SET counter = ? WHERE id = ?", [verification.authenticationInfo.newCounter, stored.id]);

    recordAuditLog({
      actorType: "customer",
      actorId: c.id,
      action: "PASSKEY_AUTHENTICATION_SUCCESS",
      details: { customerId: c.id, credentialId: stored.credential_id },
      ipAddress: req.ip
    });

    const token = jwt.sign({ sub: c.id }, JWT_SECRET, { expiresIn: "1h" });
    const prefs = getCustomerPreferences(c.id);

    res.json({
      verified: true,
      token,
      customer: safeCustomer(c, prefs),
      accessibilityPreferences: prefs
    });
  } catch (e) {
    console.error("WebAuthn auth verify error:", e);
    res.status(401).json({ error: "Could not verify your identity with this device. Please try again." });
  }
});

export default router;
