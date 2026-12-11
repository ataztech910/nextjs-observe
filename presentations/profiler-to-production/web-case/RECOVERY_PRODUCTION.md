# Hydration recovery в production client

18 ноября 2026. Следующий шаг после [development-диагностики](RECOVERY_INSPECTION.md).
Одна диагностическая страница match и одна mismatch, без увеличения каталога, тяжёлой работы и замедления сети/CPU.

## Проверка

Тот же `RecoveryCase` собирается отдельно с `NODE_ENV=production` и минификацией.
Оба режима загружают один и тот же клиентский файл, SHA-256:
`fd0d6c0b504b56f7110ae462dc34ba354e8a7ce5c6475bf7e5dba9cc4aba0e05`.
React 19.3.0, Chrome 157.0.8103.79, headless 1280×800/DPR 1.
Страницы последовательно открыты в отдельных browser contexts одного browser process; cache отключён,
service workers bypassed. Сетевое и CPU throttling не запрошены. Это две диагностики, не benchmark-серия.

На сервере число 7. В match клиент получает 7, в mismatch — 8.
Это контролируемое расхождение; случайное поведение компонента из Next.js-воркшопа здесь не измеряется.
Нет StrictMode и Suspense-границы. SSR-рендерер остался прежним, проверяем именно production client recovery.

Browser observer сохраняет ссылки на серверные DOM-узлы до исполнения модуля.
После effect сравниваем их с текущими; сортировку проверяем уже после окончания записи trace.

## Результат

| Наблюдение | Match 7/7 | Mismatch 7/8 |
| --- | --- | --- |
| Recoverable error | Нет | Один, production React error `#418` |
| Заголовок, текст посетителей, кнопка, список и первый товар | Исходные узлы сохранены | Проверенные исходные узлы заменены |
| Контейнер root и внешний элемент | Сохранены | Сохранены |
| Сортировка после подключения | Работает | Работает |
| Необработанные page errors | Нет | Нет; recoverable error сохранён отдельно |

**Механизм восстановления подтвердился и в production client.** Оба результата проверены assertions;
сохранены фактический component stack, React message и DOM identity observations.

## Что есть в trace

Отдельные `match-trace.json` и `mismatch-trace.json` содержат browser timeline и user timing marks:

- `recovery:client-entry` — вход в тело клиентского модуля после статических импортов.
- `recovery:hydrateRoot-return` — возврат из вызова API, не окончание hydration.
- `recovery:recoverable-error` — вызов обработчика recoverable error, только в mismatch.
- `recovery:effect` — effect компонента; не точный интервал CPU hydration и не момент paint.

Наличие всех app marks проверено в соответствующем trace. В обоих есть `v8.evaluateModule`
для production client. Это позволяет найти путь обычного подключения и путь с зарегистрированным recovery.
Каждую задачу timeline нельзя автоматически назвать hydration; обычный и повторный render
ещё не разделены точными границами измерения.

Время вход → effect в отдельных записях отличается, но из двух последовательно записанных страниц
нельзя заключить скорость исправления, оценить разброс или пользовательский выигрыш.
Ввод во время восстановления не проверялся. Утверждения о дорогой hydration или заметном замедлении нет.

## Материалы и запуск

- [Machine-readable результат](recovery-production-result.json) — сохранён в Git вместе с этим текстом.
- [Chrome Performance: match](figures/recovery-production-match.png).
- [Chrome Performance: mismatch](figures/recovery-production-mismatch.png).
- Оригинальные traces, app screenshots и однократный `inspect.mjs` — локальная игнорируемая
  папка `artifacts/recovery-production/`. Повторный запуск скрипта перезапишет эти файлы.

Открыть при запущенном `node server.mjs`:

- http://127.0.0.1:4350/recovery?build=production&mode=match
- http://127.0.0.1:4350/recovery?build=production&mode=mismatch

Скриншоты сняты в настоящей Chrome Performance panel после импорта сохранённых traces;
это не нарисованные flame charts. Их нельзя читать как сопоставимые before/after timings.
Теоретический слайд «Visible ≠ interactive» не изменялся: это отдельная диагностическая заготовка.

## Решение перед следующим шагом

Кандидат даёт конкретный механизм для объяснения, но центральный performance-кейс пока не принят.
Не увеличиваем список искусственно и не запускаем большую серию ради эффектной цифры.
Следующее решение с Андреем — использовать этот материал как короткое объяснение hydration recovery
либо продолжать расследование только при наличии реального пользовательского симптома.
