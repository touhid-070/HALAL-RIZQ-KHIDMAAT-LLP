require("dotenv").config();
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { createPool, initializeDatabase } = require("../database/mysql");

const migrationKey = "sqlite_to_mysql_v1";
const defaultFees = [
  ["registration_fee", "Registration fee", 25000],
  ["per_product_fee", "Registration: fee per product", 800],
  ["renewal_fee", "Renewal fee", 20000],
  ["renewal_per_product_fee", "Renewal: fee per product", 500],
  ["audit_fee", "Audit fee (per auditor)", 2000],
  ["gst_percent", "GST percent", 18],
];

function mysqlDateTime(value) {
  const text = String(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})/);
  if (match) return `${match[1]} ${match[2]}`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Invalid SQLite datetime value: ${text}`);
  return parsed.toISOString().slice(0, 19).replace("T", " ");
}

async function migrate() {
  const sourcePath = process.env.SQLITE_SOURCE || process.env.DB_FILE || path.join(__dirname, "..", "database", "halal.db");
  const mysql = createPool();
  let sqlite;
  try {
    if (!fs.existsSync(sourcePath)) throw new Error(`SQLite source database not found: ${sourcePath}`);
    sqlite = new Database(sourcePath, { readonly: true, fileMustExist: true });
    await initializeDatabase(mysql);
    const tables = new Set(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name));
    for (const table of ["users", "applications", "certificates", "fees"])
      if (!tables.has(table)) throw new Error(`SQLite database is missing the required table: ${table}`);

    const users = sqlite.prepare("SELECT id,name,email,phone,password_hash,role,created_at FROM users").all();
    const appColumns = new Set(sqlite.prepare("PRAGMA table_info(applications)").all().map((row) => row.name));
    const plantAddress = appColumns.has("plant_address") ? "plant_address" : "'' AS plant_address";
    const applications = sqlite.prepare(`SELECT id,user_id,business_name,owner_name,phone,email,address,city,state,pincode,reg_number,${plantAddress},scheme,products,status,remarks,created_at,updated_at FROM applications`).all();
    const certificates = sqlite.prepare("SELECT id,sr_no,cert_no,application_id,issue_date,expiry_date,status,created_at FROM certificates").all();
    const fees = sqlite.prepare("SELECT `key`,label,amount FROM fees").all();

    const connection = await mysql.getConnection();
    try {
      await connection.beginTransaction();
      const [[migration]] = await connection.execute("SELECT migration_key FROM database_migrations WHERE migration_key=?", [migrationKey]);
      if (migration) throw new Error("SQLite data migration has already been completed for this MySQL database.");
      const [counts] = await connection.execute(`SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM applications) AS applications,
        (SELECT COUNT(*) FROM certificates) AS certificates`);
      if (counts[0].users || counts[0].applications || counts[0].certificates)
        throw new Error("Target MySQL tables already contain records; migration stopped to avoid overwriting data.");
      const [targetFees] = await connection.execute("SELECT `key`,label,amount FROM fees");
      const feesAreDefaults = targetFees.length === defaultFees.length
        && defaultFees.every(([key, label, amount]) => targetFees.some((fee) => fee.key === key && fee.label === label && Number(fee.amount) === amount));
      if (!feesAreDefaults)
        throw new Error("Target MySQL fees have been changed; migration stopped to avoid overwriting data.");

      for (const row of users)
        await connection.execute("INSERT INTO users (id,name,email,phone,password_hash,role,created_at) VALUES (?,?,?,?,?,?,?)",
          [row.id, row.name, row.email, row.phone, row.password_hash, row.role, mysqlDateTime(row.created_at)]);
      for (const row of applications)
        await connection.execute(`INSERT INTO applications
          (id,user_id,business_name,owner_name,phone,email,address,city,state,pincode,reg_number,plant_address,scheme,products,status,remarks,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [row.id, row.user_id, row.business_name, row.owner_name, row.phone, row.email, row.address, row.city, row.state, row.pincode,
            row.reg_number, row.plant_address, row.scheme, row.products, row.status, row.remarks, mysqlDateTime(row.created_at), mysqlDateTime(row.updated_at)]);
      for (const row of certificates)
        await connection.execute("INSERT INTO certificates (id,sr_no,cert_no,application_id,issue_date,expiry_date,status,created_at) VALUES (?,?,?,?,?,?,?,?)",
          [row.id, row.sr_no, row.cert_no, row.application_id, mysqlDateTime(row.issue_date), mysqlDateTime(row.expiry_date), row.status, mysqlDateTime(row.created_at)]);
      for (const fee of fees) {
        await connection.execute("UPDATE fees SET label=?,amount=? WHERE `key`=?", [fee.label, fee.amount, fee.key]);
        await connection.execute("INSERT IGNORE INTO fees (`key`,label,amount) VALUES (?,?,?)", [fee.key, fee.label, fee.amount]);
      }

      const nextSerial = certificates.reduce((max, certificate) => Math.max(max, certificate.sr_no), 0) + 1;
      await connection.execute("UPDATE certificate_sequence SET next_value=? WHERE id=1", [nextSerial]);
      await connection.execute("INSERT INTO database_migrations (migration_key) VALUES (?)", [migrationKey]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    console.log(`SQLite migration complete: ${users.length} users, ${applications.length} applications, ${certificates.length} certificates, ${fees.length} fee records.`);
  } finally {
    if (sqlite) sqlite.close();
    await mysql.end();
  }
}

migrate().catch((error) => {
  console.error("SQLite migration failed:", error.message);
  process.exitCode = 1;
});
