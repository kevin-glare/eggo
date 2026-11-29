-- Архив питомцев, покидающих живой сейв: в момент, когда сейв пользователя
-- заменяется другим питомцем (прощание → «Взять новое яйцо»), последний
-- известный сейв прежнего питомца копируется сюда. Таблица только растёт,
-- восстановление — вручную по save_json. Архив ведётся на случай ошибки
-- в логике ухода: питомцы не должны пропадать безвозвратно.
CREATE TABLE IF NOT EXISTS departed_pets (
  telegram_id INTEGER NOT NULL,
  pet_created_at INTEGER NOT NULL,
  save_json TEXT NOT NULL,
  archived_at INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, pet_created_at)
);
