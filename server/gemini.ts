/** True when a Gemini key is configured; otherwise rule-based fallbacks are used. */
export function geminiEnabled(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

export type GeminiFile = { data: Uint8Array; mimeType: string };

/**
 * Call Gemini with a JSON response schema. Returns the parsed JSON, or null on any error
 * (network, quota, bad output), so callers can fall back to the rule-based path.
 * `file` attaches a document or picture (syllabus and photo reading).
 */
export async function geminiJson(
  prompt: string, responseSchema: object, file?: GeminiFile, options: { model?: string; timeoutMs?: number } = {},
): Promise<unknown> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = options.model || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const parts: object[] = [{ text: prompt }];
  if (file) parts.push({ inline_data: { mime_type: file.mimeType, data: Buffer.from(file.data).toString('base64') } });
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
    if (process.env.GEMINI_LOG === 'true') console.log(`[gemini] ${model} in:\n${prompt}${file ? `\n+ ${file.mimeType} (${file.data.length} bytes)` : ''}\n[gemini] out:\n${text}`);
    return text ? JSON.parse(text) : null;
  } catch (err) {
    console.error('[gemini] request failed', err);
    return null;
  }
}
