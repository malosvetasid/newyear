/* Связь экрана и телефонов. Маленький MQTT-клиент поверх WebSocket.
   Подключаемся сразу к нескольким публичным серверам и шлём во все:
   если один недоступен, игра этого не заметит. Повторы отсекает сама игра. */
const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://test.mosquitto.org:8081/mqtt"];

function makeNet({ listen, send, onMessage, onStatus }) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  const packet = (type, body) => {
    const len = []; let n = body.length;
    do { let d = n % 128; n = n >> 7; if (n) d |= 128; len.push(d); } while (n);
    const out = new Uint8Array(1 + len.length + body.length);
    out[0] = type; out.set(len, 1); out.set(body, 1 + len.length);
    return out;
  };
  const links = BROKERS.map(url => ({ url, ws: null, up: false, seen: 0, wait: 1000, timer: 0 }));
  const status = () => onStatus && onStatus(links.filter(l => l.up).length);

  function open(l) {
    clearTimeout(l.timer);
    let ws, buf = new Uint8Array(0);
    try { ws = new WebSocket(l.url, "mqtt"); } catch { return; }
    l.ws = ws; l.seen = Date.now(); ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(packet(0x10, [...str("MQTT"), 4, 2, 0, 60, ...str("ny" + Math.random().toString(36).slice(2, 14))]));
    ws.onmessage = e => {
      l.seen = Date.now();
      const add = new Uint8Array(e.data), all = new Uint8Array(buf.length + add.length);
      all.set(buf); all.set(add, buf.length); buf = all;
      for (;;) {
        let len = 0, mul = 1, i = 1, ok = false;
        while (i < buf.length && i < 5) { const d = buf[i++]; len += (d & 127) * mul; mul *= 128; if (!(d & 128)) { ok = true; break; } }
        if (!ok || buf.length < i + len) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type === 2) {
          if (body[1] !== 0) { ws.close(); return; }
          ws.send(packet(0x82, [0, 1, ...str(listen), 0]));
        } else if (type === 9) { l.up = true; l.wait = 1000; status(); }
        else if (type === 3) {
          let msg; const t = (body[0] << 8) + body[1];
          try { msg = JSON.parse(dec.decode(body.slice(2 + t))); } catch { continue; }
          onMessage(msg);
        }
      }
    };
    ws.onclose = () => {
      if (l.ws !== ws) return;
      l.up = false; l.ws = null; status();
      l.timer = setTimeout(() => open(l), l.wait); l.wait = Math.min(l.wait * 1.7, 12000);
    };
  }
  const drop = l => { const ws = l.ws; l.ws = null; l.up = false; if (ws) ws.close(); status(); open(l); };
  links.forEach(open);
  setInterval(() => links.forEach(l => {
    if (!l.ws) return;
    if (l.up) l.ws.send(packet(0xC0, []));
    if (Date.now() - l.seen > 35000) drop(l);
  }), 15000);
  /* телефон разблокировали: соединение могло умереть молча */
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) links.forEach(l => { if (!l.up || Date.now() - l.seen > 20000) { l.wait = 1000; drop(l); } });
  });
  return { send(msg) {
    const p = packet(0x30, [...str(send), ...enc.encode(JSON.stringify(msg))]);
    links.forEach(l => { if (l.up && l.ws.readyState === 1) l.ws.send(p); });
  } };
}
const topicOf = (room, side) => `ny100k1/${room}/${side}`;
let wake; /* не даём экрану погаснуть */
async function keepAwake() { try { wake = await navigator.wakeLock.request("screen"); } catch {} }
document.addEventListener("visibilitychange", () => { if (!document.hidden && wake) keepAwake(); });
