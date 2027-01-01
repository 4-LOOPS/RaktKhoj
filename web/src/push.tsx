import { useEffect, useState } from "react";
import { call } from "./api";
import { useLang } from "./ui";

type Install = Event & { prompt(): Promise<void> };
let installer: Install | null = null;
const installChange = "rakt-install-change";
window.addEventListener("beforeinstallprompt", event => {
  installer = event as Install;
  window.dispatchEvent(new Event(installChange));
});
window.addEventListener("appinstalled", () => {
  installer = null;
  window.dispatchEvent(new Event(installChange));
});

async function fingerprint(sub: PushSubscription) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.endpoint));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

export function PushSettings({ path, device, reload }: {
  path: string; device?: string | null; reload: () => void;
}) {
  const { lang } = useLang();
  const hi = lang === "hi";
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const addHome = ios && !matchMedia("(display-mode: standalone)").matches;
  const supported = window.isSecureContext && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
  const [install, setInstall] = useState(installer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [test, setTest] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const [permission, setPermission] = useState(supported ? Notification.permission : "default");
  const here = device && device === local && permission === "granted";
  useEffect(() => {
    let active = true;
    const update = () => setInstall(installer);
    const refresh = async () => {
      if (!supported) return;
      setPermission(Notification.permission);
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      const id = sub ? await fingerprint(sub) : null;
      if (active) setLocal(id);
    };
    const sync = () => { refresh().catch(() => {}); };
    const shown = (event: MessageEvent) => {
      if (event.data === "rakt-test-shown") setTest(current => current ? "shown" : "");
    };
    if (supported) navigator.serviceWorker.addEventListener("message", shown);
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener(installChange, update);
    return () => {
      active = false;
      if (supported) navigator.serviceWorker.removeEventListener("message", shown);
      window.removeEventListener("focus", sync);
      window.removeEventListener(installChange, update);
    };
  }, [supported, device]);

  async function change(off: boolean) {
    setBusy(true);
    setError(false);
    try {
      if (off) {
        await call(path + "/push", { off: true, device });
      } else {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result !== "granted") return;
        const { publicKey } = await call<{ publicKey: string }>(path + "/push");
        await navigator.serviceWorker.register("/sw.js");
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
        await call(path + "/push", { subscription: sub.toJSON(), lang });
        setLocal(await fingerprint(sub));
      }
      reload();
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <section>
    <h2>{hi ? "डोनर अलर्ट" : "Donor alerts"}</h2>
    <p role="status">{here
      ? (hi ? "इस डिवाइस पर अलर्ट चालू हैं।" : "Alerts are on for this device.")
      : addHome ? (hi ? "Safari में शेयर → होम स्क्रीन पर जोड़ें चुनें। फिर ऐप में अपनी प्रोफ़ाइल खोलें।" : "In Safari, choose Share → Add to Home Screen. Open your donor profile in the installed app.")
      : !supported ? (hi ? "इस ब्राउज़र में अलर्ट उपलब्ध नहीं हैं।" : "This browser doesn’t support push notifications.")
      : permission === "denied" ? (hi ? "ब्राउज़र की सेटिंग में नोटिफ़िकेशन की अनुमति दें।" : "Allow notifications in your browser settings to enable alerts here.")
      : device ? (hi ? "अलर्ट के लिए यह डिवाइस चुनने से पिछला डिवाइस बदल जाएगा।" : "Enabling alerts here replaces the previous device.")
      : (hi ? "अस्पताल की पुष्टि के बाद मिलती-जुलती ज़रूरत का अलर्ट पाएँ।" : "Get notified when a hospital confirms a matching request.")}</p>
    {!here && supported && !addHome && permission !== "denied" &&
      <button className="btn main" disabled={busy} onClick={() => change(false)}>{hi ? "अलर्ट चालू करें" : "Enable alerts"}</button>}
    {here && <button className="btn main" disabled={busy} onClick={async () => {
      setBusy(true);
      setTest("sending");
      try {
        await call(path + "/push/test", { device });
        setTest(current => current === "shown" ? current : "accepted");
      } catch { setTest("failed"); }
      finally { setBusy(false); }
    }}>{hi ? "टेस्ट अलर्ट भेजें" : "Send test alert"}</button>}
    {device && <button className="btn" disabled={busy} onClick={() => change(true)}>{hi ? "अलर्ट बंद करें" : "Turn off alerts"}</button>}
    {here && test && <p role="status">{test === "shown" ? (hi ? "टेस्ट अलर्ट मिल गया।" : "Test alert received on this device.")
      : test === "accepted" ? (hi ? "भेज दिया। नोटिफ़िकेशन देखें।" : "Test accepted. Check your notifications.")
      : test === "failed" ? (hi ? "अनुमति जाँचें और एक मिनट बाद फिर कोशिश करें।" : "Check permissions and try again in a minute.")
      : (hi ? "भेज रहे हैं…" : "Sending…")}</p>}
    {install && <button className="btn" onClick={async () => {
      try { await install.prompt(); } catch { setError(true); }
      installer = null;
      setInstall(null);
    }}>{hi ? "ऐप इंस्टॉल करें" : "Install app"}</button>}
    {error && <p role="alert">{hi ? "बदलाव नहीं हो सका। फिर कोशिश करें।" : "Couldn’t update alerts. Check your connection and try again."}</p>}
    <p className="quiet">{hi ? "इस सेशन के लिए सैंपल अलर्ट। पुश न भेज पाने पर जुड़े Telegram चैट पर संदेश जाएगा।" : "Sample alerts last for this session. If push fails, we’ll use your linked Telegram chat."}</p>
  </section>;
}
