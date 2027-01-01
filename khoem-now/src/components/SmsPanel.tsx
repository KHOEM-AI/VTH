import { useState } from "react";

/** SMS by phone number. The message opens in the phone's own SMS app, so it works
 *  with every mobile network and needs no server. Saved numbers stay on this device only. */

type Contact = { name: string; phone: string };

const KEY = "vth-sms-contacts";
const CHAT_URL = "https://vth-chat.khoemaikhoemai.workers.dev/";

function loadContacts(): Contact[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((c) => c && typeof c.phone === "string") : [];
  } catch {
    return [];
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
  const [contacts, setContacts] = useState<Contact[]>(loadContacts);

  const number = cleanPhone(phone);
  // present only inside the Android app
  const app = (window as any).VTHApp;
  const smsHref = number ? `sms:${number}${message ? `?body=${encodeURIComponent(message)}` : ""}` : undefined;

  function store(next: Contact[]) {
    setContacts(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage blocked: the list lasts until the page is closed */
    }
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

  return (
    <section className="section-block sms-panel">
      <div className="section-title">
        <div><span className="eyebrow">SMS · ALL NETWORKS</span><h2>ផ្ញើសារ SMS</h2></div>
      </div>

      <label className="sms-field">
        <span>លេខទូរសព្ទ · Phone number</span>
        <input type="tel" inputMode="tel" autoComplete="tel" value={phone} placeholder="012 345 678"
          onChange={(e) => setPhone(e.target.value)} />
      </label>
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
        {phone && !number ? "លេខមិនត្រឹមត្រូវ។" : app?.sendSms ? "ផ្ញើ និងហៅចេញពីកម្មវិធីនេះ។ ថ្លៃគិតតាមស៊ីមរបស់អ្នក។" : "បើកកម្មវិធីសាររបស់ទូរសព្ទ រួចចុច Send។ ថ្លៃ SMS គិតតាមស៊ីមរបស់អ្នក។"}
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
    </section>
  );
}
