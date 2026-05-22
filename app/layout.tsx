export const metadata = {
    title: "Chamade webhook handler",
    description: "Starter webhook handler for Chamade events on Vercel.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en">
            <body>{children}</body>
        </html>
    );
}
