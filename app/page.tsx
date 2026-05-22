// Minimal landing page so `next build` doesn't complain about missing root.
// The actual functionality is in `app/api/chamade-webhook/route.ts`.

export default function Home() {
    return (
        <main style={{ fontFamily: "system-ui", padding: "32px", maxWidth: 640 }}>
            <h1>Chamade webhook handler</h1>
            <p>
                This is a starter handler for Chamade webhook events. The webhook
                endpoint lives at <code>/api/chamade-webhook</code>.
            </p>
            <p>
                Configure your Chamade channel webhook URL to{" "}
                <code>{`https://<this-deployment>/api/chamade-webhook`}</code>
                {" "}and set the <code>CHAMADE_WEBHOOK_SECRET</code> env var to the
                secret shown one-time in the Chamade dashboard.
            </p>
            <p>
                Reference: <a href="https://chamade.io/docs/webhooks">chamade.io/docs/webhooks</a>
            </p>
        </main>
    );
}
