import { api } from "./api";

/** En qué punto están los avisos en ESTE dispositivo:
 *  - unsupported: el navegador no sabe recibirlos.
 *  - install: iPhone/iPad en Safari: solo llegan con el HUB añadido a la pantalla de inicio.
 *  - denied: se dijo que no al permiso (se cambia en los ajustes del sistema).
 *  - off / on: se pueden activar / ya están activados. */
export type PushState = "unsupported" | "install" | "denied" | "off" | "on";

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Lo registra main.tsx al arrancar. Solo atiende los avisos (no guarda caché). */
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").catch(() => {
    /* sin service worker no hay avisos, pero la app funciona igual */
  });
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIOS() && !isStandalone() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription && Notification.permission === "granted" ? "on" : "off";
}

/** La clave del servidor (base64url) como la pide el navegador. */
const keyBytes = (key: string) => {
  const raw = atob((key + "===".slice((key.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Pide permiso y apunta este dispositivo. Hay que llamarlo desde un toque
 *  (el iPhone no deja pedir permiso de otra forma). */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return pushState();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const registration = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const { key } = await api.pushKey();
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  }
  const { endpoint, keys } = subscription.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await api.pushSubscribe({ endpoint, keys });
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await api.pushUnsubscribe(subscription.endpoint).catch(() => {
      /* el servidor lo olvidará solo cuando el aviso deje de llegar */
    });
    await subscription.unsubscribe();
  }
  return "off";
}
