import "server-only";

import { createECDH, timingSafeEqual } from "node:crypto";
import { getVapidHeaders } from "web-push";

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export type VapidConfigurationErrorCode =
  | "missing_public_key"
  | "missing_private_key"
  | "missing_subject"
  | "invalid_key_material"
  | "invalid_subject";

export class VapidConfigurationError extends Error {
  constructor(readonly code: VapidConfigurationErrorCode) {
    super("Web Push VAPID configuration is invalid.");
    this.name = "VapidConfigurationError";
  }
}

function decodeKey(value: string, expectedLength: number): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }

  const decoded = Buffer.from(value, "base64url");
  if (
    decoded.length !== expectedLength ||
    decoded.toString("base64url") !== value
  ) {
    return null;
  }

  return decoded;
}

function isValidSubject(value: string): boolean {
  try {
    const subject = new URL(value);
    if (subject.protocol === "https:") {
      return (
        subject.hostname.length > 0 &&
        subject.username.length === 0 &&
        subject.password.length === 0
      );
    }

    return (
      subject.protocol === "mailto:" &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject.pathname)
    );
  } catch {
    return false;
  }
}

export function getVapidConfig(
  environment: NodeJS.ProcessEnv = process.env
): VapidConfig {
  const publicKey = environment.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = environment.VAPID_PRIVATE_KEY?.trim();
  const subject = environment.VAPID_SUBJECT?.trim();

  if (!publicKey) {
    throw new VapidConfigurationError("missing_public_key");
  }
  if (!privateKey) {
    throw new VapidConfigurationError("missing_private_key");
  }
  if (!subject) {
    throw new VapidConfigurationError("missing_subject");
  }

  const publicBytes = decodeKey(publicKey, 65);
  const privateBytes = decodeKey(privateKey, 32);
  if (!publicBytes || publicBytes[0] !== 4 || !privateBytes) {
    throw new VapidConfigurationError("invalid_key_material");
  }

  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(privateBytes);
    const derivedPublicKey = ecdh.getPublicKey(undefined, "uncompressed");
    if (!timingSafeEqual(publicBytes, derivedPublicKey)) {
      throw new VapidConfigurationError("invalid_key_material");
    }
  } catch (error: unknown) {
    if (error instanceof VapidConfigurationError) {
      throw error;
    }
    throw new VapidConfigurationError("invalid_key_material");
  }

  if (!isValidSubject(subject)) {
    throw new VapidConfigurationError("invalid_subject");
  }

  try {
    getVapidHeaders(
      "https://fcm.googleapis.com",
      subject,
      publicKey,
      privateKey,
      "aes128gcm"
    );
  } catch {
    throw new VapidConfigurationError("invalid_key_material");
  }

  return { publicKey, privateKey, subject };
}
