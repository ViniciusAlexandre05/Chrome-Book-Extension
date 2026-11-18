import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };

// Fixed public key so the extension ID (and its IndexedDB data) stays stable across
// unpacked reloads. ID: ocodmjingndhjgiebkokhmcijeofkigh. Not a secret: the private key
// was never stored, and the Web Store assigns its own key on publish.
const DEV_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwqN2r0iVIMRGZbMq/kRFqBppAA6BsjZfpbT6zxIwlA+nnB8r0iLiKAVq01pIvGeoOM21X470TGaUiUtoxHyJagTCxjn+Tnj55wa5CmRfglQ/EXnWa5EbtvccdtC71kbvXM59lYVRE4RFiGF7X9nCsUvA5qLhvF2ut/A+WL0jMx5FfiJeYIdVrVGV8H1RO3OEfG3UfPmlezKlZ+LYJB1078bxH6+2+QyrBiqlgqCva4rH7VeJ1NEwsWnybxBjANWM/6iqsu1gjkXyJvG3itJfSMCrYTJy+jtMSIZ+9jNQiI2QTA2/hvH+RPdUwDlB5PhRo2JExcrCPdIzxxmJEUmwnQIDAQAB';

export default defineManifest({
  manifest_version: 3,
  name: 'Equation-Aware Book Reader',
  version: pkg.version,
  key: DEV_KEY,
  action: { default_title: 'Open in Reader' },
  // activeTab: clicking the button lets the reader read that tab's PDF (no install warning).
  // Optional host access: asked per site, only if a site blocks reading its PDF.
  permissions: ['activeTab'],
  // Local PDFs (user-approved 2026-11-18): Chrome reads file:// only with this *and* the user's
  // "Allow access to file URLs" toggle (off by default; the reader explains how to turn it on).
  host_permissions: ['file:///*'],
  optional_host_permissions: ['<all_urls>'],
  background: { service_worker: 'src/background.ts', type: 'module' },
  content_security_policy: {
    // PDF.js decoders and hash-wasm need wasm; no remote code is ever loaded.
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  },
});
