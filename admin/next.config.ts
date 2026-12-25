import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Liess (Familien-App, eigenes Repo jakob1806/Liess) als statische Web-App unter /liess.
  // Der Build liegt in public/liess (tools/publish_web.sh im Liess-Repo), hier nur der Einstieg.
  // Zugang nur mit Passwort, siehe src/lib/liess-access.ts.
  async rewrites() {
    return [{ source: "/liess", destination: "/liess/index.html" }];
  },
  experimental: {
    serverActions: {
      // Default ist 1MB — der manuelle Bild-Upload (image-research/actions.ts
      // commitManualImage) schickt das komplette Bild base64-kodiert als
      // Server-Action-Payload (kein multipart/form-data). Base64 bläst die
      // Rohdatei um Faktor ~4/3 auf, die Bildpipeline erlaubt bis zu 15MB
      // (MAX_IMAGE_BYTES in _shared/imagePipeline.ts) — ohne dieses Limit
      // schlug JEDER Upload eines normal großen Fotos (>~750KB) schon vor
      // Erreichen unseres Codes mit "Body exceeded 1 MB limit" fehl.
      bodySizeLimit: "25mb",
    },
  },
};

export default nextConfig;
