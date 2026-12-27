import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
const ALLOWED_LANGUAGES = new Set(['id-ID', 'en-US']);
const MAX_TEXT_LENGTH = 600;
const MAX_STYLE_LENGTH = 220;

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function getStatusCode(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const record = err as Record<string, unknown>;
  if (typeof record.status === 'number') return record.status;
  if (typeof record.statusCode === 'number') return record.statusCode;
  if (typeof record.code === 'number') return record.code;
  const nested = record.error;
  if (nested && typeof nested === 'object') {
    const code = (nested as Record<string, unknown>).code;
    if (typeof code === 'number') return code;
  }
  return undefined;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err ?? '');
}

async function generateTtsWithRetry(params: {
  text: string;
  voice: string;
  language: string;
  style: string;
}) {
  const inputItem: {
    type: 'text';
    text: string;
    annotations?: Array<{ type: 'speech_metadata'; style: string }>;
  } = {
    type: 'text',
    text: params.text,
  };
  if (params.style) {
    inputItem.annotations = [{ type: 'speech_metadata', style: params.style }];
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [inputItem],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: params.language, voice: params.voice }],
        },
        store: false,
      });
    } catch (err) {
      lastError = err;
      const status = getStatusCode(err);
      const isTransient = status === 502 || status === 503 || status === 504;
      if (!isTransient || attempt === 1) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.post('/api/audio-director', express.json({ limit: '18mb' }), async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({ error: 'GEMINI_API_KEY belum diatur. Tambahkan kunci Gemini pada Settings > Secrets.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    if (!audioBase64 || audioBase64.length > 17_000_000 || !/^[A-Za-z0-9+/=]+$/.test(audioBase64)) {
      res.status(400).json({ error: 'Data audio kosong, tidak valid, atau terlalu besar. Gunakan audio sekitar 60 detik.' });
      return;
    }
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'audio/wav';
    const ALLOWED_AUDIO_MIMES = new Set([
      'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/m4a',
    ]);
    const mimeType = ALLOWED_AUDIO_MIMES.has(rawMime) ? rawMime : 'audio/wav';

    const requestedDuration =
      typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec > 0
        ? Math.min(600, body.durationSec)
        : 0;

    const rawUserPrompt = typeof body.userPrompt === 'string' ? body.userPrompt : '';
    const userPrompt = rawUserPrompt
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, 4000);

    const rawCharNames = Array.isArray(body.characterNames)
      ? body.characterNames
          .filter((n): n is string => typeof n === 'string')
          .map((n) => n.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 35)
      : [];

    const officialCharacters =
      rawCharNames.length > 0
        ? rawCharNames.join(', ')
        : 'Sunny, Sari, Budi, Dewi, Raka, Pak Darma, Sapi Moli, Burung Pipit, Ikan Koki, Polisi, Tentara, Dokter, Perawat, Pemadam, Satpam, Guru, Koki, Petani, Pekerja Proyek, Driver Ojol, Hakim, Pedagang, Anak SD, Nenek, Kucing Oren';

    const promptLines = [
      'Analisis audio berbahasa Indonesia ini sebagai sutradara animasi 2D/2.5D dan editor subtitle presisi.',
      requestedDuration > 0
        ? `Durasi audio tepat: ${requestedDuration.toFixed(2)} detik. Semua timestamp start dan end HARUS dalam rentang 0 sampai ${requestedDuration.toFixed(2)} detik.`
        : 'Semua timestamp start dan end dalam detik (gunakan ketelitian 0.1 detik, misalnya 1.2, 4.7).',
      'Dengarkan seluruh audio dari detik 0 sampai selesai. Jangan mengarang dialog yang tidak terdengar.',
      'Pisahkan setiap segmen secara kronologis dan beri field "kind" tepat salah satu dari: "dialogue", "music", "sfx", "silence".',
      '- Gunakan "dialogue" untuk ucapan/percakapan (isi "speaker" dan "text" persis seperti ucapan).',
      '- Gunakan "music" untuk intro musik, bumper, atau musik latar dominan (isi "event" singkat seperti "Musik intro gitar").',
      '- Gunakan "sfx" untuk efek suara penting seperti tepuk tangan, tawa kelas, telepon berdering, pintu, gebrakan, dll (isi "event" singkat).',
      '- Gunakan "silence" hanya untuk jeda dramatis/berpikir yang panjang (>= 0.8 detik) sebelum punchline atau transisi.',
      'Jangan memotong satu kalimat pendek menjadi terlalu banyak potongan kecil. Pastikan start dan end serapat mungkin dengan suara sebenarnya.',
      `Jika nama pembicara tidak jelas gunakan "Pembicara 1", "Pembicara 2", dst. Jika jelas perannya, boleh petakan ke karakter resmi berikut: ${officialCharacters}.`,
      'Latar resmi: depan rumah, dalam rumah, ruang tamu, kamar tidur, dapur, ruang kerja, pinggir jalan, pasar, warung, kelas sekolah, halaman sekolah, taman kota, sawah, pantai, hutan tropis, kelir wayang, langit siang, malam, studio gelap.',
      'emotion: satu kata singkat Bahasa Indonesia (contoh: normal, senang, tertawa, marah, terkejut, sedih, bingung, berpikir, takut, bangga, malu).',
      'visual: arahan gerakan singkat Bahasa Indonesia (contoh: diam, melambai, berjalan, menunjuk, tepuk tangan, melompat, duduk, mengangguk, menggeleng, gemetar, bersorak).',
      'scriptText: naskah parser polos satu baris per adegan, mulai dengan satu baris "latar: <latar resmi>", lalu dialog "Nama: \\"...\\"" dan aksi singkat tanpa timestamp.',
    ];

    if (userPrompt) {
      promptLines.push(
        `PANDUAN PENGGUNA (sesuaikan teks/pembicara/konsep adegan dari pengguna ke timestamp audio asli, tetap prioritaskan apa yang benar-benar terdengar di audio):\n"""${userPrompt}"""`
      );
    }

    promptLines.push('Kembalikan JSON valid saja sesuai skema.');

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'audio',
            mime_type: mimeType,
            data: audioBase64,
          },
          {
            type: 'text',
            text: promptLines.join('\n'),
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              durationSec: { type: 'number' },
              segments: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    start: { type: 'number' },
                    end: { type: 'number' },
                    kind: { type: 'string', enum: ['dialogue', 'music', 'sfx', 'silence'] },
                    speaker: { type: 'string' },
                    text: { type: 'string' },
                    event: { type: 'string' },
                    emotion: { type: 'string' },
                    visual: { type: 'string' },
                  },
                  required: ['start', 'end', 'kind'],
                },
              },
              scriptText: { type: 'string' },
              notes: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['summary', 'durationSec', 'segments', 'scriptText', 'notes'],
          },
        },
        store: false,
      });
      const raw = interaction.output_text || '';
      const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      if (!parsed || !Array.isArray(parsed.segments)) throw new Error('Format analisis tidak lengkap.');

      const ALLOWED_KINDS = new Set(['dialogue', 'music', 'sfx', 'silence']);
      const maxDur = requestedDuration > 0
        ? requestedDuration
        : typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec) && parsed.durationSec > 0
        ? parsed.durationSec
        : 600;

      const segments = parsed.segments
        .map((item, idx) => {
          if (!item || typeof item !== 'object') return null;
          const seg = item as Record<string, unknown>;
          const startRaw = Number(seg.start);
          const endRaw = Number(seg.end);
          if (!Number.isFinite(startRaw) || !Number.isFinite(endRaw)) return null;
          const start = Math.max(0, Math.min(maxDur, Number(startRaw.toFixed(2))));
          const end = Math.max(start + 0.1, Math.min(maxDur, Number(endRaw.toFixed(2))));
          const kindRaw = typeof seg.kind === 'string' ? seg.kind.toLowerCase().trim() : '';
          const text = typeof seg.text === 'string' ? seg.text.trim().slice(0, 400) : '';
          const event = typeof seg.event === 'string' ? seg.event.trim().slice(0, 140) : '';
          const kind = ALLOWED_KINDS.has(kindRaw)
            ? kindRaw
            : text
            ? 'dialogue'
            : event
            ? 'sfx'
            : 'silence';
          return {
            id: `seg-${idx + 1}-${Math.round(start * 10)}`,
            start,
            end,
            kind,
            speaker: typeof seg.speaker === 'string' ? seg.speaker.trim().slice(0, 60) : '',
            text,
            event,
            emotion: typeof seg.emotion === 'string' ? seg.emotion.trim().slice(0, 40) : '',
            visual: typeof seg.visual === 'string' ? seg.visual.trim().slice(0, 120) : '',
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null)
        .sort((a, b) => a.start - b.start);

      res.json({
        summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 600) : '',
        durationSec: requestedDuration > 0 ? Number(requestedDuration.toFixed(2)) : Number(maxDur.toFixed(2)),
        segments,
        scriptText: typeof parsed.scriptText === 'string' ? parsed.scriptText.trim().slice(0, 8000) : '',
        notes: Array.isArray(parsed.notes)
          ? parsed.notes.filter((n): n is string => typeof n === 'string').map((n) => n.trim().slice(0, 240)).slice(0, 12)
          : [],
      });
    } catch (err) {
      console.error('[Audio Director error]', getErrorMessage(err));
      const status = getStatusCode(err);
      if (status === 429) res.status(429).json({ error: 'Kuota Gemini sedang penuh. Tunggu sebentar lalu coba lagi.' });
      else if (status === 401 || status === 403) res.status(403).json({ error: 'GEMINI_API_KEY tidak valid atau tidak memiliki akses.' });
      else if (status === 404) res.status(404).json({ error: 'Model analisis audio tidak ditemukan pada konfigurasi API saat ini.' });
      else res.status(502).json({ error: 'Gemini gagal menganalisis audio. Coba lagi atau gunakan Deteksi Cepat (Lokal).' });
    }
  });

  const MAX_TTS_CACHE_ENTRIES = 40;
  const ttsCache = new Map<string, { audioDataUrl: string; mimeType: string }>();

  function parseRetryHint(message: string): { label?: string; seconds?: number } {
    const minSec = message.match(/retry in\s+(?:(\d+)\s*m)?\s*(\d+(?:\.\d+)?)\s*s/i);
    if (minSec) {
      const mins = Number(minSec[1] || 0);
      const secs = Math.ceil(Number(minSec[2] || 0));
      const total = mins * 60 + secs;
      if (total > 0) {
        const label = mins > 0 ? `${mins} menit ${secs} detik` : `${secs} detik`;
        return { label, seconds: total };
      }
    }
    const minsOnly = message.match(/retry in\s+(\d+)\s*m/i);
    if (minsOnly) {
      const mins = Number(minsOnly[1] || 0);
      if (mins > 0) return { label: `${mins} menit`, seconds: mins * 60 };
    }
    return {};
  }

  app.post('/api/tts', express.json({ limit: '16kb' }), async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum diatur di server. Tambahkan kunci di Settings > Secrets.',
      });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Teks dialog tidak boleh kosong.' });
      return;
    }
    if (rawText.length > MAX_TEXT_LENGTH) {
      res.status(400).json({
        error: `Teks dialog terlalu panjang (maksimal ${MAX_TEXT_LENGTH} karakter).`,
      });
      return;
    }

    const requestedVoice = typeof body.voice === 'string' ? body.voice.trim() : 'Puck';
    const voice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Puck';

    const requestedLang = typeof body.language === 'string' ? body.language.trim() : 'id-ID';
    const language = ALLOWED_LANGUAGES.has(requestedLang) ? requestedLang : 'id-ID';

    const rawStyle = typeof body.style === 'string' ? body.style : '';
    const style = rawStyle
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, MAX_STYLE_LENGTH);

    // Cache berdasarkan kombinasi teks + suara + bahasa + gaya agar kuota Free Tier tidak terbuang.
    const cacheKey = `${voice}|${language}|${style}|${rawText}`;
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const interaction = await generateTtsWithRetry({
        text: rawText,
        voice,
        language,
        style,
      });

      const outputAudio = (interaction as unknown as {
        output_audio?: { data?: string; mime_type?: string };
        outputs?: Array<{ type?: string; data?: string; mime_type?: string }>;
      });

      let audioBase64 = outputAudio.output_audio?.data;
      let mimeType = outputAudio.output_audio?.mime_type || 'audio/wav';

      if (!audioBase64 && Array.isArray(outputAudio.outputs)) {
        const audioPart = outputAudio.outputs.find((o) => o.type === 'audio' && typeof o.data === 'string');
        if (audioPart) {
          audioBase64 = audioPart.data;
          mimeType = audioPart.mime_type || mimeType;
        }
      }

      if (!audioBase64) {
        res.status(502).json({
          error: 'Server suara AI tidak mengembalikan data audio. Silakan coba lagi.',
        });
        return;
      }

      const safeMime = /^audio\/[a-z0-9.+-]+$/i.test(mimeType) ? mimeType : 'audio/wav';
      const result = {
        audioDataUrl: `data:${safeMime};base64,${audioBase64}`,
        mimeType: safeMime,
      };
      if (ttsCache.size >= MAX_TTS_CACHE_ENTRIES) {
        const oldestKey = ttsCache.keys().next().value;
        if (oldestKey) ttsCache.delete(oldestKey);
      }
      ttsCache.set(cacheKey, result);
      res.json(result);
    } catch (err) {
      const status = getStatusCode(err);
      const rawMsg = getErrorMessage(err);
      const msg = rawMsg.toLowerCase();

      if (status === 429 || msg.includes('quota') || msg.includes('rate limit')) {
        const retry = parseRetryHint(rawMsg);
        console.warn('[TTS quota]', retry.label ?? 'rate limited');
        if (retry.seconds) {
          res.setHeader('Retry-After', String(retry.seconds));
        }
        const waitPart = retry.label ? ` Coba lagi dalam ${retry.label}` : ' Coba lagi nanti';
        res.status(429).json({
          error: `Kuota suara AI Free Tier habis (batas 10 permintaan/hari).${waitPart}, rekam lewat Mic / upload audio, atau gunakan API key berbayar di Settings > Secrets.`,
          retryAfterSec: retry.seconds,
          code: 'RATE_LIMITED',
        });
        return;
      }

      console.error('[TTS error]', status, rawMsg);

      if (status === 401 || status === 403 || msg.includes('api key') || msg.includes('api_key_invalid')) {
        res.status(403).json({
          error: 'Kunci API suara AI tidak valid atau ditolak. Periksa GEMINI_API_KEY di Settings > Secrets.',
          code: 'AUTH_ERROR',
        });
        return;
      }
      if (status === 400) {
        res.status(400).json({
          error: 'Permintaan suara AI ditolak. Coba persingkat atau ubah kalimat dialog.',
        });
        return;
      }
      res.status(502).json({
        error: 'Gagal membuat suara AI saat ini. Silakan coba lagi beberapa saat lagi.',
      });
    }
  });

  if (IS_PROD) {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
