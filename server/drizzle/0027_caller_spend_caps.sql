-- Migration: caller spending caps and daily totals (#469)
CREATE TABLE IF NOT EXISTS caller_spend_caps (
  id TEXT PRIMARY KEY,
  api_id TEXT NOT NULL REFERENCES apis(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  daily_cap_usdc TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT idx_caller_spend_caps_api_wallet UNIQUE (api_id, wallet_address)
);

CREATE TABLE IF NOT EXISTS caller_daily_spend (
  id TEXT PRIMARY KEY,
  api_id TEXT NOT NULL REFERENCES apis(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  date TEXT NOT NULL,
  total_usdc TEXT NOT NULL DEFAULT '0',
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT idx_caller_daily_spend_api_wallet_date UNIQUE (api_id, wallet_address, date)
);
