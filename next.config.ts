import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@react-pdf/renderer"],
  // pdfkit loads its standard fonts (Helvetica etc.) with a dynamic require that
  // file tracing can't follow, so ship its js folder with the PO routes.
  outputFileTracingIncludes: {
    "/api/po/**/*": ["./node_modules/pdfkit/js/**"],
  },
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
