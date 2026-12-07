// Portero de la web (Routing Middleware de Vercel): antes de entregar la app,
// comprueba que la cookie de sesión está bien firmada. Sin ella solo se
// entrega la página de la contraseña (/login.html), así que quien no ha
// entrado no puede ni ver la interfaz (antes bastaba con engañar al
// navegador para verla vacía; los datos ya los protegía la API).
//
// La firma es la misma que hace backend/app/auth.py: si cambia allí, cambia
// aquí. Aquí no se mira la base de datos (sería lento): una sesión cerrada
// pero bien firmada pasa el portero y la app enseña la contraseña igual,
// porque la API ya no le da nada.
//
// Si algo falla aquí dentro, la web se entrega como antes: los datos siguen
// detrás de la contraseña de la API, y Marcos no se queda fuera.
// Los archivos con nombre imposible de adivinar (/assets/…) no pasan por
// aquí: solo se conocen leyendo la app, que es lo que está protegido.
//
// Lo que se entrega sin sesión va en PUBLIC con su nombre EXACTO. Antes el
// matcher dejaba pasar todo lo que empezara por "login.", "icons/"…, y como
// una dirección que no existe (/login.x) acaba en index.html, se entregaba la
// app sin pasar por aquí (revisión de diciembre de 2026). Un archivo nuevo
// que haga falta antes de entrar se añade a PUBLIC.

declare const process: { env: Record<string, string | undefined> };

export const config = {
  matcher: ["/((?!api/|assets/).*)"],
};

const PUBLIC =
  /^\/(?:login\.html|login\.js|theme\.js|splash\.js|sw\.js|manifest\.webmanifest|icons\/[\w-]+\.(?:png|svg))$/;

const COOKIE = "hub_session";
const encoder = new TextEncoder();

function readCookie(request: Request, name: string): string {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return "";
}

async function sign(payload: string, secret: string, password: string): Promise<string> {
  const keyBytes = await crypto.subtle.digest("SHA-256", encoder.encode(`hub-session|${secret}|${password}`));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `<caduca>.<id>.<firma>`, sin caducar y con la firma buena. */
export async function validSession(token: string, secret: string, password: string, now = Date.now() / 1000) {
  const [expires, id, signature, ...rest] = token.split(".");
  if (rest.length || !/^\d+$/.test(expires ?? "") || Number(expires) <= now || !/^[0-9a-f]{32}$/.test(id ?? "")) {
    return false;
  }
  const expected = await sign(`${expires}.${id}`, secret, password);
  if (!signature || signature.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

export default async function middleware(request: Request): Promise<Response | undefined> {
  const password = process.env.APP_PASSWORD ?? "";
  if (!password) return undefined; // sin contraseña la API no responde: aquí no hay nada que guardar
  try {
    if (PUBLIC.test(new URL(request.url).pathname)) return undefined;
    if (await validSession(readCookie(request, COOKIE), process.env.SESSION_SECRET ?? "", password)) return undefined;
  } catch {
    return undefined;
  }
  const url = new URL(request.url);
  const login = new URL("/login.html", url);
  const back = url.pathname + url.search;
  if (back !== "/") login.searchParams.set("next", back);
  return new Response(null, {
    status: 302,
    headers: { Location: login.pathname + login.search, "Cache-Control": "no-store" },
  });
}
