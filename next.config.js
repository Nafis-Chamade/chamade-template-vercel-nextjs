/** @type {import('next').NextConfig} */
module.exports = {
  experimental: {
    // Allow long-running streamed responses from Anthropic without hitting
    // Vercel's default 10s function timeout. Hobby plan caps at 60s,
    // Pro/Enterprise at 300s — adjust to whatever your plan supports.
  },
};
