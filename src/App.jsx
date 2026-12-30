import { useCallback, useEffect, useState } from "react";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "reminders", label: "Reminders" },
  { id: "memories", label: "Memories" },
  { id: "entities", label: "Entities & Mind" },
];

const TOKEN_STORAGE_KEY = "alice_dashboard_token";

function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

async function apiJson(url, options = {}) {
  const token = getStoredToken();
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function formatIst(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
    hour12: true,
  }).format(new Date(value));
}

export default function App() {
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState(null);
  const [authLocked, setAuthLocked] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [hasToken, setHasToken] = useState(() => Boolean(getStoredToken()));

  const [overview, setOverview] = useState({
    counts: {},
    coreStory: "",
    coreStoryUpdatedAt: null,
    recentMessages: [],
  });
  const [reminders, setReminders] = useState([]);
  const [reminderStatus, setReminderStatus] = useState("pending");
  const [newReminder, setNewReminder] = useState({
    title: "",
    due_at: "",
    importance: 3,
  });

  const [memories, setMemories] = useState([]);
  const [memoryStatus, setMemoryStatus] = useState("active");
  const [memoryQuery, setMemoryQuery] = useState("");

  const [entities, setEntities] = useState([]);
  const [mindRules, setMindRules] = useState([]);

  const fetchDashboardData = useCallback(async () => {
    const [ov, rem, mem, ent, mind] = await Promise.all([
      apiJson("/api/dashboard/overview"),
      apiJson(`/api/dashboard/reminders?status=${encodeURIComponent(reminderStatus)}`),
      apiJson(
        `/api/dashboard/memories?status=${encodeURIComponent(memoryStatus)}&q=${encodeURIComponent(memoryQuery)}`,
      ),
      apiJson("/api/dashboard/entities"),
      apiJson("/api/dashboard/mind"),
    ]);
    return { ov, rem, mem, ent, mind };
  }, [reminderStatus, memoryStatus, memoryQuery]);

  const applyDashboardData = useCallback(({ ov, rem, mem, ent, mind }) => {
    setOverview(ov);
    setReminders(rem.items || []);
    setMemories(mem.items || []);
    setEntities(ent.items || []);
    setMindRules(mind.items || []);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setBanner(null);
    try {
      const data = await fetchDashboardData();
      applyDashboardData(data);
      setAuthLocked(false);
    } catch (err) {
      if (err.status === 401) {
        setAuthLocked(true);
      }
      setBanner({ type: "error", text: err.message });
    } finally {
      setLoading(false);
    }
  }, [fetchDashboardData, applyDashboardData]);

  useEffect(() => {
    let active = true;
    fetchDashboardData()
      .then((data) => {
        if (!active) return;
        applyDashboardData(data);
        setAuthLocked(false);
        setBanner(null);
      })
      .catch((err) => {
        if (!active) return;
        if (err.status === 401) {
          setAuthLocked(true);
        }
        setBanner({ type: "error", text: err.message });
      });
    return () => {
      active = false;
    };
  }, [fetchDashboardData, applyDashboardData]);

  function handleUnlock(e) {
    e.preventDefault();
    const trimmed = tokenInput.trim();
    if (!trimmed) return;
    localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
    setHasToken(true);
    setTokenInput("");
    loadAll();
  }

  function handleLock() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setHasToken(false);
    loadAll();
  }

  async function handleRunReminderCheck() {
    setLoading(true);
    try {
      const res = await apiJson("/api/reminders/run", { method: "POST" });
      setBanner({
        type: "info",
        text: `Reminder check complete: checked ${res.checked}, sent ${res.sent} alert(s).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
      setLoading(false);
    }
  }

  async function handleCreateReminder(e) {
    e.preventDefault();
    if (!newReminder.title.trim() || !newReminder.due_at) return;
    try {
      const isoWithIst = `${newReminder.due_at}:00+05:30`;
      await apiJson("/api/dashboard/reminders", {
        method: "POST",
        body: JSON.stringify({
          title: newReminder.title.trim(),
          due_at: isoWithIst,
          importance: Number(newReminder.importance),
        }),
      });
      setNewReminder({ title: "", due_at: "", importance: 3 });
      setBanner({ type: "info", text: "Reminder scheduled." });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  }

  async function handleReminderStatus(id, status) {
    try {
      await apiJson(`/api/dashboard/reminders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  }

  async function handleMemoryUpdate(id, patch) {
    try {
      await apiJson(`/api/dashboard/memories/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  }

  async function handleMindToggle(id, active) {
    try {
      await apiJson(`/api/dashboard/mind/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ active }),
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  }

  const counts = overview.counts || {};

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">A</div>
          <div>
            <h1>Alice — Assistant Console</h1>
            <p>WhatsApp Cloud API · Groq Dual-Model · Neon Postgres</p>
          </div>
        </div>
        <div className="actions">
          <button
            className="btn btn-primary"
            onClick={handleRunReminderCheck}
            disabled={loading || authLocked}
          >
            Run Reminder Check
          </button>
          <button className="btn" onClick={loadAll} disabled={loading}>
            {loading ? "Syncing..." : "Refresh"}
          </button>
          {hasToken && (
            <button className="btn" onClick={handleLock}>
              Lock
            </button>
          )}
        </div>
      </header>

      {authLocked ? (
        <form className="card toolbar" style={{ marginTop: 18 }} onSubmit={handleUnlock}>
          <input
            className="input"
            type="password"
            placeholder="Enter DASHBOARD_TOKEN to unlock..."
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            required
          />
          <button className="btn btn-primary" type="submit">
            Unlock Console
          </button>
          {banner && <span className="row-sub">{banner.text}</span>}
        </form>
      ) : (
        <>

      <nav className="tabs" aria-label="Dashboard sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? "active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {banner && <div className={`banner ${banner.type}`}>{banner.text}</div>}

      {tab === "overview" && (
        <>
          <section className="stats-grid">
            <div className="stat-card">
              <div className="stat-label">Pending Reminders</div>
              <div className="stat-value">{counts.reminders_pending ?? 0}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Active Memories</div>
              <div className="stat-value">{counts.memories ?? 0}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Tracked Entities</div>
              <div className="stat-value">{counts.entities ?? 0}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Logged Messages</div>
              <div className="stat-value">{counts.messages ?? 0}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Active Mind Rules</div>
              <div className="stat-value">{counts.bot_mind_active ?? 0}</div>
            </div>
          </section>

          <section className="two-col">
            <div className="card">
              <h2 className="card-title">
                <span>Core Story Digest</span>
                <span className="badge">
                  {overview.coreStoryUpdatedAt
                    ? formatIst(overview.coreStoryUpdatedAt)
                    : "Not built yet"}
                </span>
              </h2>
              <div className="story-box">
                {overview.coreStory ||
                  "Core story is empty. Send /digest on WhatsApp after chatting to build a compact history digest."}
              </div>
            </div>

            <div className="card">
              <h2 className="card-title">
                <span>Recent WhatsApp Feed</span>
                <span className="badge">{overview.recentMessages?.length || 0} msgs</span>
              </h2>
              <div className="chat-feed">
                {(overview.recentMessages || []).length === 0 ? (
                  <p className="row-sub">No messages logged yet.</p>
                ) : (
                  overview.recentMessages.map((m) => (
                    <div key={m.id} className={`chat-item ${m.role}`}>
                      <div className="chat-meta">
                        <strong>{m.role === "assistant" ? "Alice" : "You"}</strong>
                        <span>{formatIst(m.created_at)}</span>
                      </div>
                      <div className="chat-body">{m.content}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </>
      )}

      {tab === "reminders" && (
        <section>
          <form className="card toolbar" onSubmit={handleCreateReminder}>
            <input
              className="input"
              placeholder="Reminder title (e.g. Call vendor)"
              value={newReminder.title}
              onChange={(e) =>
                setNewReminder((prev) => ({ ...prev, title: e.target.value }))
              }
              required
            />
            <input
              className="input"
              type="datetime-local"
              value={newReminder.due_at}
              onChange={(e) =>
                setNewReminder((prev) => ({ ...prev, due_at: e.target.value }))
              }
              required
            />
            <select
              className="select"
              value={newReminder.importance}
              onChange={(e) =>
                setNewReminder((prev) => ({ ...prev, importance: e.target.value }))
              }
            >
              <option value={1}>P1 (Low)</option>
              <option value={2}>P2</option>
              <option value={3}>P3 (Normal)</option>
              <option value={4}>P4 (High)</option>
              <option value={5}>P5 (Critical)</option>
            </select>
            <button className="btn btn-primary" type="submit">
              Add Reminder
            </button>

            <select
              className="select"
              style={{ marginLeft: "auto" }}
              value={reminderStatus}
              onChange={(e) => setReminderStatus(e.target.value)}
            >
              <option value="pending">Pending</option>
              <option value="done">Done</option>
              <option value="cancelled">Cancelled</option>
              <option value="all">All</option>
            </select>
          </form>

          <div className="list">
            {reminders.length === 0 ? (
              <div className="card row-sub">No reminders in this view.</div>
            ) : (
              reminders.map((r) => (
                <div key={r.id} className="row-card">
                  <div className="row-main">
                    <div className="row-title">
                      #{r.id} · {r.title}
                    </div>
                    <div className="row-sub">Due: {formatIst(r.due_at)} IST</div>
                    <div className="badges">
                      <span
                        className={`badge ${
                          r.status === "pending" ? "warn" : "accent"
                        }`}
                      >
                        {r.status}
                      </span>
                      <span className="badge">P{r.importance}</span>
                      {(r.sent_stages || []).map((st) => (
                        <span key={st} className="badge accent">
                          sent: {st}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="row-actions">
                    {r.status === "pending" ? (
                      <>
                        <button
                          className="btn btn-sm"
                          onClick={() => handleReminderStatus(r.id, "done")}
                        >
                          Done
                        </button>
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => handleReminderStatus(r.id, "cancelled")}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn btn-sm"
                        onClick={() => handleReminderStatus(r.id, "pending")}
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {tab === "memories" && (
        <section>
          <div className="toolbar">
            <input
              className="input"
              placeholder="Search memories (FTS + trigram)..."
              value={memoryQuery}
              onChange={(e) => setMemoryQuery(e.target.value)}
            />
            <select
              className="select"
              value={memoryStatus}
              onChange={(e) => setMemoryStatus(e.target.value)}
            >
              <option value="active">Active</option>
              <option value="resolved">Resolved</option>
              <option value="superseded">Superseded</option>
              <option value="archived">Archived</option>
              <option value="all">All</option>
            </select>
          </div>

          <div className="list">
            {memories.length === 0 ? (
              <div className="card row-sub">No matching memories found.</div>
            ) : (
              memories.map((m) => (
                <div key={m.id} className="row-card">
                  <div className="row-main">
                    <div className="row-title">
                      #{m.id} {m.pinned ? "★ " : ""}
                      {m.gist}
                    </div>
                    {m.detail && <div className="row-sub">{m.detail}</div>}
                    <div className="badges">
                      <span className="badge accent">{m.scope}</span>
                      <span className="badge">P{m.importance}</span>
                      <span className="badge">{m.status}</span>
                      {m.happened_on && (
                        <span className="badge mono">{m.happened_on}</span>
                      )}
                      {(m.tags || []).map((tag) => (
                        <span key={tag} className="badge">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="row-actions">
                    <button
                      className="btn btn-sm"
                      onClick={() => handleMemoryUpdate(m.id, { pinned: !m.pinned })}
                    >
                      {m.pinned ? "Unpin" : "Pin"}
                    </button>
                    {m.status === "active" && (
                      <button
                        className="btn btn-sm"
                        onClick={() =>
                          handleMemoryUpdate(m.id, { status: "resolved" })
                        }
                      >
                        Resolve
                      </button>
                    )}
                    {m.status !== "archived" && (
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() =>
                          handleMemoryUpdate(m.id, { status: "archived" })
                        }
                      >
                        Archive
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {tab === "entities" && (
        <section className="two-col">
          <div className="card">
            <h2 className="card-title">
              <span>Entities</span>
              <span className="badge">{entities.length}</span>
            </h2>
            <div className="list">
              {entities.length === 0 ? (
                <p className="row-sub">No entities recorded yet.</p>
              ) : (
                entities.map((e) => (
                  <div key={e.id} className="row-card">
                    <div className="row-main">
                      <div className="row-title">
                        {e.name} <span className="badge">{e.type}</span>
                      </div>
                      <div className="row-sub">
                        {e.gist || "No gist"} · {e.active_memories} active memory(ies)
                      </div>
                      {e.aliases?.length > 0 && (
                        <div className="badges">
                          {e.aliases.map((a) => (
                            <span key={a} className="badge">
                              {a}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="card">
            <h2 className="card-title">
              <span>Bot Mind Rules</span>
              <span className="badge">{mindRules.length}</span>
            </h2>
            <div className="list">
              {mindRules.length === 0 ? (
                <p className="row-sub">No self-notes yet.</p>
              ) : (
                mindRules.map((rule) => (
                  <div key={rule.id} className="row-card">
                    <div className="row-main">
                      <div className="row-title">
                        <span className="badge accent">{rule.kind}</span> #{rule.id}
                      </div>
                      <div className="chat-body">{rule.note}</div>
                      {rule.reason && (
                        <div className="row-sub" style={{ marginTop: 4 }}>
                          Reason: {rule.reason}
                        </div>
                      )}
                    </div>
                    <div className="row-actions">
                      <button
                        className="btn btn-sm"
                        onClick={() => handleMindToggle(rule.id, !rule.active)}
                      >
                        {rule.active ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
