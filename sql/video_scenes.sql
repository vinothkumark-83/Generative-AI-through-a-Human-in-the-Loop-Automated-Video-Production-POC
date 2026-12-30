CREATE TABLE IF NOT EXISTS video_scenes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  scene_number INT NOT NULL,
  rasi_name VARCHAR(100) NOT NULL,
  tamil_script TEXT NOT NULL,
  audio_path VARCHAR(500) NULL DEFAULT NULL,
  duration_seconds DECIMAL(6, 2) NULL DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_video_scenes_job_id (job_id),
  UNIQUE KEY uq_video_scenes_job_scene (job_id, scene_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
