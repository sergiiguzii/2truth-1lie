// Обмін станом у реальному часі через публічні MQTT-брокери (WebSocket).
// Кожне повідомлення йде через усі брокери одразу: впаде один, гра триває.
// Дані шифруються ключем із посилання (частина після #), брокер бачить лише шум.
/* global mqtt */
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
const test = local && new URLSearchParams(location.search).get('b');
const BROKERS = test ? test.split(',').map((url) => ({ url })) : [
  { url: 'wss://broker.emqx.io:8084/mqtt' },
  { url: 'wss://broker.hivemq.com:8884/mqtt' },
  { url: 'wss://test.mosquitto.org:8081/mqtt' },
  // Порт 443: для мереж, де нестандартні порти закриті (робочий Wi-Fi тощо).
  { url: 'wss://demo.tbmq.io:443/mqtt', opts: { username: 'demo' } },
  // MQTT 3.1.1 не має терміну зберігання, тож тут нічого не лишаємо на сервері.
  { url: 'wss://public.cloud.shiftr.io:443', v4: true, opts: { username: 'public', password: 'public' } },
];
const TTL = 12 * 3600;
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = (s) => crypto.subtle.digest('SHA-256', enc.encode(s));

export async function connect(code, { onMessage, onStatus }) {
  const base = 't2l1/' + [...new Uint8Array(await sha('topic:' + code))].slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', await sha('key:' + code), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const up = () => clients.filter((c) => c.connected).length;

  const clients = BROKERS.map(({ url, v4, opts }) => {
    const c = mqtt.connect(url, {
      protocolVersion: v4 ? 4 : 5, clean: true, keepalive: 25, reconnectPeriod: 3000, connectTimeout: 10000,
      clientId: 't2l1_' + crypto.randomUUID().slice(0, 18),
      ...opts,
    });
    c.v4 = v4;
    c.on('connect', () => c.subscribe(base + '/#', { qos: 1 }, () => onStatus(up(), true)));
    c.on('close', () => onStatus(up(), false));
    c.on('error', () => {});
    c.on('message', async (topic, buf) => {
      try {
        const u = new Uint8Array(buf);
        const t = topic.slice(base.length + 1);
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: u.slice(0, 12), additionalData: enc.encode(t) }, key, u.slice(12));
        onMessage(t, JSON.parse(dec.decode(plain)));
      } catch { /* чуже або пошкоджене повідомлення */ }
    });
    return c;
  });

  return {
    up,
    async send(t, obj, retain) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: enc.encode(t) }, key, enc.encode(JSON.stringify(obj))));
      const buf = new Uint8Array(12 + ct.length);
      buf.set(iv); buf.set(ct, 12);
      for (const c of clients) {
        if (!c.connected) continue; // після перепідключення стан надсилається заново
        c.publish(base + '/' + t, mqtt.Buffer ? mqtt.Buffer.from(buf) : buf, {
          qos: retain ? 1 : 0, retain: !!retain && !c.v4,
          properties: retain && !c.v4 ? { messageExpiryInterval: TTL } : undefined,
        }, () => {});
      }
    },
    // Після сну телефона сокети часто мертві, хоч і виглядають живими.
    revive(force) { for (const c of clients) if (force || !c.connected) c.reconnect(); },
  };
}
