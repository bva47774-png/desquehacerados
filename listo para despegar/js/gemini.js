/**
 * Gemini IA - Magia, Resumen, Rompehielos
 * Usa Edge Function proxy cuando Supabase está configurado; fallback a API directa.
 */
export async function callGemini(supabase, supabaseUrl, geminiApiKey, prompt, systemInstruction) {
    const useProxy = supabaseUrl && !supabaseUrl.includes('placeholder');
    if (useProxy) {
        try {
            const { data, error } = await supabase.functions.invoke('gemini-proxy', {
                body: { prompt, systemInstruction: systemInstruction || '' }
            });
            if (error) throw error;
            return data?.text || '';
        } catch (e) {
            console.warn('Gemini proxy error:', e);
            return '';
        }
    }
    if (!geminiApiKey) return '';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiApiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined
        })
    });
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}
