// Servizio facoltativo per leggere le pagine delle ricette (Cloudflare Workers, piano gratuito).
// Si incolla nell'editor di un nuovo Worker. L'indirizzo ottenuto va poi scritto in
// Impostazioni → Importazione da link → "Il tuo servizio personale".
export default {
  async fetch(request) {
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': '*' } });
    }

    let bersaglio;
    try {
      bersaglio = new URL(new URL(request.url).searchParams.get('url'));
    } catch {
      return new Response('Indirizzo non valido', { status: 400, headers: cors });
    }
    if (!/^https?:$/.test(bersaglio.protocol)) {
      return new Response('Indirizzo non valido', { status: 400, headers: cors });
    }

    try {
      const risposta = await fetch(bersaglio.href, {
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36',
          'Accept-Language': 'it-IT,it;q=0.9,en;q=0.5',
          Accept: 'text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5',
        },
      });
      return new Response(risposta.body, {
        status: risposta.status,
        headers: { ...cors, 'Content-Type': risposta.headers.get('Content-Type') || 'text/plain' },
      });
    } catch {
      return new Response('Pagina non raggiungibile', { status: 502, headers: cors });
    }
  },
};
