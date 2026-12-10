require("dotenv").config();
const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { buildCertificatePdf, qrPng } = require("./certificate");
const { createPool, initializeDatabase } = require("./database/mysql");

const PORT = process.env.PORT || 3000;
const SECRET = process.env.AUTH_SECRET || "dev-secret-change-me";
const SCHEMES = ["Product Manufacturer", "Food Premises (Restaurant / Caterer)", "Outlet / Hotel", "Abattoir / Slaughterhouse"];
let db;

const all = async (sql, values = []) => (await db.execute(sql, values))[0];
const one = async (sql, values = []) => (await all(sql, values))[0];
const run = async (sql, values = []) => (await db.execute(sql, values))[0];

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.use(async (req, _res, next) => {
  if (!req.cookies.session) return next();
  let claims;
  try {
    claims = jwt.verify(req.cookies.session, SECRET);
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return next();
    return next(error);
  }
  try {
    req.user = await one("SELECT id,name,email,phone,role FROM users WHERE id=?", [claims.uid]);
    next();
  } catch (error) {
    next(error);
  }
});

const needLogin = (req, res, next) => (req.user ? next() : res.status(401).json({ error: "Please log in first." }));
const needAdmin = (req, res, next) => (req.user?.role === "admin" ? next() : res.status(404).json({ error: "Not found" }));
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
const str = (v, max = 300) => String(v ?? "").trim().slice(0, max);

function setSession(res, uid) {
  res.cookie("session", jwt.sign({ uid }, SECRET, { expiresIn: "7d" }), {
    httpOnly: true, sameSite: "lax", maxAge: 7 * 864e5, secure: process.env.NODE_ENV === "production",
  });
}

// ---------- Auth ----------
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { error: "Too many attempts. Try again in 15 minutes." } });

app.post("/api/auth/register", loginLimit, wrap(async (req, res) => {
  const name = str(req.body.name, 120), email = str(req.body.email, 190).toLowerCase(), phone = str(req.body.phone, 30), pw = String(req.body.password || "");
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw badRequest("Enter your name and a valid email.");
  if (pw.length < 8) throw badRequest("Password must be at least 8 characters.");
  if (await one("SELECT 1 FROM users WHERE email=?", [email])) throw badRequest("This email is already registered. Log in instead.");
  const result = await run("INSERT INTO users (name,email,phone,password_hash) VALUES (?,?,?,?)", [name, email, phone, bcrypt.hashSync(pw, 10)]);
  setSession(res, result.insertId);
  res.json({ ok: true });
}));

app.post("/api/auth/login", loginLimit, wrap(async (req, res) => {
  const u = await one("SELECT * FROM users WHERE email=?", [str(req.body.email, 190).toLowerCase()]);
  if (!u || !bcrypt.compareSync(String(req.body.password || ""), u.password_hash)) throw badRequest("Email or password is incorrect.");
  setSession(res, u.id);
  res.json({ ok: true, role: u.role });
}));

app.post("/api/auth/logout", (_req, res) => { res.clearCookie("session"); res.json({ ok: true }); });
app.get("/api/auth/me", (req, res) => res.json({ user: req.user || null }));

// ---------- Fees (public) ----------
app.get("/api/fees", wrap(async (_req, res) => {
  const order = ["registration_fee", "per_product_fee", "renewal_fee", "renewal_per_product_fee", "audit_fee", "gst_percent"];
  const rows = (await all("SELECT `key`,label,amount FROM fees")).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const out = {};
  for (const f of rows) out[f.key] = { label: f.label, amount: f.amount };
  res.json(out);
}));

// ---------- Applications (logged-in users) ----------
app.post("/api/applications", needLogin, wrap(async (req, res) => {
  const b = req.body, d = {
    business_name: str(b.business_name, 200), owner_name: str(b.owner_name, 120), phone: str(b.phone, 30), email: str(b.email, 190),
    address: str(b.address, 500), city: str(b.city, 100), state: str(b.state, 100), pincode: str(b.pincode, 12),
    reg_number: str(b.reg_number, 60), plant_address: str(b.plant_address, 500), scheme: str(b.scheme, 100), products: str(b.products, 1000),
  };
  for (const [k, v] of Object.entries(d)) if (!v && k !== "reg_number" && k !== "plant_address") throw badRequest("Please fill every required field.");
  if (!SCHEMES.includes(d.scheme)) throw badRequest("Choose a valid certification scheme.");
  const result = await run(`INSERT INTO applications (user_id,business_name,owner_name,phone,email,address,city,state,pincode,reg_number,plant_address,scheme,products)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [req.user.id, d.business_name, d.owner_name, d.phone, d.email, d.address, d.city, d.state, d.pincode, d.reg_number, d.plant_address, d.scheme, d.products]);
  res.json({ ok: true, id: result.insertId });
}));

app.get("/api/applications/mine", needLogin, wrap(async (req, res) => {
  res.json(await all(`SELECT a.id,a.business_name,a.scheme,a.status,a.remarks,a.created_at,c.cert_no,c.status AS cert_status,c.expiry_date
    FROM applications a LEFT JOIN certificates c ON c.application_id=a.id WHERE a.user_id=? ORDER BY a.id DESC`, [req.user.id]));
}));

// ---------- Public: track and verify ----------
const certStatus = (c) => (c.status === "revoked" ? "revoked" : new Date(c.expiry_date) < new Date() ? "expired" : "valid");
const CERT_SQL = `SELECT c.sr_no,c.cert_no,c.issue_date,c.expiry_date,c.status,a.business_name,a.address,a.plant_address,a.city,a.state,a.pincode,a.scheme,a.products
  FROM certificates c JOIN applications a ON a.id=c.application_id`;

app.get("/api/track", wrap(async (req, res) => {
  const q = str(req.query.q, 40).toUpperCase();
  const row = /^\d+$/.test(q)
    ? await one("SELECT cert_no FROM certificates WHERE sr_no=?", [Number(q)])
    : await one("SELECT cert_no FROM certificates WHERE cert_no=?", [q]);
  row ? res.json(row) : res.status(404).json({ error: `No certificate found for "${q}". Check the number and try again.` });
}));

app.get("/api/certificates/:certNo", wrap(async (req, res) => {
  const c = await one(CERT_SQL + " WHERE c.cert_no=?", [req.params.certNo.toUpperCase()]);
  if (!c) return res.status(404).json({ error: "Certificate not found" });
  res.json({ ...c, validity: certStatus(c) });
}));

app.get("/api/certificates/:certNo/qr", async (req, res, next) => {
  try {
    res.type("png").send(await qrPng(req.params.certNo.toUpperCase()));
  } catch (error) {
    next(error);
  }
});

app.get("/api/certificates/:certNo/pdf", wrap(async (req, res) => {
  const c = await one(CERT_SQL + " WHERE c.cert_no=?", [req.params.certNo.toUpperCase()]);
  if (!c) return res.status(404).send("Certificate not found");
  const bytes = await buildCertificatePdf(c);
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${c.cert_no}.pdf"` });
  res.send(Buffer.from(bytes));
}));

// ---------- Admin (company only) ----------
app.get("/api/admin/applications", needAdmin, wrap(async (_req, res) => {
  res.json(await all(`SELECT a.*,u.email AS account_email,c.cert_no,c.sr_no,c.status AS cert_status,c.expiry_date
    FROM applications a JOIN users u ON u.id=a.user_id LEFT JOIN certificates c ON c.application_id=a.id ORDER BY a.id DESC`));
}));

async function approve(id, years, remarks) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [application] = await connection.execute("SELECT id FROM applications WHERE id=? FOR UPDATE", [id]);
    if (!application.length) throw badRequest("Application not found.");
    const [existing] = await connection.execute("SELECT 1 FROM certificates WHERE application_id=?", [id]);
    if (existing.length) throw badRequest("A certificate was already issued.");
    const [sequence] = await connection.execute("SELECT next_value FROM certificate_sequence WHERE id=1 FOR UPDATE");
    const sr = sequence[0].next_value;
    await connection.execute("UPDATE certificate_sequence SET next_value=next_value+1 WHERE id=1");
    const issue = new Date(), exp = new Date(issue);
    exp.setFullYear(exp.getFullYear() + years); exp.setDate(exp.getDate() - 1);
    const certNo = `HRK-${issue.getFullYear()}-${String(sr).padStart(5, "0")}`;
    await connection.execute("INSERT INTO certificates (sr_no,cert_no,application_id,issue_date,expiry_date) VALUES (?,?,?,?,?)",
      [sr, certNo, id, issue.toISOString().slice(0, 19).replace("T", " "), exp.toISOString().slice(0, 19).replace("T", " ")]);
    await connection.execute("UPDATE applications SET status='approved',remarks=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [remarks, id]);
    await connection.commit();
    return certNo;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

app.post("/api/admin/applications/:id/approve", needAdmin, wrap(async (req, res) => {
  const years = Math.min(5, Math.max(1, parseInt(req.body.years, 10) || 1));
  res.json({ ok: true, cert_no: await approve(Number(req.params.id), years, str(req.body.remarks, 500)) });
}));

app.post("/api/admin/applications/:id/:action(reject|review)", needAdmin, wrap(async (req, res) => {
  const status = req.params.action === "reject" ? "rejected" : "under_review";
  const id = Number(req.params.id);
  const r = await run("UPDATE applications SET status=?,remarks=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status!='approved'",
    [status, str(req.body.remarks, 500), id]);
  if (!r.affectedRows && !await one("SELECT 1 FROM applications WHERE id=? AND status!='approved'", [id]))
    throw badRequest("Could not update this application.");
  res.json({ ok: true });
}));

app.post("/api/admin/certificates/:certNo/:action(revoke|reinstate)", needAdmin, wrap(async (req, res) => {
  const certNo = req.params.certNo.toUpperCase();
  const r = await run("UPDATE certificates SET status=? WHERE cert_no=?",
    [req.params.action === "revoke" ? "revoked" : "active", certNo]);
  if (!r.affectedRows && !await one("SELECT 1 FROM certificates WHERE cert_no=?", [certNo]))
    throw badRequest("Certificate not found.");
  res.json({ ok: true });
}));

app.put("/api/admin/fees", needAdmin, wrap(async (req, res) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    for (const [k, v] of Object.entries(req.body)) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw badRequest("Fees must be positive numbers.");
      await connection.execute("UPDATE fees SET amount=? WHERE `key`=?", [n, k]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ ok: true });
}));

// ---------- Pages ----------
app.get("/admin", (req, res) => req.user?.role === "admin" ? res.sendFile(path.join(__dirname, "private/admin.html")) : res.status(404).sendFile(path.join(__dirname, "public/404.html")));
app.get("/admin/admin.js", needAdmin, (_req, res) => res.sendFile(path.join(__dirname, "private/admin.js")));
app.get("/verify/:certNo", (_req, res) => res.sendFile(path.join(__dirname, "public/verify.html")));
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));
app.use((_req, res) => res.status(404).sendFile(path.join(__dirname, "public/404.html")));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(error.status || 500).json({ error: error.status ? error.message : "Internal server error" });
});

async function start() {
  db = createPool();
  await initializeDatabase(db);
  if (!await one("SELECT 1 FROM users WHERE role='admin'")) {
    const email = (process.env.ADMIN_EMAIL || "admin@halalrizq.in").toLowerCase();
    const pass = process.env.ADMIN_PASSWORD || "ChangeThisPassword123";
    await run("INSERT IGNORE INTO users (name,email,password_hash,role) VALUES (?,?,?, 'admin')",
      ["Administrator", email, bcrypt.hashSync(pass, 10)]);
    console.log("Admin account ready:", email);
  }
  app.listen(PORT, () => console.log(`Halal Rizq Khidmaat portal running at http://localhost:${PORT}`));
}

start().catch(async (error) => {
  console.error("Could not start the application:", error);
  if (db) await db.end();
  process.exitCode = 1;
});
