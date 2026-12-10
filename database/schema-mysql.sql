CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(120) NOT NULL,
  email         VARCHAR(190) NOT NULL UNIQUE,
  phone         VARCHAR(30) NOT NULL DEFAULT '',
  password_hash VARCHAR(100) NOT NULL,
  role          ENUM('user','admin') NOT NULL DEFAULT 'user',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS applications (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id       INT UNSIGNED NOT NULL,
  business_name VARCHAR(200) NOT NULL,
  owner_name    VARCHAR(120) NOT NULL,
  phone         VARCHAR(30) NOT NULL,
  email         VARCHAR(190) NOT NULL,
  address       TEXT NOT NULL,
  city          VARCHAR(100) NOT NULL,
  state         VARCHAR(100) NOT NULL,
  pincode       VARCHAR(12) NOT NULL,
  reg_number    VARCHAR(60) NOT NULL DEFAULT '',
  plant_address VARCHAR(500) NOT NULL DEFAULT '',
  scheme        VARCHAR(100) NOT NULL,
  products      TEXT NOT NULL,
  status        ENUM('pending','under_review','approved','rejected') NOT NULL DEFAULT 'pending',
  remarks       VARCHAR(500) NOT NULL DEFAULT '',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_app_user (user_id),
  INDEX idx_app_status (status),
  CONSTRAINT fk_app_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS certificates (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sr_no          INT UNSIGNED NOT NULL UNIQUE,
  cert_no        VARCHAR(30) NOT NULL UNIQUE,
  application_id INT UNSIGNED NOT NULL UNIQUE,
  issue_date     DATETIME NOT NULL,
  expiry_date    DATETIME NOT NULL,
  status         ENUM('active','revoked') NOT NULL DEFAULT 'active',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_certificate_application FOREIGN KEY (application_id) REFERENCES applications(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS certificate_sequence (
  id         TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  next_value INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO certificate_sequence (id,next_value) VALUES (1,1);

CREATE TABLE IF NOT EXISTS database_migrations (
  migration_key VARCHAR(100) NOT NULL PRIMARY KEY,
  completed_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fees (
  `key`  VARCHAR(50) NOT NULL PRIMARY KEY,
  label  VARCHAR(120) NOT NULL,
  amount DECIMAL(12,2) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO fees (`key`,label,amount) VALUES
  ('registration_fee','Registration fee',25000),
  ('per_product_fee','Registration: fee per product',800),
  ('renewal_fee','Renewal fee',20000),
  ('renewal_per_product_fee','Renewal: fee per product',500),
  ('audit_fee','Audit fee (per auditor)',2000),
  ('gst_percent','GST percent',18);
