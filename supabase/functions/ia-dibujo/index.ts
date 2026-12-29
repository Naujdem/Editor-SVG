// Mira una foto y propone el dibujo como una lista de figuras (trazos) que el editor puede corregir con nodos.
//
// Se crea en el Supabase de Biotaxo dex, que ya tiene GEMINI_API_KEY y OPENROUTER_API_KEY:
//   Edge Functions → Deploy a new function → Via Editor → nombre: ia-dibujo → pegar este archivo.
// IMPORTANTE: en los ajustes de la función desactive «Verify JWT» (el editor no tiene inicio de sesión;
// en su lugar la función pide una contraseña propia).
// Secretos:  GEMINI_API_KEY y OPENROUTER_API_KEY (los que ya existen)
//            EDITOR_CLAVE  (nuevo: una contraseña larga que usted inventa; se escribe una vez en el editor)
//            DIBUJO_MODEL, DIBUJO_OPENROUTER_MODEL (opcionales; por defecto gemini-3.8-flash y openrouter/free)
// Prueba Gemini y, solo si falla, OpenRouter.

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-editor-clave',
  'access-control-allow-methods': 'POST, OPTIONS',
};

// Siempre responde 200 con { ok, ... }: así el editor recibe el mensaje de error.
const reply = (body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { headers: { ...cors, 'content-type': 'application/json' } });
const fail = (mensaje: string) => reply({ ok: false, mensaje });

const DETALLE: Record<string, string> = {
  simple: 'Muy simple, estilo ícono: entre 3 y 10 figuras grandes.',
  medio: 'Detalle medio, estilo libro de texto ilustrado: entre 10 y 25 figuras.',
  detallado: 'Con bastante detalle: entre 25 y 60 figuras, incluyendo rasgos pequeños que se reconozcan.',
};

const SYSTEM = `Eres un ilustrador vectorial. Miras una foto y la redibujas con pocas figuras limpias y colores planos.
Responde SOLO un JSON con esta forma exacta:
{"figuras":[{"nombre":"tronco","d":"M 100 200 C 120 180 160 180 180 200 Z","relleno":"#8a5a33","borde":"#4a3416","grosor":3}]}
Reglas:
- Coordenadas de 0 a 1000 en x (ancho de la imagen) y de 0 a 1000 en y (alto de la imagen), con (0,0) arriba a la izquierda. Las figuras deben quedar encima de lo que representan en la foto.
- En "d" usa solo los comandos absolutos M, L, C, Q y Z. Sin transform.
- Usa pocos puntos por figura y curvas suaves, porque una persona los corregirá a mano.
- Ordena de atrás hacia adelante (la primera queda al fondo).
- "relleno" y "borde" son colores #rrggbb o "none". Las líneas sueltas llevan relleno "none". "grosor" entre 0 y 6.
- "nombre": corto, en español, único (ej. "ojo izquierdo"). Cada parte que se pueda animar va en su propia figura.
- Dibuja el sujeto principal; no dibujes el fondo salvo que se pida.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('Método no permitido.');

  const clave = Deno.env.get('EDITOR_CLAVE');
  if (!clave) return fail('Falta el secreto EDITOR_CLAVE en Supabase.');
  if (req.headers.get('x-editor-clave') !== clave) return fail('La contraseña no coincide con EDITOR_CLAVE.');
  let imagen = '', tipo = 'image/jpeg', detalle = 'medio', indicaciones = '';
  try {
    const body = await req.json();
    imagen = String(body.imagen ?? '');
    if (body.tipo === 'image/png') tipo = 'image/png';
    if (typeof body.detalle === 'string' && body.detalle in DETALLE) detalle = body.detalle;
    indicaciones = String(body.indicaciones ?? '').trim().slice(0, 500);
  } catch {
    return fail('La petición no es válida.');
  }
  if (!imagen || imagen.length > 4_000_000) return fail('Falta la foto o es demasiado grande.');

  const pedido = `${DETALLE[detalle]}${indicaciones ? `\nIndicaciones: ${indicaciones}` : ''}`;
  // OpenRouter solo se usa si Gemini no responde
  const intentos: [string, string, (modelo: string) => Promise<string>][] = [
    ['Gemini', Deno.env.get('DIBUJO_MODEL') || 'gemini-3.8-flash', (m) => viaGemini(m, imagen, tipo, pedido)],
    ['OpenRouter', Deno.env.get('DIBUJO_OPENROUTER_MODEL') || 'openrouter/free', (m) => viaOpenRouter(m, imagen, tipo, pedido)],
  ];
  const fallos: string[] = [];
  for (const [nombre, modelo, llamar] of intentos) {
    try {
      const texto = await llamar(modelo);
      const json = texto.match(/\{[\s\S]*\}/)?.[0];
      const figuras = json ? JSON.parse(json).figuras : null;
      if (!Array.isArray(figuras) || !figuras.length) throw new Error('no devolvió figuras (pruebe con menos detalle)');
      return reply({ ok: true, figuras: figuras.slice(0, 80), proveedor: nombre });
    } catch (e) {
      const err = e as Error;
      fallos.push(`${nombre}: ${err.name === 'TimeoutError' ? 'tardó demasiado.' : err.message}`);
    }
  }
  return fail(`La IA no pudo hacer el dibujo.\n${fallos.join('\n')}`);
});

async function viaGemini(modelo: string, imagen: string, tipo: string, pedido: string): Promise<string> {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) throw new Error('falta el secreto GEMINI_API_KEY en Supabase.');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
    method: 'POST',
    signal: AbortSignal.timeout(90000),
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: tipo, data: imagen } }, { text: pedido }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 32768, responseMimeType: 'application/json' },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `error ${res.status}`);
  const parts: { text?: string }[] = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => p.text ?? '').join('');
}

async function viaOpenRouter(modelo: string, imagen: string, tipo: string, pedido: string): Promise<string> {
  const key = Deno.env.get('OPENROUTER_API_KEY');
  if (!key) throw new Error('falta el secreto OPENROUTER_API_KEY en Supabase.');
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(50000),
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'Editor de animaciones' },
    body: JSON.stringify({
      model: modelo,
      temperature: 0.2,
      max_tokens: 16000,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: [{ type: 'text', text: pedido }, { type: 'image_url', image_url: { url: `data:${tipo};base64,${imagen}` } }] },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `error ${res.status}`);
  return String(data?.choices?.[0]?.message?.content ?? '');
}
