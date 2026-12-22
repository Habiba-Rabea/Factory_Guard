import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { ref, onValue, set, query, limitToLast, serverTimestamp } from "firebase/database";
import { auth, db } from "./firebase";
import {
  ZONE, DAYS, parseSchedule, isWorkAt, cairoParts, nextChange, segmentsFor, toMin,
} from "./schedule";
import { fmtClock, fmtHM, fmtLongDate, dayKey, dayLabel, dayWord, relAgo, fmtDur } from "./format";
import Icon from "./Icon";
import "./Dashboard.css";

const ONLINE_WINDOW_MS = 30000; // no telemetry for this long = device offline
const COMMAND_WAIT_MS = 8000; // how long to wait for the device to confirm a manual command
const ULTRA_LIMIT_CM = 100; // danger-zone distance, used when the device does not report its own limit
const ULTRA_MAX_CM = 400; // far end of the distance gauge
const EMPTY = {};

const ALERTS = {
  DOOR: { label: "فتح الباب أثناء التأمين", tone: "danger", icon: "doorOpen" },
  TILT: { label: "حركة غير طبيعية في الماكينة", tone: "warn", icon: "cog" },
  DOOR_AND_TILT: { label: "فتح الباب وحركة غير طبيعية", tone: "danger", icon: "doorOpen" },
  ULTRA: { label: "رصد اقتراب من المنطقة (ألتراسونيك)", tone: "warn", icon: "alert" },
  DOOR_AND_ULTRA: { label: "فتح الباب ورصد اقتراب", tone: "danger", icon: "doorOpen" },
  TILT_AND_ULTRA: { label: "تحريك الماكينة ورصد اقتراب", tone: "danger", icon: "cog" },
  ALL: { label: "اختراق كامل (باب + ماكينة + اقتراب)", tone: "danger", icon: "alert" },
};

const PRESETS = [
  { label: "الأحد – الخميس", days: [0, 1, 2, 3, 4] },
  { label: "السبت – الخميس", days: [0, 1, 2, 3, 4, 6] },
  { label: "كل الأيام", days: [0, 1, 2, 3, 4, 5, 6] },
];
const HOUR_TICKS = [0, 6, 12, 18, 24];
const DIST_TICKS = [0, 100, 200, 300, 400];

const dayPct = (min) => `${(min / 1440) * 100}%`;

function useValue(path) {
  const [val, setVal] = useState(undefined); // undefined = not loaded yet, null = no data
  useEffect(() => onValue(ref(db, path), (s) => setVal(s.exists() ? s.val() : null)), [path]);
  return val;
}

/* flame icon (inline, so Icon.jsx stays untouched) */
function FlameIcon({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
    </svg>
  );
}

function Kpi({ tone, icon, label, value, sub, stale, children }) {
  return (
    <div className={`kpi ${tone}${stale ? " stale" : ""}`}>
      <span className="kpi-icon"><Icon name={icon} /></span>
      <div>
        <span className="kpi-k">{label}</span>
        <span className="kpi-v">{value}{children}</span>
        {sub && <span className="kpi-s">{sub}</span>}
      </div>
    </div>
  );
}

/* ---------- Login ---------- */
function Login() {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await signInWithEmailAndPassword(auth, email, pass);
    } catch {
      setErr("الإيميل أو كلمة المرور غير صحيحة. راجع البيانات وحاول مرة أخرى.");
    }
    setBusy(false);
  };

  return (
    <div className="login" dir="rtl">
      <form onSubmit={submit} className="login-box">
        <div className="login-brand">
          <span className="mark"><Icon name="shield" /></span>
          <h1>Factory Guard</h1>
        </div>
        <p>سجّل الدخول لمتابعة حالة المصنع</p>
        <label>البريد الإلكتروني
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" />
        </label>
        <label>كلمة المرور
          <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} required dir="ltr" />
        </label>
        {err && <div className="notice err" role="alert"><Icon name="alert" size={18} />{err}</div>}
        <button className="btn primary" disabled={busy}>{busy ? "جاري الدخول..." : "تسجيل الدخول"}</button>
      </form>
    </div>
  );
}

/* ---------- Main ---------- */
function Panel({ user }) {
  const telemetry = useValue(`zones/${ZONE}/telemetry`);
  const rawSchedule = useValue(`zones/${ZONE}/schedule`);
  const serverUp = useValue(".info/connected") === true;
  const serverOffset = Number(useValue(".info/serverTimeOffset")) || 0;

  const [history, setHistory] = useState([]);
  const [now, setNow] = useState(() => new Date());
  const [edits, setEdits] = useState(null); // unsaved schedule changes; null = showing the saved schedule
  const [justSaved, setJustSaved] = useState(false);
  const [pending, setPending] = useState(null); // manual command sent, waiting for the device
  const [confirmOff, setConfirmOff] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const q = query(ref(db, `zones/${ZONE}/history`), limitToLast(50));
    return onValue(q, (s) => {
      const rows = [];
      // braces on purpose: a truthy return value would stop forEach after the first child
      s.forEach((c) => { rows.push({ id: c.key, ...c.val() }); });
      setHistory(rows.reverse());
    });
  }, []);

  const nowMs = now.getTime();
  const loaded = telemetry !== undefined;
  const t = telemetry ?? EMPTY;

  const sched = useMemo(() => parseSchedule(rawSchedule), [rawSchedule]);
  const draft = edits ?? sched;
  const draftSched = useMemo(() => parseSchedule({ ...draft, enabled: true }), [draft]);
  const dirty = edits !== null;

  const age = t.ts ? nowMs + serverOffset - t.ts : Infinity;
  const online = age < ONLINE_WINDOW_MS;
  const armed = !!t.armed;
  const alertKey = String(t.alert || "");
  const alert = ALERTS[alertKey];
  const doorOpen = t.door === "OPEN";
  const machineAlert = alertKey.includes("TILT") || alertKey === "ALL";
  const ultraAlert = !!t.ultra || alertKey.includes("ULTRA") || alertKey === "ALL";
  const rawDistance = t.distance ?? t.dist;
  const distance = Number(rawDistance);
  const hasDistance = rawDistance !== undefined && rawDistance !== null && Number.isFinite(distance);
  const limit = Number(t.ultraLimit) > 0 ? Number(t.ultraLimit) : ULTRA_LIMIT_CM;
  const rssi = t.rssi !== undefined && t.rssi !== null ? Number(t.rssi) : NaN;
  const bars = Number.isFinite(rssi) ? (rssi >= -60 ? 4 : rssi >= -70 ? 3 : rssi >= -80 ? 2 : 1) : null;

  const cp = cairoParts(now);
  const workNow = isWorkAt(sched, cp.day, cp.minute);
  const next = nextChange(sched, now);
  const waiting = pending !== null && armed !== pending.target && nowMs - pending.at < COMMAND_WAIT_MS;

  let hero;
  if (!loaded) {
    hero = { cls: "off", icon: "plug", title: "جاري الاتصال...", sub: "نقرأ آخر حالة من الجهاز." };
  } else if (!online) {
    hero = { cls: "off", icon: "wifiOff", title: "الجهاز غير متصل", sub: "لا توجد قراءات جديدة. تأكد من الكهرباء والواي فاي في المصنع." };
  } else if (alert) {
    hero = { cls: "alert", icon: "alert", title: alert.label, sub: `يحتاج مراجعة فورية. آخر قراءة ${relAgo(age / 1000)}.` };
  } else if (armed) {
    hero = { cls: "safe", icon: "shieldCheck", title: "المنطقة مؤمّنة", sub: "النظام يراقب الباب وحركة الماكينة والاقتراب." };
  } else if (sched.enabled && workNow) {
    hero = { cls: "standby", icon: "briefcase", title: "ساعات العمل", sub: "التأمين متوقف تلقائياً خلال ساعات العمل." };
  } else {
    hero = { cls: "standby", icon: "doorOpen", title: "التأمين متوقف", sub: "المنطقة غير مؤمّنة حالياً." };
  }

  // flame sensor: device sends telemetry.flame = true when a flame is detected
  const hasFlame = t.flame !== undefined && t.flame !== null;
  const flameOn = t.flame === true || t.flame === 1 || t.flame === "DETECTED";
  let flame;
  if (!hasFlame) {
    flame = { cls: "", tag: "غير متاح", state: "لا توجد قراءة", sub: "الجهاز لم يرسل حالة حساس اللهب بعد." };
  } else if (!online) {
    flame = { cls: "", tag: "غير متصل", state: "الجهاز غير متصل", sub: `آخر حالة معروفة: ${flameOn ? "تم رصد لهب" : "لا يوجد لهب"}.` };
  } else if (flameOn) {
    flame = { cls: "danger", tag: "تم رصد لهب", state: "تم رصد لهب!", sub: `تحقق من المنطقة فوراً. آخر قراءة ${relAgo(age / 1000)}.` };
  } else {
    flame = { cls: "safe", tag: "طبيعي", state: "لا يوجد لهب", sub: `الحساس يراقب المنطقة. آخر قراءة ${relAgo(age / 1000)}.` };
  }

  const sendCommand = async (target) => {
    setError("");
    setConfirmOff(false);
    setPending({ target, at: Date.now() });
    try {
      await set(ref(db, `zones/${ZONE}/command`), { armed: target, by: user.email, at: serverTimestamp() });
    } catch {
      setPending(null);
      setError("تعذّر إرسال الأمر إلى الجهاز. حاول مرة أخرى.");
    }
  };

  const edit = (patch) => { setEdits({ ...draft, ...patch }); setJustSaved(false); };
  const toggleDay = (i) =>
    edit({ days: draft.days.includes(i) ? draft.days.filter((d) => d !== i) : [...draft.days, i].sort((a, b) => a - b) });

  const startMin = toMin(draft.start);
  const endMin = toMin(draft.end);
  const badWindow = !(startMin >= 0 && endMin >= 0) || startMin === endMin;
  const overnight = !badWindow && startMin > endMin;

  const saveSchedule = async () => {
    setError("");
    try {
      await set(ref(db, `zones/${ZONE}/schedule`), {
        days: draft.days, start: draft.start, end: draft.end, enabled: draft.days.length > 0,
      });
      setEdits(null);
      setJustSaved(true);
    } catch {
      setError("تعذّر حفظ الجدول. حاول مرة أخرى.");
    }
  };

  const stopSchedule = async () => {
    setError("");
    try {
      await set(ref(db, `zones/${ZONE}/schedule`), { days: sched.days, start: sched.start, end: sched.end, enabled: false });
      setJustSaved(false);
    } catch {
      setError("تعذّر إيقاف الجدول. حاول مرة أخرى.");
    }
  };

  const logGroups = useMemo(() => {
    const groups = new Map();
    for (const h of history) {
      const key = Number.isFinite(h.ts) ? dayKey(h.ts) : "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(h);
    }
    return [...groups];
  }, [history]);

  return (
    <div className="app" dir="rtl">
      <header className="top">
        <div className="brand">
          <span className="mark"><Icon name="shield" /></span>
          <b>Factory Guard</b>
          <span className="zone">المنطقة الأولى</span>
        </div>
        <div className="top-end">
          <div className="clock">
            <b>{fmtClock(now)}</b>
            <small>{fmtLongDate(now)}</small>
          </div>
          <span className={`pill ${serverUp ? "ok" : "bad"}`}><i />{serverUp ? "السيرفر متصل" : "السيرفر منقطع"}</span>
          <button className="btn ghost" onClick={() => signOut(auth)} title={user.email}>
            <Icon name="logout" size={18} />تسجيل الخروج
          </button>
        </div>
      </header>

      <main className="main">
        <section className={`hero ${hero.cls}`} aria-live="polite">
          <div className="plate"><Icon name={hero.icon} size={44} /></div>
          <div className="hero-text">
            <h1>{hero.title}</h1>
            <p>{hero.sub}</p>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            <div className="next">
              {next ? (
                <>
                  <span>{next.toWork ? "بداية العمل (إيقاف التأمين)" : "بداية التأمين"}</span>
                  <strong>{fmtHM(next.at)}</strong>
                  <small>{dayWord(next.at, nowMs, DAYS)} · بعد {fmtDur((next.at.getTime() - nowMs) / 60000)}</small>
                </>
              ) : (
                <>
                  <span>الجدول التلقائي</span>
                  <strong>غير مفعّل</strong>
                  <small>التأمين يتحكم فيه يدوياً</small>
                </>
              )}
            </div>
            {online && (confirmOff ? (
              <div className="confirm">
                إيقاف التأمين الآن؟
                <button className="btn danger" onClick={() => sendCommand(false)}>تأكيد</button>
                <button className="btn ghost" onClick={() => setConfirmOff(false)}>إلغاء</button>
              </div>
            ) : (
              <button
                className={`btn ${armed ? "ghost danger" : "primary"}`}
                disabled={waiting}
                onClick={() => (armed ? setConfirmOff(true) : sendCommand(true))}
              >
                {waiting ? "جاري التنفيذ..." : armed ? "إيقاف التأمين يدوياً" : "تفعيل التأمين يدوياً"}
              </button>
            ))}
          </div>
        </section>

        {!serverUp && (
          <div className="notice warn" role="status">
            <Icon name="wifiOff" size={18} />الاتصال بالسيرفر منقطع، وقد لا تكون القراءات محدّثة.
          </div>
        )}
        {error && <div className="notice err" role="alert"><Icon name="alert" size={18} />{error}</div>}

        <section className="kpis">
          <Kpi
            tone={doorOpen && armed ? "danger" : "safe"} icon={doorOpen ? "doorOpen" : "door"} stale={!online}
            label="الباب" value={doorOpen ? (armed ? "مفتوح" : "مفتوح (وقت عمل)") : "مغلق"}
          />
          <Kpi
            tone={machineAlert ? "danger" : "safe"} icon="cog" stale={!online}
            label="الماكينة" value={machineAlert ? "حركة غير طبيعية" : "مستقرة"}
          />
          <Kpi
            tone={ultraAlert && armed ? "danger" : "safe"} icon="alert" stale={!online}
            label="الحركة (ألتراسونيك)" value={ultraAlert ? (armed ? "رصد اقتراب" : "حركة (وقت عمل)") : "آمن"}
            sub={hasDistance ? `المسافة ${Math.round(distance)} سم` : undefined}
          />
          <Kpi
            tone={online ? "safe" : "danger"} icon={online ? "wifi" : "wifiOff"}
            label="الجهاز" value={online ? "متصل" : "غير متصل"}
            sub={t.ts ? `آخر قراءة ${relAgo(age / 1000)}` : "لا توجد قراءات"}
          >
            {online && bars !== null && (
              <span className="signal" aria-label="قوة الإشارة">
                {[1, 2, 3, 4].map((n) => <i key={n} className={n <= bars ? "on" : ""} style={{ height: n * 4 }} />)}
              </span>
            )}
          </Kpi>
        </section>

        {hasDistance && (
          <section className="card">
            <div className="card-head">
              <h2>حساس المسافة</h2>
              <span className={`tag${ultraAlert ? " on" : ""}`}>{ultraAlert ? "داخل نطاق التنبيه" : "خارج نطاق التنبيه"}</span>
            </div>
            <div className={`us ${ultraAlert ? "danger" : "safe"}`}>
              <div className="us-read">
                <div className="us-num">{Math.round(distance)}<small>سم</small></div>
                <div className="us-state">{ultraAlert ? "رصد اقتراب" : "لا يوجد اقتراب"}</div>
                <div className="us-sub">حد التنبيه: {limit} سم</div>
              </div>
              <div className="us-gauge">
                <div className="us-axis">
                  {DIST_TICKS.map((d) => <b key={d} style={{ left: `${(d / ULTRA_MAX_CM) * 100}%` }}>{d}</b>)}
                </div>
                <div className="us-track">
                  <div className="us-zone" style={{ width: `${Math.min(limit / ULTRA_MAX_CM, 1) * 100}%` }} />
                  <div className="now" style={{ left: `${Math.min(Math.max(distance, 0) / ULTRA_MAX_CM, 1) * 100}%` }} />
                </div>
                <div className="board-legend">
                  <span><i className="sw zone" />نطاق التنبيه</span>
                  <span><i className="sw nowk" />القراءة الحالية</span>
                </div>
              </div>
            </div>
          </section>
        )}

        <section className={`card${flame.cls === "danger" ? " flame-on" : ""}`} aria-live="polite">
          <div className="card-head">
            <h2>حساس اللهب</h2>
            <span className={`tag${flame.cls === "danger" ? " bad" : ""}`}>{flame.tag}</span>
          </div>
          <div className={`fl ${flame.cls}`}>
            <div className="fl-plate"><FlameIcon /></div>
            <div>
              <div className="fl-state">{flame.state}</div>
              <p className="fl-sub">{flame.sub}</p>
            </div>
          </div>
        </section>

        <div className="cols">
          <section className="card">
            <div className="card-head">
              <h2>مواعيد العمل</h2>
              <span className={`tag${sched.enabled ? " on" : ""}`}>{sched.enabled ? "الجدول مفعّل" : "غير مفعّل"}</span>
            </div>
            <p className="hint">
              اختر أيام وساعات العمل ثم احفظ. التأمين يتوقف في ساعات العمل ويتفعّل خارجها، بتوقيت القاهرة.
            </p>

            <div className="board" aria-label="الجدول الأسبوعي">
              <div className="board-axis">
                <span />
                <div>{HOUR_TICKS.map((h) => <b key={h} style={{ left: dayPct(h * 60) }}>{String(h).padStart(2, "0")}</b>)}</div>
              </div>
              {DAYS.map((name, day) => {
                const today = day === cp.day;
                return (
                  <div key={name} className={`board-row${today ? " today" : ""}`}>
                    <span className="board-day">{name}</span>
                    <div className="bar">
                      {segmentsFor(draftSched, day).map(([from, to]) => (
                        <div key={from} className="seg" style={{ left: dayPct(from), width: dayPct(to - from) }} />
                      ))}
                      {today && <div className="now" style={{ left: dayPct(cp.minute) }} />}
                    </div>
                  </div>
                );
              })}
              <div className="board-legend">
                <span><i className="sw armed" />مؤمّنة</span>
                <span><i className="sw work" />ساعات العمل (التأمين متوقف)</span>
                <span><i className="sw nowk" />الآن</span>
              </div>
            </div>

            <div className="editor">
              <div className="field">
                <span className="label">أيام العمل</span>
                <div className="days" role="group" aria-label="أيام العمل">
                  {DAYS.map((d, i) => (
                    <button key={d} type="button" className={`day${draft.days.includes(i) ? " on" : ""}`}
                      aria-pressed={draft.days.includes(i)} onClick={() => toggleDay(i)}>{d}</button>
                  ))}
                </div>
                <div className="presets">
                  {PRESETS.map((p) => (
                    <button key={p.label} type="button" className="link" onClick={() => edit({ days: p.days })}>{p.label}</button>
                  ))}
                </div>
              </div>

              <div className="times">
                <label>بداية العمل
                  <input type="time" value={draft.start} onChange={(e) => edit({ start: e.target.value })} />
                </label>
                <label>نهاية العمل
                  <input type="time" value={draft.end} onChange={(e) => edit({ end: e.target.value })} />
                </label>
              </div>

              {badWindow && <p className="note bad">وقت البداية والنهاية لازم يكونوا مختلفين.</p>}
              {overnight && <p className="note">الدوام بيعدّي منتصف الليل وينتهي في اليوم التالي.</p>}

              <div className="actions">
                <button className="btn primary" onClick={saveSchedule} disabled={badWindow || (!dirty && sched.enabled)}>
                  {sched.enabled ? "حفظ المواعيد" : "تفعيل وحفظ الجدول التلقائي"}
                </button>
                {dirty && <button className="btn ghost" onClick={() => setEdits(null)}>تراجع</button>}
                {sched.enabled && !dirty && <button className="btn ghost" onClick={stopSchedule}>إيقاف الجدول</button>}
                {justSaved && !dirty && (
                  <span className="notice ok" role="status"><Icon name="check" size={18} />تم الحفظ</span>
                )}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>سجل التنبيهات</h2>
              <span className="tag">{history.length}</span>
            </div>
            {history.length === 0 ? (
              <p className="empty">لا توجد تنبيهات مسجلة. أي حدث يرصده الجهاز سيظهر هنا.</p>
            ) : (
              <div className="log">
                {logGroups.map(([key, rows]) => (
                  <div key={key || "unknown"} className="log-group">
                    <h3>{key ? dayLabel(key, nowMs) : "وقت غير معروف"}</h3>
                    <ul>
                      {rows.map((h) => {
                        const a = ALERTS[h.alert];
                        return (
                          <li key={h.id}>
                            <span className={`log-icon ${a ? a.tone : ""}`}><Icon name={a ? a.icon : "alert"} size={20} /></span>
                            <div>
                              <b>{a ? a.label : "حدث"}</b>
                              {Number.isFinite(h.ts) && <small>{relAgo((nowMs + serverOffset - h.ts) / 1000)}</small>}
                            </div>
                            <time>{Number.isFinite(h.ts) ? fmtHM(h.ts) : "—"}</time>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

export default function Dashboard() {
  const [user, setUser] = useState(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  if (user === undefined) return <div className="load" dir="rtl">جاري التحميل...</div>;
  return user ? <Panel user={user} /> : <Login />;
}