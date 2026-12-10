const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

function createPool() {
  const required = ["MYSQL_HOST", "MYSQL_DATABASE", "MYSQL_USER", "MYSQL_PASSWORD"];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) throw new Error(`Missing required MySQL environment variables: ${missing.join(", ")}`);
  const host = process.env.MYSQL_HOST;
  const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(host.toLowerCase());

  return mysql.createPool({
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    allowPublicKeyRetrieval: isLoopback,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: "utf8mb4",
    dateStrings: true,
    decimalNumbers: true,
  });
}

async function initializeDatabase(pool) {
  const schema = fs.readFileSync(path.join(__dirname, "schema-mysql.sql"), "utf8");
  const connection = await pool.getConnection();
  try {
    for (const statement of schema.split(";").map((part) => part.trim()).filter(Boolean))
      await connection.query(statement);
  } finally {
    connection.release();
  }
}

module.exports = { createPool, initializeDatabase };
