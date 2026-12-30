import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BASE64_LENGTH = 14 * 1024 * 1024; // ~10 MB raw binary

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildLanguageHint(language: unknown): string {
  switch (language) {
    case 'hindi':
      return 'The handwritten text is primarily in Hindi (Devanagari script). Transcribe it in accurate Devanagari Unicode.';
    case 'english':
      return 'The handwritten text is primarily in English. Transcribe it in clean, accurate English.';
    case 'hinglish':
      return 'The handwritten text mixes Hindi and English (Hinglish). Preserve each word in the exact script written by the author (Latin/Devanagari).';
    default:
      return 'The handwritten text may be in Hindi (Devanagari), English, or Hinglish. Preserve the exact language and script used by the author.';
  }
}

function formatUpstreamError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : 'Unable to scan image.';
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'API key permission issue. Please check Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit reached. Please wait a moment and try again.',
    };
  }
  if (lower.includes('gemini_api_key is not configured')) {
    return {
      status: 500,
      message: 'OCR service key is not configured. Please check Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: rawMessage.slice(0, 260),
  };
}

interface DetectedFigureBox {
  id: string;
  label: string;
  box_2d: [number, number, number, number];
}

function clampCoord(val: unknown): number | null {
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function sanitizeFigureId(raw: unknown, fallbackIndex: number): string {
  const cleaned = typeof raw === 'string'
    ? raw.toUpperCase().replace(/[^A-Z0-9_]/g, '').replace(/^_+|_+$/g, '')
    : '';
  return cleaned && /^FIG_\d+$/.test(cleaned) ? cleaned : `FIG_${fallbackIndex}`;
}

function parseStructuredOcrResponse(rawOutput: string): {
  text: string;
  figures: DetectedFigureBox[];
} {
  const trimmed = rawOutput.trim();
  if (!trimmed) return { text: '', figures: [] };

  // Strip optional markdown code fences
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParseJson = (candidate: string): unknown | null => {
    try {
      return JSON.parse(candidate);
    } catch {
      return null;
    }
  };

  let parsed = tryParseJson(unfenced);
  if (!parsed) {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      parsed = tryParseJson(unfenced.slice(firstBrace, lastBrace + 1));
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { text: trimmed, figures: [] };
  }

  const obj = parsed as { text?: unknown; figures?: unknown };
  const text = typeof obj.text === 'string' ? obj.text.trim() : '';
  const rawFigures = Array.isArray(obj.figures) ? obj.figures : [];
  const figures: DetectedFigureBox[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < rawFigures.length; i += 1) {
    const item = rawFigures[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as { id?: unknown; label?: unknown; box_2d?: unknown };
    if (!Array.isArray(rec.box_2d) || rec.box_2d.length !== 4) continue;

    const ymin = clampCoord(rec.box_2d[0]);
    const xmin = clampCoord(rec.box_2d[1]);
    const ymax = clampCoord(rec.box_2d[2]);
    const xmax = clampCoord(rec.box_2d[3]);
    if (ymin === null || xmin === null || ymax === null || xmax === null) continue;
    if (ymax - ymin < 20 || xmax - xmin < 20) continue;

    let id = sanitizeFigureId(rec.id, figures.length + 1);
    while (seenIds.has(id)) {
      id = `FIG_${figures.length + 1}`;
    }
    seenIds.add(id);

    const label = typeof rec.label === 'string' && rec.label.trim()
      ? rec.label.trim().slice(0, 80)
      : `Diagram ${figures.length + 1}`;

    figures.push({ id, label, box_2d: [ymin, xmin, ymax, xmax] });
  }

  if (!text && figures.length === 0) {
    return { text: trimmed, figures: [] };
  }

  return { text, figures };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.post('/api/ocr', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
        language?: unknown;
      };

      const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

      if (!rawBase64) {
        res.status(400).json({ error: 'Please upload or capture an image first.' });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported image format. Use JPG, PNG, or WEBP.' });
        return;
      }
      if (rawBase64.length > MAX_IMAGE_BASE64_LENGTH) {
        res.status(413).json({ error: 'Image is too large. Please upload a photo under 10 MB.' });
        return;
      }

      // Strip accidental data URL prefix if client sent one
      const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

      const ai = getGeminiClient();
      const langInstruction = buildLanguageHint(body?.language);

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: [
          'You are an expert OCR transcription and diagram-detection engine specializing in handwritten notes, textbooks, and math/physics/biology copy pages.',
          langInstruction,
          'Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):',
          '{',
          '  "text": "Full transcribed text with inline markers like [[FIG_1]] on their own line at the exact spot where each diagram belongs",',
          '  "figures": [',
          '    { "id": "FIG_1", "label": "Short description", "box_2d": [ymin, xmin, ymax, xmax] }',
          '  ]',
          '}',
          'Rules:',
          '- Preserve paragraphs, line breaks, headings, numbering, and bullet points faithfully in "text".',
          '- For ALL math, physics, and chemistry formulas, NEVER use raw LaTeX syntax. NEVER output $, $$, \\[, \\], \\(, \\), \\frac, \\dfrac, \\left, \\right, \\text, \\mathrm, or backslash commands.',
          '- Always write math expressions using clean, plain, human-readable Unicode symbols instead: e.g. E = σ / ε₀, r < R, r = R, F = qE, x² + y² = r², √x, ±, ×, ÷, ≤, ≥, ≠, ≈, ∝, →, ∑, ∫, α, β, γ, θ, λ, μ, π, ρ, σ, ε₀, Δ, Ω.',
          '- Use Unicode superscripts (⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ) and subscripts (₀₁₂₃₄₅₆₇₈₉ᵢₙ) wherever possible, or clean plain notation like a / b.',
          '- Detect EVERY meaningful drawn diagram, geometric figure, graph, circuit, flowchart, or labeled sketch on the page. Do NOT box plain paragraphs or equations.',
          '- For each detected figure, provide normalized 0-1000 coordinates [ymin, xmin, ymax, xmax] tightly enclosing the ENTIRE drawing including its outer arrows, axes, and labels.',
          '- Insert the exact matching marker [[FIG_1]], [[FIG_2]], etc. on its own line inside "text" at the exact location where that figure appears in the notes.',
          '- If there are no diagrams/figures on the page, return "figures": [].',
          '- If the image has no readable text and no diagrams, return {"text": "", "figures": []}.',
        ].join('\n'),
        input: [
          {
            type: 'image',
            mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
            data: cleanBase64,
          },
          {
            type: 'text',
            text: 'Transcribe all text accurately with clean Unicode math (never LaTeX) and detect any diagrams/figures with normalized 0-1000 box_2d coordinates and inline [[FIG_1]] markers. Return JSON only.',
          },
        ],
        store: false,
      });

      const result = parseStructuredOcrResponse(interaction.output_text ?? '');
      res.json(result);
    } catch (err) {
      const { status, message } = formatUpstreamError(err);
      res.status(status).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

const port = Number(process.env.PORT) || 3000;
createApp()
  .then((app) => {
    app.listen(port, '0.0.0.0', () => {
      console.log(`DocStudio server running on http://0.0.0.0:${port}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start DocStudio server:', err);
    process.exit(1);
  });
