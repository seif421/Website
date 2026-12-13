import { createFileRoute } from "@tanstack/react-router";

// Tells advertisers that Google AdSense may sell ads on this site. Only served when an AdSense ID is set.
export const Route = createFileRoute("/ads.txt")({
  server: {
    handlers: {
      GET: async () => {
        const id = (process.env.VITE_ADSENSE_CLIENT ?? "").replace(/^ca-/, "");
        if (!/^pub-\d{10,20}$/.test(id)) return new Response("Not found", { status: 404 });
        return new Response(`google.com, ${id}, DIRECT, f08c47fec0942fa0\n`, {
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      },
    },
  },
});
