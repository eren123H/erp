import type { NextConfig } from "next";

// Bütün ekranlar canlı veri gösterir, bu yüzden önbellek (cacheComponents) kapalı.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Geliştirmede işlemlere gönderilen form terminale yazılır; giriş formundaki şifre de yazılırdı.
  logging: { serverFunctions: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
