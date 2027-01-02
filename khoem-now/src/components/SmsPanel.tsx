import { useEffect, useState } from "react";

/** Calls and SMS by phone number. Inside the Android app both happen there (SIM choice,
 *  contacts, send status); in a browser the phone's own apps open. Data stays on this device. */

type Contact = { name: string; phone: string };
type Log = { phone: string; text: string; state: string; at: number };

const KEY = "vth-sms-contacts";
const LOG_KEY = "vth-sms-log";
const CHAT_URL = "https://vth-chat.khoemaikhoemai.workers.dev/";

function load<T>(key: string): T[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(list) ? list.filter((c) => c && typeof c.phone === "string") : [];
  } catch {
    return [];
  }
}

function keep(key: string, list: unknown[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage blocked: the list lasts until the page is closed */
  }
}

/** Keeps digits and a leading "+". Returns "" when it cannot be a phone number. */
function cleanPhone(value: string) {
  const trimmed = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 3 || digits.length > 15) return "";
  return (trimmed.startsWith("+") ? "+" : "") + digits;
}

export default function SmsPanel() {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [contacts, setContacts] = useState<Contact[]>(() => load<Contact>(KEY));
  const [logs, setLogs] = useState<Log[]>(() => load<Log>(LOG_KEY));

  // present only inside the Android app
  const app = (window as any).VTHApp;
  const number = cleanPhone(phone);
  const smsHref = number ? `sms:${number}${message ? `?body=${encodeURIComponent(message)}` : ""}` : undefined;

  useEffect(() => {
    const w = window as any;
    const add = (p: string, text: string, state: string) =>
      setLogs((old) => {
        const next = [{ phone: p, text, state, at: Date.now() }, ...old].slice(0, 30);
        keep(LOG_KEY, next);
        return next;
      });
    w.vthContact = (n: string, p: string) => { setPhone(p); setName(n); };
    w.vthCalled = (p: string) => add(p, "", "បានហៅ");
    w.vthSms = (p: string, text: string, ok: boolean) => add(p, text, ok ? "✔ ផ្ញើចេញហើយ" : "✘ ផ្ញើមិនបាន");
    return () => { delete w.vthContact; delete w.vthCalled; delete w.vthSms; };
  }, []);

  function store(next: Contact[]) {
    setContacts(next);
    keep(KEY, next);
  }

  function save() {
    if (!number) return;
    store([{ name: name.trim() || number, phone: number }, ...contacts.filter((c) => c.phone !== number)]);
    setName("");
  }

  function remove(contact: Contact) {
    if (!window.confirm(`លុប "${contact.name}" ចេញពីបញ្ជី?`)) return;
    store(contacts.filter((c) => c.phone !== contact.phone));
  }

  function backup() {
    const text = contacts.map((c) => `${c.name},${c.phone}`).join("\n");
    if (app?.shareText) app.shareText(text);
    else setMessage(text);
  }

  function restore() {
    const found = message.split("\n").map((line) => {
      const at = line.lastIndexOf(",");
      return { name: line.slice(0, at).trim(), phone: at < 0 ? "" : cleanPhone(line.slice(at + 1)) };
    }).filter((c) => c.phone);
    if (!found.length) { window.alert("បិទភ្ជាប់បញ្ជីក្នុងប្រអប់សារសិន (ឈ្មោះ,លេខ)"); return; }
    store([...found, ...contacts.filter((c) => !found.some((f) => f.phone === c.phone))]);
    setMessage("");
  }

  return (
    <section className="section-block sms-panel">
      <div className="section-title">
        <div><span className="eyebrow">PHONE · SMS</span><h2>ខល និង SMS</h2></div>
      </div>

      <label className="sms-field">
        <span>លេខទូរសព្ទ · Phone number</span>
        <input type="tel" inputMode="tel" autoComplete="tel" value={phone} placeholder="012 345 678"
          onChange={(e) => setPhone(e.target.value)} />
      </label>

      <div className="sms-pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "+", "0"].map((k) => (
          <button type="button" className="sms-button" key={k} onClick={() => setPhone((p) => p + k)}>{k}</button>
        ))}
        <button type="button" className="sms-button" aria-label="Delete digit" onClick={() => setPhone((p) => p.slice(0, -1))}>⌫</button>
      </div>
      {app?.pickContact && (
        <button type="button" className="sms-button sms-wide" onClick={() => app.pickContact()}>រើសពីទំនាក់ទំនង</button>
      )}

      <label className="sms-field">
        <span>សារ · Message</span>
        <textarea rows={3} value={message} placeholder="សរសេរសារនៅទីនេះ…" onChange={(e) => setMessage(e.target.value)} />
      </label>

      <div className="sms-actions">
        <a className="sms-button sms-button--main" href={smsHref} aria-disabled={!number}
          onClick={(e) => { if (app?.sendSms && number) { e.preventDefault(); app.sendSms(number, message); } }}>ផ្ញើ SMS</a>
        <a className="sms-button" href={number ? `tel:${number}` : undefined} aria-disabled={!number}
          onClick={(e) => { if (app?.callPhone && number) { e.preventDefault(); app.callPhone(number); } }}>ហៅទូរសព្ទ</a>
        <button type="button" className="sms-button" onClick={() => setMessage(`សូមចូលមកឆាតជាមួយខ្ញុំ៖ ${CHAT_URL}`)}>អញ្ជើញមកឆាត</button>
      </div>
      <p className="sms-note">
        {phone && !number ? "លេខមិនត្រឹមត្រូវ។" : "ថ្លៃខល និង SMS គិតតាមស៊ីមរបស់អ្នក។"}
      </p>

      <div className="sms-save">
        <input value={name} placeholder="ឈ្មោះ · Name" aria-label="Contact name" onChange={(e) => setName(e.target.value)} />
        <button type="button" className="sms-button" onClick={save} disabled={!number}>រក្សាទុកលេខ</button>
      </div>

      {contacts.length > 0 && (
        <ul className="sms-contacts">
          {contacts.map((c) => (
            <li key={c.phone}>
              <button type="button" className="sms-contact" onClick={() => setPhone(c.phone)}>
                <strong>{c.name}</strong><small>{c.phone}</small>
              </button>
              <button type="button" className="sms-remove" onClick={() => remove(c)} aria-label={`Delete ${c.name}`}>✕</button>
            </li>
          ))}
        </ul>
      )}

      <div className="sms-actions sms-backup">
        <button type="button" className="sms-button" onClick={backup} disabled={!contacts.length}>បម្រុងបញ្ជីលេខ</button>
        <button type="button" className="sms-button" onClick={restore}>ដាក់បញ្ជីវិញ</button>
      </div>

      {logs.length > 0 && (
        <ul className="sms-contacts">
          {logs.map((l) => (
            <li key={l.at}>
              <button type="button" className="sms-contact" onClick={() => { setPhone(l.phone); if (l.text) setMessage(l.text); }}>
                <strong>{contacts.find((c) => c.phone === l.phone)?.name || l.phone}{l.text ? ` · ${l.text}` : ""}</strong>
                <small>{l.state} {new Date(l.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="sms-links">
        <a className="sms-button" href={`${CHAT_URL}backup.html`}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18a5 5 0 01-1-9.9A6 6 0 0118 9a4.5 4.5 0 010 9M12 12v9M8.500 15.500L12 12l3.500 3.500" /></svg>
          Backup Center
        </a>
        <a className="sms-button" href={`${CHAT_URL}reset.html`}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M16 7l3 3" /></svg>
          លេខកូដសង្គ្រោះ
        </a>
      </div>
    </section>
  );
}
