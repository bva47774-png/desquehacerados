#!/usr/bin/env node
/**
 * Netlify build script for Desquehacerados.
 * Copies web assets to dist/ and generates supabase-config.js from env vars.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

// Ensure dist exists
if (!fs.existsSync(DIST)) fs.mkdirSync(DIST, { recursive: true });

// Copy static files
const FILES = ['index.html', 'manifest.json', 'sw.js'];
FILES.forEach((f) => {
  const src = path.join(ROOT, f);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(DIST, f));
    console.log('Copied:', f);
  }
});

// Copy js/ folder (app modules)
const jsSrc = path.join(ROOT, 'js');
const jsDest = path.join(DIST, 'js');
if (fs.existsSync(jsSrc)) {
  fs.cpSync(jsSrc, jsDest, { recursive: true, force: true });
  console.log('Copied: js/');
}

// Copy icons folder
const iconsSrc = path.join(ROOT, 'icons');
const iconsDest = path.join(DIST, 'icons');
if (fs.existsSync(iconsSrc)) {
  fs.cpSync(iconsSrc, iconsDest, { recursive: true, force: true });
  console.log('Copied: icons/');
}

// Generate supabase-config.js from env vars
const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const geminiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
const vapidKey = process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '';

const configContent = `/**
 * Supabase config - generated at build time from Netlify env vars.
 */
(function () {
  'use strict';
  window.__supabase_url = ${JSON.stringify(supabaseUrl || 'https://placeholder.supabase.co')};
  window.__supabase_anon_key = ${JSON.stringify(supabaseAnonKey || 'placeholder')};
  ${geminiKey ? `window.__gemini_api_key = ${JSON.stringify(geminiKey)};` : '// window.__gemini_api_key = undefined;'}
  ${vapidKey ? `window.__vapid_public_key = ${JSON.stringify(vapidKey)};` : '// window.__vapid_public_key = undefined;'}
})();
`;

fs.writeFileSync(path.join(DIST, 'supabase-config.js'), configContent);
console.log('Generated: supabase-config.js');

console.log('\nBuild complete. Output in dist/');
