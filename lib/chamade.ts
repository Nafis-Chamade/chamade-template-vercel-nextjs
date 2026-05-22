// Chamade webhook verification + reply helpers.
// Shared between API routes; no React, no Node-specific globals beyond
// crypto + fetch (both available in the Edge runtime if you ever flip to it).

import crypto from "node:crypto";

const REPLAY_WINDOW_SECONDS = 300;

export type ChamadeEventType =
    | "dm.received"
    | "call.invite"
    | "call.transcript"
    | "call.chat"
    | "call.state_changed"
    | "call.ended"
    | "agent.timeout"
    | "webhook.test";

export interface ChamadeEvent {
    event_id: string;
    event_type: ChamadeEventType;
    channel_id: string;
    occurred_at: string;
    reply_token?: string;
    data: Record<string, unknown> & {
        // Common fields surfaced for ergonomics — the full shape varies by event_type.
        conversation_id?: string;
        call_id?: string;
        platform?: string;
        sender_name?: string;
        text?: string;
        truncated?: boolean;
    };
}

/**
 * Verify the HMAC signature carried in `X-Chamade-Signature`.
 *
 * IMPORTANT: pass the raw body bytes EXACTLY as received — do not JSON-parse
 * and re-stringify first, that changes whitespace and the signature fails.
 * In Next.js API routes use `await req.text()` before any `await req.json()`.
 */
export function verifySignature(
    headers: Headers, rawBody: string,
): { ok: true } | { ok: false; reason: string } {
    const secret = process.env.CHAMADE_WEBHOOK_SECRET;
    if (!secret) {
        return { ok: false, reason: "CHAMADE_WEBHOOK_SECRET env var is not set" };
    }

    const ts = headers.get("x-chamade-timestamp") || "";
    const sig = headers.get("x-chamade-signature") || "";
    if (!/^\d+$/.test(ts)) return { ok: false, reason: "missing/bad timestamp" };
    if (Math.abs(Date.now() / 1000 - Number(ts)) > REPLAY_WINDOW_SECONDS) {
        return { ok: false, reason: "timestamp outside 5 min replay window" };
    }

    const expected = "sha256=" + crypto
        .createHmac("sha256", secret)
        .update(`${ts}.${rawBody}`)
        .digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(sig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { ok: false, reason: "bad signature" };
    }
    return { ok: true };
}

/**
 * POST a reply on the conversation pinned by the event's `reply_token`.
 * Use for `dm.received` and `agent.timeout` events.
 */
export async function replyDM(
    event: ChamadeEvent,
    body: { text: string; attachments?: unknown[] },
): Promise<Response> {
    if (!event.reply_token) {
        throw new Error("event has no reply_token (system event?)");
    }
    const base = process.env.CHAMADE_BASE_URL || "https://chamade.io";
    return fetch(`${base.replace(/\/$/, "")}/api/reply/dm`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Chamade-Reply-Token": event.reply_token,
        },
        body: JSON.stringify(body),
    });
}

/**
 * Speak TTS into the pinned call. Use for `call.transcript` events where
 * the call has a hosted TTS preset configured.
 */
export async function replyCallSay(
    event: ChamadeEvent, text: string,
): Promise<Response> {
    if (!event.reply_token) throw new Error("event has no reply_token");
    const base = process.env.CHAMADE_BASE_URL || "https://chamade.io";
    return fetch(`${base.replace(/\/$/, "")}/api/reply/call/say`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Chamade-Reply-Token": event.reply_token,
        },
        body: JSON.stringify({ text }),
    });
}
