# Следующая проверка layout: endpoint и условия

18 ноября 2026. План записан до повторной серии. **Серия выполнена 19 ноября:**
[все шесть пар и условия](LAYOUT_COMPARISON.md), [полный JSON](layout-comparison-result.json).
Ниже сохранён исходный протокол; его снимок до запуска лежит в frozen artifacts.
Механизм уже виден в [диагностике](LAYOUT_INSPECTION.md); теперь проверяем наблюдение ответа на действие.

## Основное наблюдение

Browser Event Timing: максимум `duration` среди наблюдённых pointerdown / pointerup / click,
принадлежащих одному нажатию кнопки и одному ненулевому `interactionId`.
Это latency выбранной lab interaction до следующего rendering update в определении браузерного API,
а не page-lifecycle/field INP, не точное время физических пикселей и не время окончания всей работы страницы.

Источник — PerformanceObserver, зарегистрированный до ввода, `type: event`, `durationThreshold: 16`.
Сохраняем сырые startTime, duration, processingStart/End, interactionId и соответствие кнопке.
Связь с trusted input подтверждаем типом события и совпадением Event.timeStamp с startTime (допуск 1 ms).
Учитываем только одно уникальное interactionId; hover events с ID 0 не входят в основной показатель.

API выдаёт duration с гранулярностью 8 ms; быстрые события могут не попасть в наблюдение.
Если подходящих entries нет, сохраняем основной результат как unavailable/thresholded,
не записываем 0 или точное «меньше 16 ms» без дополнительного подтверждения источника.
Если значения есть, сохраняем максимум наблюдённых событий, не пытаемся восстановить полный список событий.
React actualDuration и bracket effect остаются отдельными вспомогательными метриками.

Основание определения и ограничений: [Event Timing Working Draft, 13 ноября 2026](https://www.w3.org/TR/2026/WD-event-timing-20261113/).

## Пилот получения endpoint — выполнен, в серию не входит

По одной странице interleaved/batched, Chrome 157.0.8103.79, CPU 4×,
production profiling build, без tracing. После mount нажали кнопку, дождались completed и 500 ms
доставки observer. Observer поддерживается, reported losses/overflow/hidden — нет.
Для каждого нажатия получены pointerdown/up/click с одним ID; результаты 120 / 96 ms.
Карточки после действия совпали. Ошибок страницы нет.

Это подтверждает получение endpoint, **не стабильный выигрыш 24 ms**.
Серия ниже иначе отделяет действие от startup и hover; пилот из неё исключён заранее.
[Полный JSON пилота](layout-endpoint-pilot.json), локальный однократный скрипт —
`artifacts/layout-endpoint/inspect.mjs`. Его повторный запуск перезаписывает локальные artifacts.

## Минимальная повторная серия — исходный протокол, выполнен

1. Один неизменный production profiling artifact для обоих вариантов, 120 карточек, viewport 1280×800,
   DPR 1, CPU 4×, cache disabled / service worker bypass, без запрошенного сетевого throttling.
   Записать Chrome/Node/OS, hash JS и source snapshot до первого прогона.
2. Шесть пар, порядок чередуется: I/B, B/I, I/B, B/I, I/B, B/I.
   Каждая страница — отдельный свежий browser process; один первый trusted click, без warmup-исключений.
3. До нажатия дождаться hydration mount callback и fonts.ready, затем двух rAF и 1000 ms.
   Навести pointer на кнопку, выждать 250 ms, нажать один раз. Не выбирать момент по текущей скорости.
4. Основные timings без tracing и CPU sampling; диагностические traces на слайде остаются отдельными.
   После completed дать observer 500 ms на доставку. Для каждой страницы сохранить весь результат,
   содержимое и размеры всех карточек, app marks, trusted input и Event Timing.
5. Invalid: неподдерживаемый источник, reported loss, overflow, скрытая страница, page error,
   неоднозначный/недоверенный input, не завершённая работа или несовпадающий итог.
   Отсутствующий thresholded endpoint — missing observation, а не автоматически медленный/невалидный run.
   Не удалять и не заменять неудачный прогон выгодным повтором; неполную серию не объявлять успешной.
6. Показать все шесть пар и B−I differences для наблюдённых значений, число missing/invalid и условия.
   Не смешивать отдельные события одного жеста как независимые повторы.
   Если во всех шести сопоставимых парах difference ниже нуля — только локальное directional observation.
   Иначе результат mixed/inconclusive. При missing/invalid итог всей серии inconclusive,
   при нарушении эквивалентности — comparison invalid.
   Это не статистический population claim, не overhead guarantee и не CI budget.

План ограничен этой проверкой. Не создавать новую систему отчётов и не менять код воркшопа.
После серии — обновить график и объяснение на слайде `mini-layout`, включая отрицательный или смешанный результат.
