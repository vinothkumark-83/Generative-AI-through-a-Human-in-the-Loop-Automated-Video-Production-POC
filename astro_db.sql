CREATE DATABASE IF NOT EXISTS astro_video_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE astro_video_db;

-- 1. Daily planetary positions snapshot (Nethaiya data kooda compare panna)
CREATE TABLE planet_snapshots (
    id INT AUTO_INCREMENT PRIMARY KEY,
    snapshot_date DATE NOT NULL,
    planet_name VARCHAR(50) NOT NULL,
    rasi_tamil VARCHAR(50) NOT NULL,
    rasi_english VARCHAR(50) NOT NULL,
    nakshatra VARCHAR(50),
    degree DECIMAL(6,2),
    is_retrograde BOOLEAN DEFAULT FALSE,
    UNIQUE KEY unique_date_planet (snapshot_date, planet_name)
);

-- 2. Detected Planet Changes (Graha Peyarchi Log)
CREATE TABLE planetary_transits (
    id INT AUTO_INCREMENT PRIMARY KEY,
    transit_date DATE NOT NULL,
    planet_name VARCHAR(50) NOT NULL,
    from_rasi VARCHAR(50) NOT NULL,
    to_rasi VARCHAR(50) NOT NULL,
    change_type ENUM('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY') NOT NULL,
    is_processed BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Video Generation Queue (15-min & Shorts)
CREATE TABLE video_jobs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    transit_id INT,
    video_format ENUM('LONG_15M', 'SHORTS_1M') NOT NULL,
    target_rasi VARCHAR(100) NULL,
    title VARCHAR(255),
    status ENUM('PENDING', 'SCRIPT_DONE', 'AUDIO_DONE', 'RENDERING', 'COMPLETED', 'PUBLISHED', 'FAILED') DEFAULT 'PENDING',
    output_path VARCHAR(500),
    script_approved BOOLEAN NOT NULL DEFAULT FALSE,
    approved_at DATETIME NULL,
    youtube_description TEXT NULL,
    youtube_tags VARCHAR(500) NULL,
    youtube_privacy ENUM('private', 'unlisted', 'public') NOT NULL DEFAULT 'private',
    youtube_publish_at DATETIME NULL,
    youtube_video_id VARCHAR(64) NULL,
    youtube_url VARCHAR(255) NULL,
    published_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (transit_id) REFERENCES planetary_transits(id) ON DELETE SET NULL
);

-- 4. OAuth Tokens (e.g. YouTube Data API v3)
CREATE TABLE IF NOT EXISTS oauth_tokens (
    provider VARCHAR(50) PRIMARY KEY,
    refresh_token TEXT NOT NULL,
    access_token TEXT NULL,
    expiry_date BIGINT NULL,
    channel_title VARCHAR(255) NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);