# Layout: шесть запланированных пар выполнены

19 ноября 2026. [Исходный протокол](LAYOUT_COMPARISON_PLAN.md) записан 18 ноября,
до acquisition. Его снимок и hash сохранены перед первым прогоном.

**Итог:** во всех шести локальных парах batched дал меньший наблюдённый Event Timing interaction maximum.
Медианы по шести нажатиям: **88 → 64 ms**; медиана парных разниц B−I: **−24 ms**.
Пропусков endpoint — 0, invalid runs — 0. Конечный результат всех 120 карточек совпал.
Это локальное directional observation по заранее заданному правилу, не population claim или полевой INP.

| Пара | Порядок | Interleaved, ms | Batched, ms | B−I, ms |
| --- | --- | ---: | ---: | ---: |
| 1 | I/B | 88 | 64 | −24 |
| 2 | B/I | 88 | 64 | −24 |
| 3 | I/B | 80 | 64 | −16 |
| 4 | B/I | 80 | 64 | −16 |
| 5 | I/B | 176 | 64 | −112 |
| 6 | B/I | 88 | 64 | −24 |

Все пары сохранены, включая 176 ms. Не было warmup-исключений, выборочных повторов или замены точек.
Причину повышенного значения 176 ms этот запуск не изолирует; весь разрыв нельзя приписывать layout CPU.

## Что именно измерили

Максимум наблюдённых `duration` среди pointerdown/pointerup/click одного ненулевого `interactionId`,
сопоставленных с trusted input на кнопке по типу события и timestamp (допуск 1 ms).
Observer зарегистрирован до input: `type: event`, `durationThreshold: 16`.

Источник: [Event Timing Working Draft, 13 ноября 2026](https://www.w3.org/TR/2026/WD-event-timing-20261113/).
Duration имеет гранулярность 8 ms. Она относится к обновлению rendering после обработки события
в определении API, а не точному моменту физических пикселей или всей работе страницы.
Проверка конечного DOM подтверждает правильность, но не устанавливает точное время presentation карточек.
Это более близкое к ожиданию пользователя наблюдение, чем render/effect time, с названными границами.

**Для доклада:** «После изменения порядка операций наблюдённый отклик стал меньше во всех шести
локальных парах; медианы 88 и 64 ms. Результат работы сохранён».
Не говорим «пользователи получили гарантированные 24 ms», «исправили полевой INP» или «доказали для всех устройств».

## Условия и эквивалентность

- React 19.3.0, один неизменный production profiling JS artifact для обоих вариантов.
- Chrome 157.0.8103.79, headless; macOS 15.7.4 (24G517), Darwin 24.6.0, arm64; Node 24.11.1.
- Viewport 1280×800, DPR 1, CPU slowdown 4×; cache disabled, service worker bypass/block;
  сетевой throttling не запрашивался. Tracing и CPU sampling выключены.
- 12 свежих browser processes; один первый trusted click на страницу.
- Hydration mount → fonts.ready → два rAF → 1000 ms; hover → 250 ms → click.
  После completed — 500 ms для доставки observer.
- Во всех 12 прогонах один и тот же JS hash, по одному pointerdown/up/click с isTrusted.
  Один gesture ID на нажатие; reported dropped entries 0, overflow false, hidden false;
  page/network errors отсутствуют.
- На каждой странице сохранены начальные и конечные данные всех 120 карточек.
  ID, текст и порядок сохранены; конечные ширина 720 px и высота 78 px совпали во всех вариантах.

Одинаковый profiling build сохраняет свою стоимость в обеих конфигурациях. Условия ОС и точность
аппаратного замедления не контролируются полностью. Шесть пар не задают performance budget для CI.

## Связь с диагностикой

[Chrome traces](LAYOUT_INSPECTION.md) ранее показали короткий React render в обоих вариантах
и повторные layout при чередовании DOM reads/writes. Это отдельные диагностические записи:
их 4.2/4.5 ms render и 39.483/3.199 ms effect нельзя приписывать новым 12 нажатиям.
Пилот 120/96 ms также остаётся отдельно и не входит в шесть пар.

Теперь у учебного примера есть и диагноз, и повторное сравнение browser interaction endpoint.
Это контролируемый React/DOM-паттерн, не история клиентского production incident.

## Артефакты и проверка

- [Полный JSON: все 12 прогонов, observer entries, input, marks, render observations, карточки и hashes](layout-comparison-result.json).
- [Однократный runner без retries](compare-layout.mjs), запускается `node compare-layout.mjs` при работающем fixture 4350.
  Каждый запуск создаёт новую локальную папку; `layout-comparison-result.json` получает результат последнего запуска.
  Для данного доклада повторный acquisition не требуется.
- Локальный frozen snapshot и отдельные raw runs:
  `artifacts/layout-comparison-1795110295021/`; `freeze.json` и `frozen/` записаны до первого прогона.
- Served JS SHA-256: `edab5ca09b768c37bf6e0c6b2ed46131ee6a25f4965246fddfcba3109f37ebd3`.
- Полный JSON SHA-256: `271d2331dbf6cd776aa330b8514fb4cf749c1f429afbe6465dcef3bed9588e86`.
- Расчёт независимо сверен с raw entries: max duration, один ID, trusted input, 12 bundle hashes,
  все конечные карточки и unchanged source hashes на момент завершения acquisition.
- [Диаграмма всех пар](figures/layout-comparison.svg) и
  [источник графика](figures/plot-layout-comparison.py). Matplotlib используется только для чтения сохранённого JSON.

Визуальный deck: `mini-layout` сохраняет диагностические screenshots; следующий
`layout-framework-check` показывает все шесть пар. Заметки разделяют диагноз и сравнительный endpoint.
