-- One table for every take. Ids and audio keys stay as they were, so no recording moves.
INSERT INTO `takes` (`id`, `card_id`, `expected_text`, `audio_key`, `audio_type`, `recorded_by`, `duration_ms`, `created_at`, `score_status`, `score`, `transcript`, `words`, `error`, `scored_at`)
SELECT r.`id`, r.`card_id`, s.`expected_text`, r.`audio_key`, r.`audio_type`, r.`recorded_by`, r.`duration_ms`, r.`created_at`, s.`status`, s.`score`, s.`transcript`, s.`words`, s.`error`, s.`completed_at`
FROM `retries` r LEFT JOIN `retry_scores` s ON s.`retry_id` = r.`id`;
--> statement-breakpoint
INSERT INTO `takes` (`id`, `agenda_item_id`, `expected_text`, `audio_key`, `audio_type`, `recorded_by`, `duration_ms`, `created_at`, `score_status`, `score`, `transcript`, `words`, `error`, `scored_at`)
SELECT `id`, `agenda_item_id`, `expected_text`, `audio_key`, `audio_type`, `recorded_by`, `duration_ms`, `created_at`, `score_status`, `score`, `transcript`, `words`, `error`, `scored_at`
FROM `practice_takes`;
