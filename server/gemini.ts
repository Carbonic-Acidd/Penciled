/** True when a Gemini key is configured; otherwise rule-based fallbacks are used. */
export function geminiEnabled(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

/**
 * Call Gemini with a JSON response schema. Returns the parsed JSON, or null on any error
 * (network, quota, bad output), so callers can fall back to the rule-based path.
 * `pdf` attaches a document (syllabus reading).
 */
export async function geminiJson(
  prompt: string, responseSchema: object, pdf?: Uint8Array, options: { model?: string; timeoutMs?: number } = {},
): Promise<unknown> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = options.model || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const parts: object[] = [{ text: prompt }];
  if (pdf) parts.push({ inline_data: { mime_type: 'application/pdf', data: Buffer.from(pdf).toString('base64') } });
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseSchema, temperature: 0 },
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
    if (!res.ok) {
      console.error(`[gemini] ${res.status} ${await res.text()}`);
      return null;
    }
    const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
    if (process.env.GEMINI_LOG === 'true') console.log(`[gemini] ${model} in:\n${prompt}${pdf ? `\n+ PDF (${pdf.length} bytes)` : ''}\n[gemini] out:\n${text}`);
    return text ? JSON.parse(text) : null;
  } catch (err) {
    console.error('[gemini] request failed', err);
    return null;
  }
}
