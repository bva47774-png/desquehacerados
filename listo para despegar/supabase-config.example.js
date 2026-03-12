/**
 * Supabase config para Desquehacerados.
 * Copia este archivo como supabase-config.js y sustituye con los valores de tu proyecto (Dashboard > Settings > API).
 * Opcional: __gemini_api_key para Magia IA, Resumen de chat e Icebreakers.
 * Obtén la key en https://aistudio.google.com/app/apikey
 * Opcional: __vapid_public_key para guardar suscripciones push (genera un par con: npx web-push generate-vapid-keys).
 */
(function () {
  'use strict';
  window.__supabase_url = 'https://YOUR_PROJECT_REF.supabase.co';
  window.__supabase_anon_key = 'YOUR_ANON_KEY';
  // window.__gemini_api_key = 'TU_CLAVE_AQUI';
  // window.__vapid_public_key = 'TU_VAPID_PUBLIC_KEY'; // Para notificaciones push (Fase 4)
})();
