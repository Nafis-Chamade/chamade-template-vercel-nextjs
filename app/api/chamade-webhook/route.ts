// Chamade webhook handler — Next.js 14+ App Router.
//
// Wire-up: POST /api/chamade-webhook
//   1. Read RAW body (signature is computed over bytes, not parsed JSON)
//   2. Verify HMAC + anti-replay
//   3. Route by event_type — dm.received → Claude reply, others → ack only
//   4. Always return 200 to Chamade so the dispatcher marks delivered
//      (handler errors live in our own logs; we don't need Chamade to retry
//      a deterministic agent bug)

import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";

import {
    ChamadeEvent,
    replyDM,
    verifySignature,
} from "@/lib/chamade";

// Vercel sets a function-level timeout; let Anthropic responses up to 30s
// land cleanly. Hobby plan caps at 60s, Pro/Enterprise at 300s.
export const maxDuration = 30;

// Edge runtime would also work, but Node lets us share `crypto` semantics
// with chamade/webhooks/signer.py for easier debugging.
export const runtime = "nodejs";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6";

export async function POST(req: NextRequest): Promise<Response> {
    const rawBody = await req.text();
    const verdict = verifySignature(req.headers, rawBody);
    if (!verdict.ok) {
        return NextResponse.json(
            { error: verdict.reason }, { status: 401 },
        );
    }

    let event: ChamadeEvent;
    try {
        event = JSON.parse(rawBody);
    } catch {
        return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
    }

    console.log(
        `[chamade] ${event.event_type} channel=${event.channel_id} `
        + `event_id=${event.event_id}`,
    );

    switch (event.event_type) {
        case "dm.received":
            await handleDmReceived(event);
            break;
        case "webhook.test":
            // Dashboard "Send test" — no reply expected.
            break;
        case "agent.timeout":
            // Chamade gave up waiting for a sync reply on the originating
            // platform. We can still answer async via /api/reply/dm.
            await handleAgentTimeout(event);
            break;
        // Add cases for call.* events as you wire voice into your agent.
        default:
            console.log(`[chamade] ignoring ${event.event_type}`);
    }

    // Always 200 — async replies happen via /api/reply/* above, the body
    // here only acks the delivery. A non-2xx triggers Chamade retry, which
    // is rarely what you want for a deterministic handler bug.
    return NextResponse.json({ ok: true });
}


async function handleDmReceived(event: ChamadeEvent): Promise<void> {
    const userMessage = String(event.data.text || "").trim();
    if (!userMessage) {
        console.log("[chamade] dm.received with empty text — skipping LLM");
        return;
    }

    // Idempotency: Chamade retries with the same event_id. A real handler
    // should persist event_id and skip duplicates. This starter uses an
    // in-memory cache that resets per cold start — fine for low traffic,
    // swap to Vercel KV / Upstash Redis for production.
    if (seenRecently(event.event_id)) {
        console.log(`[chamade] duplicate event_id=${event.event_id} — skipping`);
        return;
    }

    const resp = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 512,
        messages: [{ role: "user", content: userMessage }],
        system: "You are a helpful assistant answering on behalf of the user via Chamade.",
    });
    const reply = resp.content
        .filter(b => b.type === "text")
        .map(b => (b as { type: "text"; text: string }).text)
        .join("");

    const r = await replyDM(event, { text: reply });
    if (!r.ok) {
        console.error(
            `[chamade] reply failed: HTTP ${r.status} ${await r.text()}`,
        );
    }
}


async function handleAgentTimeout(event: ChamadeEvent): Promise<void> {
    // Async fallback: Chamade already sent the human "no response received"
    // — we still reply so the conversation continues. The reply_token is
    // still valid for ~10 min from event emission.
    const r = await replyDM(event, {
        text: "Sorry for the delay — I'm back. What can I help with?",
    });
    if (!r.ok) {
        console.error(`[chamade] async reply failed: HTTP ${r.status}`);
    }
}


// ── Minimal in-memory idempotency cache ──────────────────────────────
// Sized for a single Vercel instance; swap to KV/Redis for multi-region
// or guaranteed dedup across cold starts.

const SEEN: Set<string> = new Set();
const SEEN_TTL_MS = 5 * 60 * 1000;

function seenRecently(eventId: string): boolean {
    if (SEEN.has(eventId)) return true;
    SEEN.add(eventId);
    setTimeout(() => SEEN.delete(eventId), SEEN_TTL_MS);
    return false;
}
