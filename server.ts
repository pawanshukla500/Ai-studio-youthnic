import express from "express";
import path from "path";
import fs from "fs";

// Read .env file directly (bypasses any cached env vars from the launcher)
function loadEnvFile() {
  try {
    const envPath = path.join(process.cwd(), '.env');
    const content = fs.readFileSync(envPath, 'utf-8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.substring(0, eqIdx).trim();
      const val = trimmed.substring(eqIdx + 1).trim();
      if (key && val) process.env[key] = val; // always overwrite with file value
    }
    console.log('[Startup] .env loaded from disk');
  } catch (e) {
    console.warn('[Startup] No .env file found, using system env vars');
  }
}
loadEnvFile();

async function startServer() {
  const app = express();
  const PORT = 1010;

  // Startup key diagnostic
  const envKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  console.log(`[Startup] CWD: ${process.cwd()}`);
  if (envKey) {
    console.log(`[Startup] GEMINI_API_KEY loaded: ${envKey.substring(0,12)}... (${envKey.length} chars)`);
  } else {
    console.warn('[Startup] ⚠️  GEMINI_API_KEY is NOT set — users must paste key in UI');
  }

  app.use(express.json({ limit: '50mb' }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // Test endpoint — GET /api/test-key?key=AIza...
  app.get("/api/test-key", async (req, res) => {
    const key = (req.query.key as string) || process.env.GEMINI_API_KEY || process.env.API_KEY;
    if (!key) return res.json({ valid: false, error: 'No key provided' });
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}`);
      const d = await r.json();
      if (d.error) {
        console.log(`[Key Test] INVALID: ${key.substring(0,12)}... → ${d.error.message}`);
        return res.json({ valid: false, error: d.error.message, code: d.error.code });
      }
      const models = (d.models || []).map((m: any) => m.name);
      console.log(`[Key Test] VALID: ${key.substring(0,12)}... — ${models.length} models`);
      res.json({ valid: true, models });
    } catch (e: any) {
      res.json({ valid: false, error: e.message });
    }
  });

  // Proxy Gemini/Imagen image generation through server (bypasses browser issues)
  app.post("/api/generate", async (req, res) => {
    const { model, requestBody, apiKey: clientApiKey } = req.body;
    // Server .env key takes priority (no browser restrictions), client key is fallback
    const apiKey = (process.env.GEMINI_API_KEY?.trim() || process.env.API_KEY?.trim()) || clientApiKey?.trim();
    if (!apiKey) {
      return res.status(500).json({ error: 'No API key found. Paste your Gemini API key in the API Key field at the top of the app.' });
    }
    const keyBytes = Buffer.from(apiKey).toString('hex').substring(0, 24);
    console.log(`[Gemini Proxy] key=${apiKey.substring(0,14)}... len=${apiKey.length} hex_start=${keyBytes} model=${model}`);
    if (!model || !requestBody) {
      return res.status(400).json({ error: 'Missing model or requestBody' });
    }

    // Imagen models use the `predict` endpoint; Gemini models use `generateContent`
    const isImagen = model.startsWith('imagen-');
    const endpoint = isImagen
      ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:predict`
      : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    try {
      const googleRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
          'Referer': 'http://localhost:1010/',
          'Origin': 'http://localhost:1010',
        },
        body: JSON.stringify(requestBody),
      });

      const data = await googleRes.json();
      if (!googleRes.ok) {
        console.error(`[Gemini Proxy] Error ${googleRes.status} (${model}):`, JSON.stringify(data?.error ?? data, null, 2));
      }
      res.status(googleRes.status).json(data);
    } catch (error: unknown) {
      console.error('[Gemini Proxy] Network error:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Proxy error' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
