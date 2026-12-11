# Журнал шагов — next-observe

Каждый шаг записан в формате: **чтобы** получить X → **делаем** Y → **что получили / что узнали**.
Журнал — основа сценария воркшопа (Porto 2026): участники проходят те же шаги в том же порядке.

Стенд: Next.js 16.3.7 (Turbopack), React 19.3.0, TypeScript 7, `@vercel/otel` 2.1.3, Node 24.
Проект-полигон: `vercel-otel-test/`.

## Измерения на слайдах A / B — 18 ноября

Пользователь одобрил вставку подготовленных кадров. После merge #130 обновили master до `c723e5a`; отдельная
ветка добавляет PNG в preferred graph presentation, сцены 03/04. Сравнение показывает redundant work on/off,
измеренную границу и why-it-matters; не называем это историей исправления production bug. Все числа — прежние
4 primary pairs A/B, картинки приложения — исходный block1. Новых измерений не делали.

`measurement-cards.json` связывает кадры со сценами; PNG и source/output SHA256 сохранены в assets. В фокусе
NodeCard показывает весь кадр вместо мелкой картинки под повторённым текстом, overview/notes/navigation остаются.
Оба PNG inline в standalone HTML, полный speaker/evidence текст сохранён. Число main steps 10, всего cards 12;
новых сцен/минут не добавляли. Flat print fallback и старая workshop presentation не менялись.

Проверено: production build + 18 tests; удаление B mapping отвергается contract test, восстановленная версия проходит.
Chrome проверил полный main route, overview/appendices, notes, intro photos и автономный HTML из распакованного
`/private/tmp/talk-cards-packed-w_sj7c5s/presentation.tgz`; page errors/external requests — 0. Оба image frames отдельно
проверены live/offline без clipping/inner scroll. Source analyses/captures и PNG hashes совпадают; все 276 old deck
hashes неизменны. Из 24 copied engine files менялись только прежний PresenterNotes и теперь NodeCard; origin hashes
сохранены. Следующий шаг — совместно просмотреть эти две сцены, не запускать новую серию экспериментов.

---

## Loaded coordinate input — 18 ноября: три favorable medians, но gate не пройден

Пользователь смержил #129; обновили master до `51cbff3` и создали отдельную ветку. Чтобы проверить native input
под реальными загрузками, добавили loaded protocol в local experiment repo: `research-rn-loaded-input`, commit
`128ec48`, remote нет. [Протокол, все точки и решение](research/performance-observability/RN_LOADED_INPUT_RESEARCH.md).
App не пересобирали: source/executable/bundle совпадают с предыдущим pilot/calibration; 38 source files проверены.

До acquisition объявили 3 Latin-order блока idle/rescan/incremental: 9 fresh Release/Hermes React profiling
Simulator процессов, по 3 native gestures. Все measured taps — прежняя координата 50%,33%; HTTP targets +3/+9/+15 s,
upper lateness budget 1,500 ms. Loaded сохраняет 16 bodies, 128 writes/body × 50 ms и все callbacks/final state.
Primary — медиана трёх touch-up→ack-layout в каждом процессе; directional support требует все 3 paired upper
endpoints ниже нуля, равную loaded work и все phase gates. Неблагоприятный результат не заменяется p95/выбором slot.

Подготовка выявила удалённый временный Maestro и неполный JDK: `li-1795028222858` остановился на version preflight,
без flows/измерений. Восстановили те же официальные Maestro 2.12.1 / Temurin 21.0.13+9, проверили SHA256. Следующий
`li-1795028415408` failed foreground guard до source start/clock pairs/native gestures; logs/raw failure сохранены.
Отдельная launch-only preparation XCTest прошла, после неё начали целую серию. Foreground guard, app, budget,
endpoint/order/decision rule не меняли. Setup failures не считаем успешными измерениями и не удаляем.

**Получили:** `li-1795028571253`, 9 процессов / 27 gestures; все app/native/body/idle и связанные JUnit/commands
валидны. Loaded work совпадает во всех парах: 12,288 progress callbacks, 96 loads/verified bodies, 100,755,456 bytes;
все body signatures/write counts/per-file callback populations/final jobs/summary проверены. Idle остаётся no-download
control, не equivalent completed work. Actual source/native file lifetimes и write positions сохранены для каждого tap.

Все 3 incremental-minus-rescan median compatibility intervals ниже нуля: [-0.308,-0.268], [-7.212,-7.165],
[-2.905,-2.858] ms. Но **1/27** нарушает budget: block0 incremental slot1, upper lateness **5,432.319 ms**.
Все точки остаются. `status: measurement-invalid`, `hypothesis: inconclusive`, `equivalentWork: true`; CLI пишет
полный report и выходит **1**. Descriptive pattern не отменяет predeclared validity gate и не доказывает UX win.

У выброса HTTP gate request пришёл на 5,092.452 ms позже target, release — на 5,094.067 ms, native down ещё примерно
через 338 ms. Не называем 5.43 s app stall/native injection latency: большая часть задержки до gate request,
конкретная внутренняя readiness/driver/host причина не изолирована. На первом incremental press уже 984 callbacks
против 391 в rescan; coarse target budget не даёт точного matching 50-ms фаз даже для остальных 26 taps.

**Проверено:** 146 JS tests; mutations some-instead-of-all paired benefit, игнорирования work mismatch и неверной
native clock conversion отвергаются; restored source проходит. Новых Python tests/dependencies нет. Изолированный
`/private/tmp/loaded-input-export-hlimcw72/analysis.tgz` без npm воспроизводит report SHA
`d03084634370aaa60afcb028ad06eea6ce43bcdb75168532600e3b51b7aadbfc` и expected exit 1; foreign JUnit, wrong coordinate,
disabled failure-exit отвергаются. Прежние paced/calibration reports воспроизводятся с исходными SHA/status.

Whole app/123-file inventory, frozen protocol/tools, gates/flows/scripts, native/source/clocks, JUnit/logs/screenshots
и обе setup failures сохранены локально. Все 276 old presentation hashes совпадают, title/abstract/F index неизменны.
Собственные tests/builds/sampler не шли во время measured capture; OS-wide условия не контролировали. Simulator
возвращён в manual Release screen. AI hook review был unavailable/timeout и сам продолжил, bypass не применялся.
Observe/app инструментирует, harness оркестрирует/считает, OTLP backend принимает/хранит, Observer frontend визуализирует;
raw pilot JSON не новый importer, runtime packages не менялись.

**Дальше:** этот вариант не используем как принятое доказательство RN UX before/after. Не подгоняем budget и не
повторяем favorable subset. Следующий конференционный опыт — открытая startup/SSR hydration coverage; возможный
новый RN input protocol потребует отдельного readiness/barrier design. Physical presentation/ordinary Release,
React Components Profiler, Flashlight и CI regression rule остаются открытыми требованиями fixed brief.

---

## Input delivery calibration — 17 ноября: координата прошла idle gate, ID нет

По разрешению пользователя смержили #128 (`2281d98`): проверенный head, зелёный GitGuardian, обычный merge без
admin/bypass/force. Следующий шаг — ветка от обновлённого master. Старая презентация остаётся на месте.

**Чтобы** уменьшить погрешность доставки Maestro, **сравнили** ID selector и заранее выбранную координату на одном
прежнем app artifact. Локальный experiment repo: `research-rn-input-calibration`, commit `d3fdab0`, remote нет.
[Протокол, все индивидуальные точки и ограничения](research/performance-observability/RN_INPUT_CALIBRATION.md).
Не пересобирали app и не меняли native instrumentation; source/executable/bundle совпадают с paced pilot.

До acquisition объявили 4 пары id→point / point→id / id→point / point→id: восемь fresh Release/Hermes React profiling
Simulator процессов, все без загрузок, по три native gestures. Сохранили 8,192-row model, 137-ms control notifications,
250-ms UI refresh, HTTP targets +3/+9/+15 s и прежний upper lateness budget 1,500 ms. Между taps нет ack assertions;
координата 50%,33% выбрана до запуска по retained screenshot того же экрана, а native events/ack доказывают hit.

**Получили:** `input-cal-1794955881697`, все 24 gestures / 8 процессов валидны по app/native/idle/JUnit/commands.
Координата — **12/12** в budget, ID — **9/12** (три misses в трёх процессах). Все точки сохранены, без retries или
замен. Общий report остаётся `phase-budget-missed` и CLI выходит **1**: успешный route не перекрашивает весь опыт.

Coordinate native-down lateness upper endpoints 320.780–406.859 ms, ID 569.775–3635.295 ms. Во всех 12 per-block/
per-slot contrasts point-minus-ID clock compatibility interval ниже нуля. Это описательные точки/conditional bounds,
не confidence intervals или portable accuracy. Не отделили selector lookup от остальных внутренних операций driver.
Touch-up→ack layout lower endpoints пересекаются: ID 5.874–23.096 ms, coordinate 6.077–20.706 ms. Это улучшение
доставки тестового ввода, **не app UX win**. Даже 321–407 ms не даёт matching к 50-ms callback phase.

После чтения actual Maestro export исправили offline parser key на `tapOnPointV2Command`; исходное предположение
не содержало суффикс Command. App/acquisition/raw exports/protocol не меняли и не повторяли. Frozen tool copies
сохранены; corrected report/validator/test лежат в post-analysis-source. Проверяем конкретный point/route,
zero settle, отключённые retry/repeat, completed taps и финальные ack3/Stored; чужая coordinate/route/flow отвергаются.

**Проверено:** 143 JS tests после исправления; 9 прежних Python tests, включая те же 3 Maestro JUnit parser tests,
новых Python tests нет. Первый full invocation упёрся в sandbox localhost EPERM; не считаем его passing. Полный
rerun с доступом localhost прошёл. Mutations wrong-route/wrong-point/unconditional acceptance отвергаются, restored
source проходит. Во время acquisition собственные tests/builds/sampler не шли, OS-wide условия не контролировали.

Изолированный `/private/tmp/input-calibration-export-_wrc1pdt/analysis.tgz` без npm dependencies воспроизводит
report SHA `676c950c9ecdddd55061553667ea38f2b54b70c455425de9023f8945ce0333bd` и expected exit 1. Отключение этого exit,
подмена coordinate command и foreign JUnit flow ломают соответствующие проверки; восстановленный artifact идентичен.
Прежний paced report также воспроизводится с неизменным SHA/exit 1. Целый app и 123-file hash inventory сохранены;
все 276 old presentation hashes совпадают. Simulator возвращён в manual Release screen. AI hook review был
unavailable/timeout и сам продолжил, bypass не использовали.

Monorepo меняет research docs/coverage/journal; title/abstract, F index и runtime packages не менялись.
Observe/app инструментирует, harness запускает/считает, фактический OTLP backend принимает/хранит, Observer frontend
читает свои поддерживаемые схемы. Новый raw research JSON не становится Observer importer.

**Дальше:** отдельно объявить loaded comparison с coordinate route, всеми callback/body проверками и actual native
phases. Idle calibration не смешиваем с прежним failed pilot. Для точных 50-ms phases нужна отдельная более строгая
калибровка; physical presentation/ordinary Release, Components Profiler, startup/hydration, Flashlight и CI rule открыты.

---

## Paced native input — 17 ноября: idle baseline есть, phase gate не пройден

По разрешению пользователя смержили #127 с проверкой head/security check через `gh`, без bypass/admin/force;
merge `5ce01e7`. Локальный master обновлён, следующий checkpoint — отдельная ветка.

**Чтобы** отделить background transfer pressure от input pipeline и зависимости нажатий от ack, **добавили**
явный no-download control и fixed external deadlines в experiment repo: `research-rn-paced-input`, commit `98177a9`,
remote нет. [Полный протокол и все точки](research/performance-observability/RN_PACED_INPUT_RESEARCH.md).
Idle сохраняет model/UI refresh/control notifications, но не вызывает XHR; это не равный объём выполненной работы.
Загруженные варианты сохраняют все bytes/callbacks/final states. Instrumentation в app, не в Observer.

До acquisition объявили три Latin-order блока: idle→rescan→incremental, rescan→incremental→idle,
incremental→idle→rescan. Девять fresh Release/Hermes React profiling процессов, по три native gestures. HTTP gates
в Maestro runScript открываются на +3/+9/+15 s от source start; между taps нет ack assertions, предыдущая задержка
не сдвигает следующий target. Native timestamps остаются временем события; gate release не подменяет их.

**Получили:** `paced-input-1794954728629`, все 9 процессов / 27 gestures валидны по native/input/body evidence и
Maestro JUnit/commands. Но 4/27 превышают заранее объявленный upper lateness budget 1,500 ms, в трёх процессах.
Сохранили все точки; report `phase-budget-missed`, CLI пишет полный JSON и выходит **1**. Passing JUnit не делает
phase gate зелёным. Не фильтруем эти точки, не повышаем budget после данных и не делаем выборочные retries.

Idle touch-up→layout lower endpoints 8.252–21.794 ms, rescan 8.590–40.891 ms, incremental 7.566–18.797 ms —
описательные extrema девяти наблюдений на condition, не p95/field distribution. Native-down lateness около
0.516–2.594 s — delivery timing Maestro, не app stall. Даже 23 within-budget точки не доказывают exact matching
к 50-ms callback phase. Контрасты с idle имеют разные знаки; **принятое phase-controlled сравнение и causal UX win
не установлены**. Source/native clock intervals условные, precision/drift/physical presentation не калиброваны.

В шести loaded runs сохранены 12,288 progress callbacks, 96 loads/bodies, 100,755,456 bytes. Три idle runs имеют
нулевые download events/files и неизменный initial store. UI screenshots подтверждают ack 3/Stored, idle Processed 0.
Все gate requests/releases, фактические timestamps, prepared source bodies, app/build hashes и flow scripts
сохранены локально. Календарная опечатка в pre-acquisition prose (18 вместо 17 ноября) исправлена только в текущей
документации: raw snapshot/session timestamps/protocol parameters не переписывали.

**Проверено:** 141 JS test + прежние 3 Python tests; actual native Release build. Mutations retargeting deadlines,
игнорирования budget и разрешения events в idle отвергаются. Первый fake-timer mutation завис до await assertion;
его и пересекавшийся suite остановили, добавили assertion до await и bounded timeout, восстановили исходники и
заново успешно выполнили mutations/полный suite до acquisition. Прерванные проверки не считаем passed.
Все девять paced analyses, восемь старых input analyses и 16 прежних notification analyses replay идентично.

Изолированный `/private/tmp/paced-input-export-9pz7l8yq/analysis.tgz` без npm dependencies пересоздаёт SHA
`bad70b0f9ad6bb21add098722286be1fd867dcac48126d267ada3a7ce81f9c1e` и ожидаемый exit 1. Mutation exit-guard
ломает эту проверку; foreign JUnit flow отвергается отдельно, восстановленный artifact воспроизводится.
Все 276 old presentation hashes совпадают. Собственные builds/tests/sampler не шли одновременно с acquisition;
OS-wide условия не контролировали. Simulator возвращён в ручной Release screen. AI commit-hook review был
unavailable/timeout и сам продолжил; bypass не применялся.

Monorepo публикует research docs/coverage. Не меняли title/abstract, F evidence index, старую презентацию или
runtime packages. Raw paced JSON не стал Observer importer: Observe/app инструментирует, harness запускает/считает,
реальный backend принимает/хранит OTLP, Observer frontend читает поддерживаемые схемы.

**Дальше:** калибровать lower-jitter injection route до принятия phase-controlled benchmark; coordinate selection
или другой driver требуют отдельного заранее объявленного протокола, а не ослабления этого budget задним числом.
Physical ordinary Release/presentation, React Components Profiler, startup, SSR hydration, Flashlight и CI regression
workflow остаются требованиями fixed brief. Условия и отрицательный результат этого pilot сохраняются.

---

## Native input — 17 ноября: timestamps реального touch отдельно от notifications

Пользователь разрешил merge #126 и продолжение. `gh` смержил проверенный head с зелёным security check без обхода
checks/admin/force; merge `20b2c9c`. Локальный master обновлён, следующий шаг — отдельная ветка.

**Чтобы** измерять настоящий native input, **добавили** app-local touch recorder, ack-layout endpoint и Maestro flow
в experiment repo: `research-rn-native-input`, commit `5bcad89`, remote нет.
[Протокол, все индивидуальные точки и ограничения](research/performance-observability/RN_NATIVE_INPUT_RESEARCH.md).
Fabric RN 0.88 берёт timestamp из UITouch до JS; копируем down/up/press timestamp/identifier сразу, не храним React
event object. Семь native ping pairs до/после дают conditional clock bounds. Completion — JS layout effect текста
`Input acknowledged N`, не paint/presentation. Maestro runner wall time не превращаем во время нажатия.

**Получили:** v1 `native-input-1794947484145` завершил 4 fresh-process runs / 12 taps. Footer-only rebuild исправил
старое «No touch measurement» в новом режиме. Следующий v1 `native-input-1794953358672` failed: третий touch пришёл
после конца acquisition. Partial native/source evidence сохранён; это failed gate, не выборочно отброшенная точка.
Ошибка также выявила cleanup race: теперь при раннем app failure дожидаемся отмены runner и записи evidence.

До нового запуска объявили v2: 128 writes/body вместо 64, те же 50 ms между writes, body bytes/history/варианты
и 3 taps/process. Продлили окно для последовательного Maestro, сохранив cadence, но изменив total callback work;
с v1 не смешиваем. Final `native-input-1794953533485`: четыре процесса (rescan→incremental, incremental→rescan),
12 touch/ack associations, 8,192 progress callbacks, 64 loads/bodies, 67,170,304 bytes; все проверки прошли.

Touch-up→ack layout lower endpoints 6.943–25.322 ms, JS onPress→layout 0.862–1.691 ms. Это индивидуальные значения
условной clock model, не p95 или calibrated uncertainty. Диапазоны обоих вариантов перекрываются, нет idle input
control, tap phases не выровнены (204–1,356 обработанных callbacks на onPress). **Выигрыш оптимизации для input
не установлен**; прежний notification p95 не выдаём за native UX improvement. До JS handler есть часть пути,
которую render duration не описывает; причины native scheduling/JS queue/CPU/GC по этим данным не разделены.

Maestro exit, строгий JUnit run/flow и ordered commands проверяются независимо от app receipts. Missing/failed/
optional taps/assertions, поздний ввод, неверные clocks, cancellation/deadline не дают passed. В v1 наблюдались
4,094 callbacks на 4,096 source writes при целых payloads; не предполагаем one-write-one-callback. Все исходы
сохранены отдельно, автоматического retry и pooled процентов нет. Root post-run PNG может показывать SpringBoard
после teardown; UI evidence — настоящий Maestro takeScreenshot с ack 3 / Stored и исправленным footer.

**Проверено:** 138 JS tests + 3 Python tests, actual final native Release build, production Metro/Hermes compile
на раннем варианте. Три source mutations (timestamp units, active-window guard, cleanup await) отвергаются;
исходники восстановлены и targeted tests проходят. Обе input series (4+4) и 16 прежних Release notification runs
replay идентично. Изолированный `/private/tmp/native-input-export-8uiz6_sp/analysis.tgz` без npm dependencies
воспроизводит report SHA `e9d3bc972a7c3af9d44cdc60171d298be66f5fb24262924ce36580c9c0727194`; mutation чужого
JUnit flow отвергается, восстановленный artifact проходит. Prepared source bodies/native source hashes/whole app
сохранены, собственные tests/builds не шли параллельно с acquisition; OS-wide условия не контролировали.
Все 276 old presentation hashes совпадают. Simulator возвращён в ручной Release screen. AI commit-hook review
unavailable/timeout и сам продолжил; hooks не обходились.

Проверены 82 локальные Markdown links, все 12 строк input points/три endpoint columns против raw report.
Полный recheck выявил слишком короткий 2-s startup timeout в mock child fixture; увеличили до 10 s, оставив
отдельные timeout/abort проверки, затем все 138 JS tests прошли. Реальный runner deadline не меняли.

Monorepo публикует только checkpoint docs. Title/abstract/F index и старая презентация сохранены. Observe/app
инструментирует, harness запускает/считает, backend принимает/хранит OTLP, Observer frontend читает поддерживаемые
схемы. Raw native-input JSON не объявляем новым Observer importer и не переносим instrumentation во frontend.

**Дальше:** repeated input protocol с idle control и независимыми tap phases; causal intervention до объяснения
scheduling/CPU/GC. Physical ordinary Release/presentation, React Components Profiler, startup, SSR hydration,
Flashlight и исполняемый CI regression workflow остаются требованиями неизменяемого brief.

---

## Release latency decomposition — 17 ноября: median/tail tradeoff повторяется

По разрешению пользователя смержили #125 с проверкой head SHA и зелёного security check; merge `c442aae`.
GitHub connector снова вернул 403, настроенный `gh` выполнил merge без bypass/admin/force push. Head #125 включён
в origin/master, локальный master обновлён, следующий шаг начат отдельной веткой.

**Чтобы** проверить устойчивость median/tail tradeoff и определить участок задержки, **добавили** repeat mode и
отдельный harness analyzer/report в experiment repo: `research-rn-latency-decomposition`, commit `e5caac2`, remote нет.
[Полный checkpoint](research/performance-observability/RN_LATENCY_DECOMPOSITION.md). Protocol записан до acquisition:
четыре блока с чередованием порядка rescan/incremental, восемь fresh-process Release/Hermes React profiling runs,
8,192 history rows, 16 real native XHR bodies/run, прежние 50/137/250-ms интервалы. App sources не менялись от Hermes
checkpoint; собрали отдельный Release artifact. Debug timings в повтор не входят, sampler/debugger не подключён.

**Получили:** `native-latency-1794945085024`, четыре пары с одинаковым направлением: incremental снижает observed
source→layout p95 (15.694–18.573 → 6.053–6.510 ms), повышая median (1.391–1.814 → 4.770–5.444 ms). Это per-process
nearest-rank quantiles lower endpoints условной clock model, не field percentiles/CPU/confidence intervals.
Same-JS-clock receipt→layout median differences: +2.873, +3.311, +3.633, +3.323 ms. Разница есть и без cross-clock
пересчёта; scheduler/CPU-frequency/GC cause не установлена. Component medians/p95 не складываем: additive identity
проверяется для каждого уведомления, а не для квантилей. React render summaries process-wide и не приписаны
конкретным notification commits по ordinal index.

Все 8,192 progress callbacks, 128 load callbacks/bodies и 134,340,608 bytes сохранены и проверены. 567 controls —
внутрипроцессные наблюдения, не 567 независимых повторений. Один процесс emitted 70 до конца source, остальные 71;
ничего не дополняли до искусственного fixed count. First-containing layout сохранил notification label для всех
567: возможное затирание periodic Progress проверяется отдельно, но здесь не наблюдалось. Layout не означает paint.

Первый technical start `native-latency-1794945004950` остановили и исключили до paired comparison: по ошибке запустили
test suite параллельно с acquisition. Его raw artifacts и exclusion.json сохранены. Socket tests в sandbox дали EPERM;
после остановки acquisition полный suite прошёл с разрешёнными локальными сокетами, затем выполнена чистая серия
без одновременных собственных builds/tests/inspector. OS-wide background/thermal/power conditions не калиброваны.

**Проверено:** 133 tests; настоящий native Release build; две mutations (ложно считать label сохранившимся;
вычесть неверную clock bound) отвергаются, исходники восстановлены и targeted tests зелёные. Восемь новых и восемь
исторических Release analyses replay идентично; paired report SHA при повторном CLI расчёте тот же. Raw/report
identity и все восемь input hashes сохранены; исходные 276 presentation hashes совпадают. App возвращён в ручной
Release screen. AI commit-hook review unavailable/timeout и сам продолжил; bypass не применялся.

Изолированный analysis artifact `/private/tmp/rn-latency-export-8odosbqy/analysis.tgz` распакован вне обоих repo:
CLI без установленных зависимостей пересчитал восемь raw inputs в тот же report SHA. Проверены 75 локальных
Markdown links, все восемь строк таблицы против raw report, знаки четырёх paired intervals и неизменность brief/F index.

Monorepo меняет research docs, не runtime packages или frontend. Title/abstract и F evidence index сохранены.
Raw paired JSON остаётся harness format, не новым Observer import contract; instrumentation остаётся в app/Observe,
backend отвечает за OTLP ingestion/storage, Observer frontend читает поддерживаемые схемы.

**Дальше:** native input с независимым timestamp и объявленным completion; отдельная causal intervention для
scheduling/CPU/GC. Ordinary physical Release, React Components Profiler, startup, SSR hydration, Flashlight и
исполняемое CI regression правило всё ещё нужны для fixed brief. Не заявлять uniform UX improvement по одному p95.

---

## Hermes attribution — 17 ноября: находим пересчёт вне React render

После merge всей очереди продолжили исследование. **Чтобы** проверить, где работает full-history store во время
настоящих native downloads, **добавили** отдельный Debug/Hermes diagnostic protocol в локальном experiment repo:
ветка `research-hermes-profiles`, commit `e405330`, remote нет.
[Протокол, результат и границы](research/performance-observability/HERMES_PROFILE_RESEARCH.md).

**Получили:** два clean fresh-process профиля `hermes-download-1794943343804` с 16 XHR Blob downloads и 8,192 history
rows каждый. В rescan sampled ancestry ведёт через `accept` → `summarizeJobs` к array filter/reduce/map. В incremental
этот путь внутри acquisition markers не наблюдается. Inclusive entries `summarizeJobs`: 17,085 / 0 observed;
это не invocation counts, CPU milliseconds или speedup. Zero sampled entries не означает нулевую работу.
Медиана прежних Release-прогонов остаётся необъяснённой: Debug attribution не подменяет Release timing.

Capture сохраняет actual loaded Metro source, target/build identity и raw trace, выключает Debugger domain перед
Hermes sampling, останавливает его до payload verification. Анализ проверяет markers, chunk identity/coverage,
ancestry и zero-based source coordinates. Обе raw записи реально импортированы в RN DevTools Performance через
Chrome/Playwright; сохранены flame chart/Bottom-up screenshots и accessibility snapshots. Это ещё не отдельный
React Components Profiler before/after workflow. В обоих процессах сохранены 1,024 progress + 16 load callbacks и
проверены все 16 тел. Native input/presentation не измерены.

Предыдущую completed pair с Fast Refresh исключили, raw evidence сохранили. Причина — captured JS в watched reports;
Metro теперь исключает generated reports/captures/dist с сохранением default block list. В clean traces refresh нет.
Три ранних setup failures (target race, Origin, CDP global expression) также сохранены отдельно. Не считаем их
дополнительными независимыми successful runs. Все файлы evidence остаются локальными и ignored.

**Проверено:** 131 experiment tests; web typecheck/build; настоящий Debug native build; production Metro/Hermes
bundle compile. Mutations отключения refresh guard и artifact exclusion отвергаются, исходники восстановлены.
Replay обоих accepted attributions и всех восьми прежних Release download analyses побайтно совпадает по JSON data.
Все 276 хешей старой презентации совпадают. После проверки восстановили прежнее Release app в Simulator и остановили
только свой Metro. Hook AI review был unavailable/timeout и сам продолжил; hooks не обходились.

Monorepo checkpoint меняет только документацию: instrumentation остаётся в app/Observe, capture/analysis — в harness,
OTLP ingestion/storage — в backend, Observer frontend читает поддерживаемые схемы. Raw Hermes JSON не объявляли
новым Observer import contract. Фиксированные title/abstract не изменены; обновлена только строка coverage Hermes.

**Дальше:** разобраться с median/tail на отдельном повторяемом Release-протоколе и явном native input endpoint;
затем React Components Profiler, startup, SSR hydration, Flashlight и CI regression rule. Не объявлять Debug pair
закрытием physical Release acceptance или всех требований доклада.

---

## Согласование очереди PR — 17 ноября: движок, фотографии, brief и research

Пользователь разрешил смержить всю открытую очередь и решить конфликты до продолжения исследований.
#121 (speaker/GDG photos) объединён в свою базовую ветку #120 (copied graph engine), #124 (native download
research) и #122 (fixed brief) — в master. Checks не обходились, force push/admin merge не использовались.
В #122 конфликт журнала разрешён сохранением обеих историй. Для #120 объединение со свежим master сохраняет
journal entries обеих сторон, status fixed brief и preferred graph links в conference docs. Ни одна сторона
конфликта целиком не выбрасывалась. Run of show явно различает graph stop на 08 и flat fallback переход в appendix.

README обеих новых версий явно помечает содержание частичным draft относительно неизменяемого brief.
Заголовок/abstract/brief побайтно совпадают с merge #122; generated graph content не отличается от #121.
Новых benchmark runs и instrumentation/UI features при разборе очереди не добавляли.

**Проверено перед финальным merge #120:** 17 graph tests, 3 flat renderer tests, graph generation/TypeScript/build.
Standalone HTML упакован в `/private/tmp/pr-merge-graph.tgz`, распакован независимо от исходников. Chrome проверил
10 main / 12 total cards, обе opening photos (в том числе embedded JPEG offline), camera/navigation, main stop,
appendix returns, notes/scroll, help/Home/deep links, 720p fit и offline file navigation; page errors=0, external
requests=0. Артефакты `/private/tmp/pr-merge-graph-check`. Изолированная mutation с повреждённым JPEG в копии
artifact отвергнута на image.decode (EncodingError), рабочий artifact/source не менялся. Ссылки документов,
отсутствие unresolved index entries и diff checks прошли. All 276 original presentation hashes и оба photo-copy
SHA совпали; F evidence index SHA прежний. Backend/Observe runtime и raw experiment evidence не менялись.
AI pre-commit review был unavailable/timeout и сам продолжил; hooks не обходились.

**Дальше:** проверить итоговый master и пустую очередь открытых PR; только после этого возвращаться к
Hermes/React DevTools/native input gates. Старая презентация остаётся на прежнем месте без изменений.

---

## Native download follow-up — 17 ноября: median и tail расходятся

Пользователь разрешил merge #123 и продолжение; PR смержен (`cc68247`). GitHub connector ответил 403 на merge,
настроенный `gh` выполнил его с проверкой head SHA; проверка безопасности PR прошла, bypass не применялся.
**Чтобы** проверить исходную модель на настоящем native source, **добавили** XHR Blob downloads в app-local host
и независимый HTTP byte producer/validator в experiment repo: `research-rn-native-downloads`, commit `35a8b21`,
remote нет. [Протокол и полный результат](research/performance-observability/RN_NATIVE_DOWNLOAD_RESEARCH.md).

**Получили:** первый smoke (2 процесса) на трёх inherited control points не подтвердил прежний worst delay —
это сохранённое отрицательное наблюдение. Отдельный v2 protocol до acquisition задал controls каждые 137 ms на
всё окно transfers. 8 fresh processes: 4/16 downloads, rescan/incremental, обратный порядок во втором блоке.
На 16 requested files source overlap peak=6, фактический rate около 104 progress/s, не искусственные 320/s.
В обоих блоках layout p95 lower endpoints снизились 19.043/18.670 → 4.811/5.918 ms, но median выросли
1.419/1.479 → 3.130/4.099 ms. Это per-process описания коррелированных нотификаций, не field percentiles/CI.
Точную причину изменения median пока не установили. React renders оставались короткими.

Все 80 тел (83,950,592 bytes) проверены на точное ожидаемое base64 содержимое после native load и вне probe
acquisition. Native progress и load отмечены раздельно; фактические callbacks replayed в независимую модель,
итоговые rows/summaries совпадают. 376 controls и 5120 progress — не независимые benchmark replications.
Simulator/profiling artifact, synthetic control notification, transport clock bounds: physical/touch/presentation,
Hermes sampling и React DevTools workflow этим не закрыты. Старую model extreme не выдаём за native result.

**Проверено:** 125 tests pass, web typecheck/build, native Release compile/link, 2 smoke + 8 dense runs. Шесть новых
tests; mutations пропуска exact bytes и probe/verification isolation пойманы, source восстановлен, targeted pass.
Replay 20 прежних model sweep/phase + 8 native runs даёт прежние analyses. Все 276 hashes старой презентации
совпадают. AI hook unavailable/timeout, сам продолжил без bypass. Монорепо меняет только документы; raw reports
и runtime research в отдельном local repo. Исторические captures, F index и presentation source не менялись.

**Дальше:** Hermes CPU capture + React DevTools, причина median behavior, независимо timestamped native input,
physical ordinary Release и confirmatory protocol перед regression budget. Observer остаётся reader; новый raw
pilot JSON пока не поддерживаемый report schema. Fixed title/abstract не меняли.

---

## RN research — 17 ноября: короткие renders и задержка нотификаций

**Чтобы** найти содержательный кейс под фиксированный анонс, **исследовали** progress callbacks вне React render,
вместо ещё одного busy-loop demo. В локальном experiment repo создана ветка `research-rn-progress-pressure`,
commit `9980d23` (remote по-прежнему нет). Independent loopback WebSocket producer моделирует progress,
не замедляясь вместе с RN JS. Rescan всей истории сравнивается с incremental delta update; события не теряем,
все итоговые rows и суммы совпадают. [Контракт и все результаты](research/performance-observability/RN_EVENT_PRESSURE_RESEARCH.md).

**Получили:** 2 smoke + 16 sweep + 4 phase runs на Release/Hermes Simulator с отдельным profiling renderer.
В high-load sweep max React render <0.710 ms, а send→JS receipt lower endpoints до 33.180 ms; incremental до
0.597 ms при max render 1.383 ms. Phase follow-up сохраняет расхождение: send→layout effect до 41.477 ms против
4.795 ms. Это simulated notifications, не реальные downloads/touches/presentation. Два процесса на ячейку,
не сотни независимых повторов; clock bounds транспортные, precision/drift неизвестны. Гипотеза перспективна,
но физический performance и conference acceptance не закрыты. Малые нагрузки и фазовая зависимость сохранены.

**Проверено:** 119 experiment tests pass, web typecheck/build, native Release compile/link, 22 Simulator runs.
Пять новых tests и две mutations: ошибка cumulative→delta и фиктивный zero при unavailable Profiler отвергнуты;
исходники восстановлены, targeted tests pass. Первый sandboxed full suite не смог открыть HTTP порты; повтор с
local networking прошёл. Старые 276 presentation hashes совпадают. AI commit review сообщил unavailable/timeout
и сам продолжил; hooks не обходились. Обычный default renderer не меняли, profiling opt-in записан в identity.
В монорепо только документы; runtime Observe/collector/Observer, старые captures и F index не менялись.

**Дальше:** реальный native progress source/правдоподобная частота, Hermes CPU capture и React DevTools workflow,
независимый native input и physical Release. Затем confirmatory protocol и performance regression rule.
Observer расширять только под доказанную потребность принятых результатов; сырые pilot JSON пока отдельные.

---

## Фиксированный brief — 17 ноября: эксперименты под заявленное описание

Пользователь уточнил: тему и описание менять нельзя. **Чтобы** готовить именно заявленный доклад,
**зафиксировали** [исходный brief и обязательную матрицу покрытия](research/performance-observability/CONFERENCE_BRIEF.md).
Предыдущий evidence-only маршрут недостаточен: RN был appendix, Hermes sampling/Flashlight/React DevTools
workflow, hydration, RN startup и полноценный RN before/after не подтверждены. Заголовок и описание сохранены
дословно; отсутствие результатов не превращаем в разрешение убрать обещания.

**Получили:** приоритет RN interaction → equivalent fix → повторные Release measurements и диагностические
профили; затем недостающие web hydration/startup и React DevTools, RN startup, regression rule/CI.
Flashlight требует отдельного подтверждённого Android пути: у пользователя подтверждён только iPhone.
Simulator остаётся полезным для workflow, не заменяет physical performance evidence. Новый main-route budget
25+5 оставляет RN и инструменты в основной части, F internals уводит в supporting material.
Три старых conference-документа явно помечены частичными drafts с новой acceptance-ссылкой.
Старая презентация, runtime, экспериментальные данные и evidence indexes не менялись.

**Проверено:** относительные ссылки новых/изменённых документов, последовательность окон 25+5 и git diff.
Новых performance runs, profiler captures, runtime tests или browser checks этот документационный шаг не заявляет.

**Дальше:** реализовать и проверить RN before/after protocol в существующем host, отдельно проверить
Hermes sampling и доступный Android путь для Flashlight. Слайды обновлять по реально принятым результатам.

---

## Вступительные фотографии — 17 ноября: спикер и GDG Linz

По просьбе пользователя добавлены первые photo cards из старой презентации в новую graph-версию.
PR #120 ещё open; ветка `step-performance-intro-photos` основана на его `bdbf2d6`, PR фотографий stacked поверх
`step-performance-original-engine`, чтобы отдельно видеть только это изменение. Старый `workshop-slides` не менялся:
все 276 source/assets hashes совпали; `me.jpg` и `gdg-linz.jpg` скопированы byte-identical, provenance в ASSET_ORIGIN.json.

**Получили:** title → about-me (Andrei Tazetdinov, Dynatrace RN agent, портрет, LinkedIn QR) → GDG Linz (community
image и исходный community QR) → endpoint model. Биография согласована с присланной аннотацией, не выдаёт lab results
за customer production benchmarks. Вступление всё ещё 1:30: title 15s, speaker 45s, GDG 30s. Graph main counter теперь 10
(восемь прежних cards + 2 intro), всего 12 с appendices; stop/return к 08 сохранены. Source intro data хранится отдельно
в `introduction.json`, generated `deck.ts` остаётся entry для контента. Не переписывали научные результаты/основные
speaker notes и не меняли длительность общего слота 25+5.

Изображения импортируются `?inline`, поэтому dev и production используют встроенные data URLs; автономный HTML
не зависит от старой папки или сервера картинок. Только новое intro.css задаёт contain для GDG, чтобы знак целиком
поместился; скопированный движок не правили. Flat print fallback остался прежним и не содержит новых graph-intros;
README явно разделяет версии. Run of show уточняет состав первого 90s окна.

**Проверено:** typecheck/build pass, 17 tests pass. Isolated missing-portrait mutation поймана; live source не менялся.
Chrome проверил 10 main cards/stop, оба appendix return, обе photos natural size/decode, contain GDG, notes/timing,
overview/Home/help/deep links/720p и автономную навигацию. В offline оба фото именно embedded data:image/jpeg,
page errors 0/external requests 0. Финальные portrait/GDG screenshots просмотрены. Artifacts:
`/private/tmp/performance-intro-photos`; dist/images compiled в ignored build. Старые фото не редактировались.

**Дальше:** показать обновлённое начало и продолжить работу над соответствием основной истории заявленной аннотации;
этот шаг добавляет только знакомство со спикером и сообществом, не закрывает найденные RN/tooling/before-after gaps.

---

## Движок прежней презентации — 15 ноября: независимая graph-версия performance-доклада

По просьбе пользователя взяли движок `workshop-slides`, сохранив прежнюю презентацию там, где она есть.
Merge #119 (`e302b83`); ветка `step-performance-original-engine` от свежего origin/master.
**Чтобы** показывать новый доклад на привычном движке, **скопировали** graph-компоненты, camera/navigation/
keyboard/gamepad hooks, types/styles и timer/step tests в отдельный
`presentations/profiler-to-production/graph/`. Provenance: `ENGINE_ORIGIN.json`, source commit старого repo
`2b4edfc073545d8d5aaa879c10dd392f874b748e`, SHA каждого из 24 файлов. Из них 23 byte-identical; только новая копия
PresenterNotes получила max-height/scroll и сохранение переносов для длинных timed notes. Старые файлы не меняли.
Перед/после совпали все 276 source/assets hashes `workshop-slides`; прежний `.DS_Store` остался untracked.

**Получили:** настоящий прежний canvas/карточки/рёбра/camera, overview pan/zoom, keyboard/swipe/wheel, notes,
fullscreen, elapsed bar и inherited gamepad support. Физический controller не проверялся. Данные 10 карточек
генерируются из reviewed Markdown в единственный content entry `src/deck/deck.ts`; tables стали labelled bullets,
источники/endpoints/boundaries сохранены в карточке, notes включают 25/5 timing. Основная линия 8 steps заканчивается
на 08 (`next:null`), A1/A2 выбираются в overview и возвращаются к 08. Hash формат движка `#step=slide-03`; собственный
navigation trail/replaceState сохранён, это не browser-history поведение flat версии. Deep link читается при загрузке.

Новый минимальный React/Vite wrapper без TanStack/Lovable/app routing, собственные pinned dependencies/lockfile и
`node_modules`, без symlink/import старого app. Offline npm-cache install не нашёл registry metadata, отдельный
обычный install 127 packages прошёл. Next/Observe/Observer/experiment dependencies не меняли. Dev strict-port 4349;
старые port 3000/flat 4348/Observer processes не трогали. Production lib build явно заменяет NODE_ENV и упаковывает
JS/CSS в `dist/index.html` для file:// offline. Без этого Vite library bundle оставлял бы Node global; исправлено до
финальной offline проверки. Print layout движка не добавляли: flat HTML и audience PDF сохранены как fallback.
README делает graph-версию предпочтительной, даёт команды npm ci/dev/build, controls и ограничения.

**Проверено:** typecheck/build pass, 16 Vitest tests (copied timer/counter + main-route/evidence contract). Две
изолированные temp-copy mutations — автоматический вход в appendix и HTTP400 failed→passed — пойманы; live source
не менялся. Final real Chrome: 8 main cards/stop, оба overview appendices/return, camera fit, notes hidden/timing/scroll,
Home/help/load-time deep link, 1280×720, offline packed fault states/navigation; page errors 0/external requests 0.
Browser ожидания учитывают появление списка после animation; переход hash без reload не выдаём за supported live
hash navigation старого движка. Скриншоты просмотрены. Standalone index упакован в `/private/tmp/performance-graph-deck.tgz`,
извлечённые bytes SHA совпали, final browser использовал именно извлечённый file:// HTML.
Отдельно с включённым motion в извлечённом offline HTML проверены разные intermediate/final camera transforms, errors=0.
Артефакты: `/private/tmp/performance-graph-final`; graph dist/node_modules/artifacts ignored. Research/local links и
whitespace checks pass. Новых performance measurements/native launches нет; источники и scientific claims прежние.

**Дальше:** открыть http://127.0.0.1:4349 и репетировать 25 минут + 5 Q&A на привычном движке. Content правим в Markdown,
затем npm run generate/build. Старый workshop не связан с новой копией и остаётся доступным в своём проекте.

---

## Тайминг доклада — 15 ноября: слот 30 минут вместе с вопросами

Merge #118 подтверждён (`b27ff63`); ветка `step-conference-30-minute-timing` от свежего origin/master.
Пользователь подтвердил **30 минут на всё**. **Чтобы** уложить presentation + Q&A в этот лимит,
**подготовили** [run of show](research/performance-observability/CONFERENCE_RUN_OF_SHOW.md): 25 минут на восемь
основных слайдов и 5 минут на вопросы. Разделение 25/5 — рабочий план внутри общего слота, не отдельное требование
организаторов. Старую provisional 12-minute evidence-only оценку заменили текущей: evidence scenes 15:30,
остальные основные слайды 9:30. Переходы и просмотр сохранённых reports уже включены.

**Получили:** elapsed windows/budgets в notes каждого слайда и пересобранном HTML, checkpoints 08:30/15:30/23:00,
закрытие 25:00 и hard stop 30:00. A1/A2 только для релевантных вопросов, отдельного времени им не добавляем.
Есть spoken bridges, Q&A prompts и recovery: пропускаем viewer/diagnostics/optional C/metric details, сохраняем
источники/endpoints/ограничения и заключение. На 08 остаёмся для Q&A; overview позволяет выбрать appendix.
Никаких timer/auto-advance/runtime features не добавляли. Audience copy поблочно совпадает с merge #118.

**Проверено:** восемь непрерывных окон, бюджеты/notes совпадают, сумма 25+5=30. Временные изменения (разрыв окна,
лишняя минута Q&A) отвергнуты, исходник сохранён. Три renderer unit tests pass; final build deterministic.
Chrome check пересобранного deck: все 10 слайдов, layout/navigation/history/bounds/notes/overview, 720p/mobile,
print isolation/offline file pass, page errors 0. PDFKit: 10 pages, timing cues/Speaker notes отсутствуют в audience PDF.
Артефакты `/private/tmp/performance-deck-30min-check`, локальный PDF рядом с deck обновлён и ignored.
Slide numerical/state check pass, links/diff checks pass. Все 276 source/assets hashes старого `workshop-slides`
совпадают. CSS/JS/build algorithms/dependencies и экспериментальные данные не менялись.

**Дальше:** настоящая устная репетиция с часами и фиксацией finish times. Здесь задан план, а не измеренное время
речи. При отставании используем согласованный recovery; новая benchmark/native collection не нужна для тайминга.

---

## Визуальная презентация — 15 ноября: отдельный offline deck

Merge #117 подтверждён (`7a339c7`); ветка `step-performance-visual-deck` от свежего origin/master.
**Чтобы** показывать новый performance-доклад, сохранив старую презентацию там, где она есть,
**сделали** самостоятельную [презентацию](../presentations/profiler-to-production/index.html) в
`presentations/profiler-to-production/`. Это отдельная папка монорепо; sibling `workshop-slides` не менялся,
не импортируется и не участвует в сборке. Контрольные SHA всех 276 source/assets файлов старого deck совпали
до/после; исходный untracked `.DS_Store` остался. Никаких переносов, переименований или замены старой презентации.

**Получили:** 8 основных слайдов + 2 appendix, независимое оформление 16:9, inline CSS/JS и встроенный текст/notes,
переключение arrows/PageUp/PageDown/Space/Home/End, deep links/history, overview dialog, notes toggle и fullscreen.
HTML открывается напрямую без сети/сервера/CDN/fonts/npm install. Notes показываются в том же окне, это не private
presenter monitor. Browser Print/PDF включает все 10 audience slides без notes/controls; для core-only — pages 1–8.
[Инструкция](../presentations/profiler-to-production/README.md). Стандартный Python builder читает прежний reviewed
Markdown; generated `index.html` tracked для открытия после checkout. Linked research docs требуют checkout,
raw experiment reports по-прежнему local/ignored и не включены в deck. Observe/Observer runtime не меняли.

**Проверено:** 3 renderer unit tests (audience/notes boundary, escaped HTML/local evidence links, deterministic
inline build). Две temporary-copy mutations — подставить notes в audience и снять HTML escaping — пойманы;
оригинал сохранён. Node syntax check pass. Real Chrome проверил все 10 слайдов, overlap/overflow/notes hidden,
keyboard/overview/deep-link/history/bounds/invalid hash, 1280×720 controls, mobile width, print isolation и offline
file navigation; page errors=0/network dependencies=0. На первом layout pass таблица 02 заходила в footer:
уменьшили padding/размер и повторили final browser check. Скриншоты просмотрены. Test ожидания End/Home уточнены
до завершения hashchange/render, без ослабления disabled-bound assertion.

PDFKit проверил final PDF: ровно 10 страниц, значения 1871 B / 8275 B присутствуют, Speaker notes/Evidence cue отсутствуют.
PDF и screenshots/verification находятся в `/private/tmp/profiler-to-production-check`; локальный generated PDF
скопирован рядом с deck и ignored. Source numeric/state checks прежнего Markdown pass; hashes 8 ранее rehearsed
reports не менялись. Новых performance measurements/native launches и SDK/backend builds не выполняли.
Отдельный preview работает на :4348; старая презентация и Observer viewers не затрагивались.

**Дальше:** посмотреть визуальный draft и отрепетировать тайминг под подтверждённый слот; content правим в Markdown,
затем rebuild. PDF/HTML можно использовать без новых измерений. Более сильные product/native claims остаются
зависимыми от своих measurement gates, а не от оформления deck.

---

## Черновик слайдов — 14 ноября: текст, speaker notes и evidence cues

Merge #116 подтверждён (`d94c9b8`); ветка `step-conference-slide-draft` от свежего origin/master.
**Чтобы** перенести утверждённый demo plan в материал выступления, **подготовили**
[Markdown-черновик](research/performance-observability/CONFERENCE_SLIDES.md): восемь основных слайдов и два optional
appendices (native callback cadence, Maestro outcome/archive state). В каждом отделены audience copy, speaker notes
и exact evidence cue. Язык слайдов английский; session/endpoint/boundary остаются видимыми рядом с результатом.
12 минут — прежняя оценка четырёх evidence scenes, не подтверждённая длительность всего доклада.

**Получили:** переход от endpoint model к A/B, затем разделение Observe/app → OTLP → backend collector/archive →
Observer display и внешний harness/statistics, далее F delivery/cost и вопросы acceptance. В native appendix нет
заявления о smooth FPS/physical presentation; Simulator hitches unavailable. C baseline smoke не выдаём за
optimization result. Failed/incomplete delivery сохранены; full F/acceptable-overhead budget остаются открыты.
Существующий `workshop-slides` описывает другой доклад AI-Native Observability, поэтому здесь самостоятельный
переносимый content draft. Rendered deck, embed screenshots, PDF/export и финальную визуальную вёрстку не заявляем.

**Проверено:** значения A block deltas, B primary compute/readiness ranges, F loaded gzip bytes/readiness interval/
CPU interval и trace overflow status/drop count сверены непосредственно с retained analysis JSON. Оба Maestro
statuses сверены с reports и finalized manifests. Три изменения временной in-memory копии текста (wrong bytes,
wrong interval, promoted overflow) отвергнуты; оригинал не менялся. Проверены 10 полных slide sections, local links,
whitespace и прежний evidence-index SHA. Hashes восьми reports из browser rehearsal #116 (44 rows) остались прежними.
Новый browser run, unit-suite rerun, performance collection, native launch и build для редакционного шага не запускали;
проверки 114 JS + 8 Python и packed 0.3.35/Chrome относятся к предыдущему шагу #116, не объявляются свежими.
Raw evidence/оригинальные screenshots локальны и ignored; experiment remote отсутствует. Код/зависимости неизменны.

**Дальше:** определить длительность слота и формат слайдов, перенести draft в визуальный deck и отрепетировать
устный тайминг. При недоступности исходного screenshot/report результат пропускаем по согласованному fallback,
не дорисовываем данные. Дополнительные product/native-performance claims требуют собственных measurement gates.

---

## План доклада — 14 ноября: выбранные claims и репетиция сохранённых отчётов

Merge #115 подтверждён (`d6ac3ab`); ветка `step-conference-demo-plan` от свежего origin/master.
**Чтобы** перейти от реестра к показу результатов, **подготовили**
[предлагаемый сценарий демо](research/performance-observability/CONFERENCE_DEMO_PLAN.md):
четыре эпизода A/B/F delivery/F cost, ориентировочно 12 минут внутри будущего доклада. Это рабочее предложение,
не подтверждённая длительность выступления. Каждому эпизоду сопоставлены exact session, экран, формулировка вывода
и видимое ограничение. C остаётся supporting functional walkthrough; D — optional Simulator evidence; E не выдаём
за проведённый native-jank эксперимент. Physical D/E/F и full F/overhead budget не объявляем принятыми.

**Получили:** понятный порядок показа Lighthouse/post-load interaction, bytes/configured work, реальных состояний
доставки и двух-build cost evidence. Есть команды открытия сохранённых session reports, ограничения списка 100,
два F shelf viewers и fallback на исходные screenshots/analysis при недоступности локального reader. Raw sessions
и experiment Git по-прежнему локальны; remote отсутствует. Monorepo docs не публикуют raw artifacts.
Observe/app instrumentation, внешний harness/statistics, backend collector/archive и Observer UI сохраняют свои роли.
Новых измерений, native launches, builds, runtime/dependency/test algorithm changes нет.

**Проверено:** fresh packed 0.3.35/Chrome rehearsal восьми оригинальных reports (A/B/C/trace/metric/stripped и два Maestro),
44 displayed row states, unavailable values, selected IDs/list loading; alerts=0/page errors=0. Backend проверил
report/artifact/archive association. Overflow incomplete и Maestro failed при finalized capture просмотрены на
screenshots. Audit/screenshots: ignored `reports/conference-rehearsal-1794695938147`; временные server/browser закрыты.
Packed зависимости reused через installed-graph symlink, не clean install. Это проверка представления старых данных,
не новая performance collection и не повторный запуск iOS. JS suite: сначала sandbox запретил loopback bind в 8
сетевых тестах, затем полный разрешённый запуск 114/114 pass; Python 8/8 pass. Existing 5 temporary F-index corruptions
отвергнуты; исходные данные сохранены. Local Markdown links и diff whitespace checks pass.

**Дальше:** подготовить слайды/краткие speaker notes по предложенной последовательности и выбрать, нужен ли native
functional appendix. Более сильные product/native-performance claims требуют отдельного заранее объявленного
контракта и подтверждённых источников; новая доработка Observer для текущего плана не требуется.

---

## Одиннадцатый шаг F — 14 ноября: единый реестр evidence и границы выводов

Merge #114 подтверждён (`a923623`); ветка `step-performance-f-evidence-notes` от свежего origin/master.
**Чтобы** выбрать следующий шаг по подтверждённым данным, **свели** десять scoped F протоколов в
[матрицу покрытия](research/performance-observability/F_EVIDENCE_MATRIX.md) и
[документальный JSON-индекс](research/performance-observability/F_EVIDENCE_INDEX.json).
Индекс фиксирует исходные session/commits, protocol/analysis/report SHA, membership и ожидаемые состояния.
Это не новый report schema, алгоритм статистики или pooled benchmark. Новых измерений не запускали;
runtime, instrumentation, dependencies и native builds не меняли.

**Получили:** 140 строк отчётов: 137 passed, 1 incomplete (trace overflow), 2 failed (trace/metric HTTP400).
Архивы: 137 finalized, 3 incomplete. Fault-validation complete не превращает потери/отказ доставки в passed.
Первый source gate сохраняет experiment=C как prerequisite F на прежнем приложении. Calibration/pilots/C regressions
и A/B не входят в эти 140 строк. Full F acceptance=false, acceptable-overhead budget=null. Десять протоколов
нельзя объединять в процент успеха или общую оценку overhead; cumulative checkpoints/overlapping phases не суммируем.

Observe/app собирают telemetry, внешний harness измеряет и считает uncertainty, backend collector/archive
принимает OTLP и хранит/replays, Observer UI показывает typed reports. Текущего reader достаточно для этих demos.
Обновили current checkpoint в summary/plan/F support; исходные architecture/OTel findings явно обозначены как
исторический аудит 11 ноября. Scoped comparisons уже можно показывать с источниками/endpoints/builds/ограничениями;
все открытые строки матрицы не становятся автоматически блокерами конференции.

**Проверено:** 114 JS + 8 Python tests pass. Все 10 F и отдельные A/B analyses replay byte-identical (12 всего).
Пять намеренных изменений временной копии индекса отвергнуты: full acceptance, missing dataset, erased failure,
wrong analysis hash, failed→passed. Исходники и оригинальные datasets не менялись. SHA индекса:
`f59f8144c370c0be58d24cdd3e2fd188830326f63afcb47088cec7cea6acea11`.
Packed-reader/browser audit проверяет все 10 reports/140 statuses, unavailable values, dropdown/list, alerts=0,
page errors=0; финальные screenshots просмотрены. Packed backend 0.3.35 использует installed-graph symlink,
не clean install. Новый build не заявляем: изменения только документационные.

Общий audit-copy из 140 captures превышает существующий list limit=100. Runtime не меняли: для штатного просмотра
сделаны две byte-identical подборки в ignored `reports/f-evidence-audit-1794683490367/groups/`:
`sources-and-components` (7 reports/98 runs, viewer :4336) и `paced-monitor-builds` (3 reports/42 runs, :4337).
Плоская копия пригодна только для explicit-ID report validation. Подборки не заменяют полные original sessions
с sources/builds/raw data и не создают объединённый scientific dataset. Старые viewers оставлены.

Experiment commit `86982fe` локален, remote отсутствует; raw reports ignored, индекс их не публикует.
Experiment pre-commit сообщил AI review unavailable/timeout и сам продолжил fail-open; hooks не обходились.
**Дальше:** выбрать утверждения доклада и только необходимые им acceptance contract/target protocol. Для scoped
web demo новая доработка Observer не требуется. Startup CPU/private-peak memory, wider monitoring/compression/
receiver cost, sustained convergence и physical native D/E/F остаются неподтверждёнными там, где их хотят заявить;
новый benchmark или допустимый процент overhead по умолчанию не выбираем.

---

## Десятый шаг F — 14 ноября: установленный Observe disabled против stripped output

Merge #113 подтверждён (`c7f2ad4`); ветка `step-performance-stripped-notes` от свежего origin/master.
**Чтобы** отделить runtime disabled от удаления instrumentation из output, **сделали** отдельный
`strip.vite.config.js`:2 production artifacts одного `strip.html`, общие `strip-main/strip-work/workload` имеют
byte-identical source hashes против archived originals. Alias выбирает real Observe disabled adapter/bootstrap
с lazy SDK graph или direct callback без Observe/OTel imports. Vite/minification/esnext/maps/API dedupe одинаковые.
[Метод и evidence](research/performance-observability/F_STRIPPED_STUDY.md). Это намеренно разные builds со всеми
bundling/loading/JIT/layout effects, **не isolated probe CPU** и не same-artifact mode switch. Общие closures/timers/
checksums/harness остаются; React/profile/native builds и npm install/disk footprint здесь не измерены.

Observe/app выполняют probe только в установленной группе, external harness измеряет CPU/RSS/statistics;
collector принимает/архивирует, Observer UI читает прежний typed report/attachments. Runtime/dependencies монорепо
не менялись, новых dependencies/native builds нет. Обе runtime modes disabled:0 SDK-bearing assets loaded,
0 OTLP requests/spans/points; empty finalized archives intentional, не delivery failure. Source maps проверяют
Observe/OTel absence в stripped, real performance/API/lazy SDK presence в installed, сохранность common sources.
Каждый archive привязан к собственному build index. Общий source identity одинаковый, build fingerprints разные.

Gzip9 реально served с no-store; Brotli5 artifact-only. Loaded JS GETs сверяют original response headers/decoded
body SHA, server encoded-body hash/length/catalog и ResourceTiming encoded/decoded lengths. Emitted JS totals
включают unused lazy chunks, исключают maps/non-JS, не выдаются за downloaded bytes. transferSize browser-reported,
не socket/TLS total. Сохраняем exact raw/gzip/Brotli bodies/roundtrips. Stripped1 JS/1 linked map,0 Observe/OTel modules;
installed16 JS/14 maps,1 Observe/192 unique OTel source modules/6 mapped SDK-bearing chunks.2 unmapped pure re-export
facades указывают на mapped SDK/resource chunks, ни один не loaded; ancillary coverage check сохранён.

Browser adapter-ready marker ставится **до** variable-sized build-index fetch/archive creation. Navigation start0→
adapter-ready включает dependency loading/evaluation/setup, не paint/INP/CPU. Module entry после dependency evaluation.
Host navigation→harness-ready дополнительно включает metadata/archive/automation. Разные endpoints не подменяем
друг другом; startup CPU unavailable. Work и no-op finish CPU/RSS отдельно, response-body hashing/evidence/archive
после обоих окон. Concurrent drain и evidence/finalize каждый разделяют Promise, checked в каждом browser run.

6 alternating adjacent pairs (по3 каждого порядка),12 fresh Chrome/profile/context,64 degraded jobs/run с100ms
absolute targets. All first/late/quantized retained, без skip/parallel/timing exclusions/selected reruns. Plain DOM
body completion, не React commit/paint/INP/throughput/stationarity. Visible1280×800/DPR1/settle250ms, no requested
throttling; fixed order/no randomization/thermal-power-cache unmeasured. External calibrated CDP/macOS ps covers
all threads/all renderers incl.spares, не browser/GPU/collector/harness. Stable PIDs/coarse agreement mandatory;
RSS sum double-count shared pages possible, не private heap/peak/leak. Clocks не aligned.13 descriptive contrasts,
6 independent run pairs, all6^6 empirical paired-block bootstrap exploratory95% nearest-rank mean CI с exchangeable
blocks assumption; small n/no p-values/multiplicity correction/accepted budget. Byte repeats — факты2 builds,
не6 build replications; collapsed byte intervals не population uncertainty. Старые studies не matched controls.

**Финал:** `stripped-1794680848671-8f54`,12 passed/finalized/768 jobs/0 SDK loads/0 OTLP.
Stripped versus installed_disabled JS body bytes:

- loaded raw3711→19623 (+15912), loaded gzip1871→8275 (+6404);
- emitted raw3711→130848 (+127137), emitted gzip1871→44100 (+42229);
- emitted Brotli1756→42596 (+40840), artifact-only.

Installed-minus-stripped mean[exploratory95%]: adapter-ready+21.433[1.450,44.650]ms,
harness-ready+32.424[7.234,62.874]ms; work CPU-0.933[-31.797,31.921]ms; RSS-2.836[-8.180,0.872]MiB;
paced body-0.233[-3.950,2.717]ms. Startup difference про2 local artifacts, не isolated parse/probe CPU.
Work CPU/body intervals span0, не speedup/equivalence/acceptable overhead. RSS не retained-memory savings.
Calibration0.708911s CPU/+73.641MiB RSS; все13 contrasts/paired endpoints/byte joins в attachments.

**Проверено:**114 JS+8 Python tests, обычный и оба isolated builds/typecheck pass. Real disabled/direct adapters
сохраняют64 jobs/results/errors; reject foreign module/common source/body/cache/encoding/SDK load/build/archive/
clock/membership.5 mutations:remove pacing,allow OTel in stripped,ignore common hash,ignore original response hash,
allow disabled SDK load; caught/restored до первой финальной collection. Pilot/selected primary rerun нет.
8 temporary-copy corruptions: sample/readiness/resources, HTTP/process receipt, manifest, frozen adapter, map,
gzip,catalog,membership; originals unchanged. Replay byte-identical SHA
`518f6fc78885bb58c92bc6b02f005063251d55da6f01222e0b728bd583cd02d4`. Старые11 A/B/CPU/pipeline/serializer/metric/
mode/burst/auxiliary/paced/monitor hashes прежние. C regression `cost-source-1794681004877-ae95`:9 fresh runs/90 actions/
3 modes pass, disabled no SDK/export. Packed reader12 passed/48 explicit unavailable/page errors0; screenshots просмотрены.

Experiment commit `0a24e1c` локален, remote отсутствует; raw reports ignored, сохраняем весь session.
Packed0.3.35 с installed-graph symlink, не clean install. Temporary collection servers закрыты; viewer :4335 оставлен,
старые viewers не менялись. AI review unavailable/timeout: experiment hook сам продолжил fail-open, hooks не обходились.
**Дальше:** свести scoped F evidence и explicit remaining acceptance gates. Startup CPU, broader JS/native/external
monitoring, longer-duration convergence, compression/wider retries, agreed budget/full F/native physical D/E/F открыты.

---

## Девятый шаг F — 14 ноября: браузерные PerformanceObserver on/off

Merge #112 подтверждён (`9014ce8`); ветка `step-performance-monitor-notes` от свежего origin/master.
**Чтобы** оценить стоимость выбранного app browser monitor, **сделали** `/monitor.html`: Observe фиксирован в
**diagnostic в обеих группах**, включаем/выключаем только3 PerformanceObserver: event(durationThreshold16ms),
longtask,long-animation-frame; buffered:false, capacity2000/type. [Метод и evidence](research/performance-observability/F_MONITOR_STUDY.md).
Это source types из A, но не полный A buffered/lifecycle/web-vitals/INP collector. JS heartbeat/rAF polling/React
Profiler/native frame/SDK queue monitoring не добавлялись и не измерены. External CPU/RSS/Playwright/HTTP witnesses
включены в обеих группах, их собственный observer effect не изолирован. Runtime/dependencies монорепо не менялись:
Observe/app собирают, external harness измеряет/statistics, collector принимает/архивирует, UI читает typed reports.

Monitor start перед первым job, stop/drain/disconnect после последнего; стоимость setup/callback/deep JSON projection/
drain/stop внутри work. Capacity bounded, overflow отвергает integrity. Повторный stop idempotent, поздние callbacks
игнорируются, partial setup failure закрывает observers. Off не обращается к browser sources/clock, не создаёт/
не читает observers; common monitor object/empty buffers остаются. Отсутствующие browser observations в off —
unavailable, не zero jank. takeRecords сохраняет pending published entries; ещё не опубликованные при stop записи
могут отсутствовать, включая last-task observations. Это не full page-lifecycle coverage.

Development attempt `monitor-1794679854848-753c` остановился **до primary runs** на independent known-task check:
TaskAttributionTiming внутри shallow toJSON нельзя structuredClone. Исправили public deep JSON projection при
приёме entry, добавили точный regression test и5-ю mutation; все проверки повторены. Failed sources/protocol/error
оставлены incomplete. Final collection отдельно; timing exclusions/selected primary reruns нет.

Independent SDK-free `/monitor-check.html`: trusted180ms busy task в двух fresh Chrome. Off0 observers/records;
on3 callbacks,11 event+1 longtask+1 LoAF. Для source gate обязателен actual longtask callback/support всех3 types.
Основная нагрузка:6 adjacent on/off pairs с alternating order (по3 каждого),12 fresh Chrome/profile/context,
64 deterministic jobs с100ms absolute targets; общий scheduler прежний, all first/late/quantized retained,
без skip/parallel work. Plain DOM synchronous job/body completion, не React commit/paint/INP/throughput/stationarity.
Каждый job — diagnostic interaction:64 roots+64 children. Actual trace queue2048/batch512/delay500ms/hide flush off,
metrics1000ms; explicit flush во время work нет. Callback IDs/counts/HTTP bytes/archive hashes/replay сверены,
оба final cumulative histogram count64, checkpoints никогда не суммируем. Run/resource IDs отличаются, batches
между runs не byte-identical. Concurrent SDK drain и evidence/finalize каждый разделяют один Promise, browser checked.

External CDP/macOS ps CPU/RSS отдельно окружают work и SDK finish; final evidence cloning/archive после обоих окон.
All threads/all renderers incl.spares, не browser/GPU/collector/harness. Stable PID/coarse CPU agreement обязательны;
RSS sum может double-count shared pages, не private heap/peak/leak. Startup CPU unavailable, clocks не aligned.
Visible1280×800/DPR1,250ms settling,no requested throttling; thermal/power/cache unmeasured.8 descriptive contrasts,
6 paired runs (не384 independent jobs/state), all6^6 empirical paired-block bootstrap exploratory95% nearest-rank
mean CI с exchangeable-block assumption; fixed order/small n, без p-values/multiplicity correction/accepted budget.

**Финал:** `monitor-1794679904079-986a`:12 passed/finalized,768 jobs/1536 spans/168 cumulative points,
216 requests/1422374 OTLP body bytes. Каждый run:10 trace+6 metric successful callbacks внутри work,11+7 requests
всего. Checkpoints `[7,17,27,37,47,57,64]`, кроме block4/off `[6,16,26,36,46,56,64]`: phase относительно workload
разная, final populations те же. On3 observers/1 callback/11 event entries per run:66 event total,0 longtask/LoAF,
0 dropped. Off0 observers/records; unavailable browser evidence. Quiet primary case, **не high-volume callback cost**.
Calibration0.693522s CPU/+73.484MiB RSS. On-minus-off mean[exploratory95%]:

- work CPU -35.928[-70.612,6.108]ms;
- SDK-finish CPU -0.251[-0.490,-0.016]ms;
- RSS after work +2.094[0.388,4.214]MiB;
- paced body +0.883[-0.333,2.567]ms.

Это не speedup/equivalence/acceptable cost. RSS endpoint sum не private retained memory/leak. Ready wall заканчивается
до monitor start и служит context/balance endpoint, не setup cost. Finish contrast не изолирует monitor work.
Все8 contrasts/paired endpoints/raw source/OTLP evidence в attachments; старые datasets не matched controls.

**Проверено:**109 JS+8 Python tests/typecheck/build pass; off без browser access, точные registrations, bounded
retention/drop, pending drain, stop/late callbacks/setup cleanup, diagnostic delivery/source gate/nested host JSON.
5 mutations:activate off,discard pending,accept late callback,accept silent source,remove deep projection; caught,
sources restored до primary collection.7 temporary-copy corruptions: monitor records/lifecycle, process/HTTP receipt,
OTLP,manifest,frozen helper,membership,source calibration; originals unchanged. Byte-identical analysis SHA
`333cf2d65e05eee106f72807891bc8e730f0df9caee0f0a5a49307af961ca12d`. Старые10 A/B/CPU/pipeline/serializer/metric/
mode/burst/auxiliary/paced hashes прежние. C regression `cost-source-1794680046207-7d19`:9 fresh runs/90 actions/
3 modes, disabled no SDK/export. Packed reader12 passed/54 explicit unavailable/page errors0; screenshots просмотрены.

Experiment commit `b82649c` локален, remote отсутствует; raw reports ignored, сохраняем весь session.
Packed0.3.35 с installed-graph symlink, не clean install; новых native builds/dependencies нет. Temporary collection
servers закрыты; viewer :4334 оставлен, старые viewers не менялись. AI review unavailable/timeout: experiment hook сам продолжил fail-open, hooks не обходились.
**Дальше:** stripped-build comparison. Other JS/native monitors, external harness observer effect, longer-duration
convergence, startup CPU, compression/wider retries, accepted budget/full F и native physical D/E/F открыты.

---

## Восьмой шаг F — 14 ноября: paced workload с настоящими периодическими экспортами

Merge #111 подтверждён (`08a7676`); ветка `step-performance-sustained-notes` от свежего origin/master.
**Чтобы** проверить экспорт во время нагрузки, **сделали** отдельный `/sustained.html`:64 deterministic degraded
jobs с absolute targets через100ms. Scheduler ждёт target, перепроверяет early timer wakeups, сохраняет late/first/
zero jobs, без пропусков/parallel work. Один trusted click запускает всё; каждый job — отдельный interaction.
Endpoint — synchronous job/body completion, не React commit/paint/INP. ~6.3s/run — bounded paced fixture,
**не доказательство stationarity** или long-session leaks. [Метод и evidence](research/performance-observability/F_SUSTAINED_STUDY.md).

Observe/app собирают через существующий public manual probe; external harness измеряет CPU/RSS/statistics;
collector принимает OTLP/архивирует, Observer UI читает прежний typed report/attachments. Runtime/dependencies
монорепо не менялись. Same artifact: disabled/diagnostic/production_like,18 fresh Chrome/profile/context,
6 fixed mode permutations. Disabled сохраняет independent clocks/checksums/no-op probe, без SDK assets/OTLP.
Diagnostic:64 roots+64 children; production_like:64 roots. Две cumulative histogram series:final count64 каждая.

Настоящий BatchSpanProcessor queue2048/batch512/delay500ms/hide flush disabled, PeriodicExportingMetricReader1000ms.
В work нет explicit flush. Public exporter wrappers делегируют stock exporters, фиксируют IDs/counts/entry/completion/
callback errors/count. Требуется ≥3 successful callbacks каждого сигнала полностью внутри work. Все callbacks
exactly once/successful, original HTTP bodies byte/hash-equal архивным records; replay сверяет IDs/cumulative points.
Shutdown resolution само по себе не delivery proof. Concurrent drain и evidence/finalize каждый делят один Promise,
проверено browser harness. Work CPU включает periodic exporters/witnesses/timers/UI/automation. SDK finish отдельно;
evidence cloning/finalization после обоих CPU окон. Экспорты между work end и drain тоже сохранены, clocks не aligned.

Калиброванный external CDP/macOS ps:all threads/all renderers incl.spare, не browser/GPU/collector/harness.
Три endpoint samples, stable PID/coarse CPU agreement обязательны. RSS sum может double-count shared pages,
не private heap/peak/leak. Startup CPU unavailable.250ms settle,visible1280×800/DPR1, no requested throttling;
thermal/power/cache unmeasured. Six paired runs/mode, не384 independent jobs.16 descriptive contrasts с6^6
empirical paired-block bootstrap exploratory95% nearest-rank mean CI; exchangeable-block assumption/n=6/fixed
order, без p-values/multiplicity correction/timing exclusions/accepted percentage. Предыдущие C/burst/aux datasets
имеют иные artifacts/endpoints и не matched controls.

**Финал:** `sustained-1794653710827-cd15`:18 passed/finalized,1152 jobs/1152 received spans/168 cumulative points,
216 requests/1149819 OTLP body bytes. Каждый enabled run:10 trace+6 metric successful callbacks внутри work;
всего11 trace+7 metric requests. Cumulative counts `[7,17,27,37,47,57,64]` **каждой** series, никогда не суммируем.
Disabled0 SDK/exports. Calibration0.708115s CPU/+73.578MiB RSS. Selected-minus-disabled paired mean[exploratory95%]:

- diagnostic work CPU -46.784[-90.867,-7.362]ms; SDK-finish CPU +2.123[1.782,2.431]ms;
- production_like work CPU -78.003[-130.887,-35.833]ms; SDK-finish CPU +2.467[1.967,2.827]ms.

Отрицательные интервалы не доказывают causal acceleration/acceptable overhead/equivalence. Причины различий
JIT/cache/timer/host от instrumentation этот fixture не отделяет. Fixed pacing ограничивает body duration заданным
расписанием, не unrestricted throughput. App shutdown wall differences36.533/36.467ms overlap external finish,
не складываются как CPU. Все16 contrasts/paired endpoints/raw samples/callbacks/body receipts в attachments.

**Проверено:**102 JS+8 Python tests/typecheck/build pass. Real Observe/SDK modes,64 jobs/interactions, early wakes/
overruns, delivery/population/schedule/phase/membership rejection.4 mutations пойманы:remove100ms pacing,
ignore required periodic callbacks,ignore callback failure,allow SDK assets in disabled. Sources restored до первого
и финального primary collection; pilots/timing-selected reruns нет.6 temporary-copy corruptions: samples/callbacks,
process/HTTP receipts, OTLP, manifest, frozen scheduler, membership; originals unchanged. Analysis byte-identical,
SHA `5ea800a1059b195be5138e88fff4469ade285f86b1ddd8dd0fda45241b90e127`. Старые9 A/B/CPU/pipeline/serializer/
metric/mode/burst/aux hashes прежние. C regression `cost-source-1794653897903-70fb`:9 fresh runs/90 actions/3 modes,
disabled no SDK/export. Packed reader18 passed/72 explicit unavailable/page errors0; final screenshots просмотрены.

Experiment commit `1a7e54d` локален, remote отсутствует; raw reports ignored, сохраняем весь session.
Новых dependencies/native builds нет. Packed0.3.35 с installed-graph symlink, не clean install. Temporary servers
закрыты; viewer :4333 оставлен, старые viewers не менялись. AI review unavailable/timeout: experiment hook сам продолжил fail-open, hooks не обходились.
**Дальше:** monitor on/off и stripped-build comparisons; longer-duration stationarity с явным duration/convergence
protocol. Startup CPU, compression/wider retry faults, accepted overhead budget, full F и native physical D/E/F открыты.

---

## Седьмой шаг F — 14 ноября: вспомогательные probe/SDK/serializer/export состояния

Merge #110 подтверждён (`ea5cfea`); ветка `step-performance-auxiliary-notes` от свежего origin/master.
**Чтобы** локализовать стоимость instrumentation, **сделали** отдельный `/aux.html` с шестью конфигурациями на одном
artifact: disabled, clock_probe, aggregate_only, spans_no_export, serialize_only, full_export. Это experimental app
states, **не** новые public Observe modes. Observe/app собирают, external harness измеряет CPU/RSS/statistics,
collector принимает/архивирует, Observer показывает прежний typed report/attachments. Runtime/dependencies монорепо
не менялись. [Метод и evidence](research/performance-observability/F_AUXILIARY_STUDY.md).

Один trusted click выполняет 128 deterministic jobs синхронно, без yield/per-job UI; endpoint — body completion,
не React commit/paint/INP. Все first/zero/quantized jobs сохраняются. Disabled оставляет independent clocks/checksums
и no-op Observe, probe clock calls=0. Clock_probe — реальный diagnostic Observe с API no-op tracer/meter и counted
public now: 2 interaction + 2×128 job = 258 calls. Context/attributes/no-op instruments/witness increments остаются;
это **не bare performance.now cost**. Aggregate_only добавляет real MeterProvider/ManualReader, без trace provider.
Spans_no_export добавляет public bounded holder129 ended spans. Serialize_only в finish вызывает public trace/metric
serializers; full_export вместо этого делегирует по одному вызову stock exporters. SDK module assets общие для SDK
states; aggregate_only не создаёт exporter/trace provider. Disabled/clock_probe SDK assets не загружают.

Нет BatchSpanProcessor/private queue/periodic exporter/background transport. Zero exports before finish обязательно.
Local/no-export captures намеренно пустые/finalized; SDK inputs/cumulative metrics — sidecar evidence, не delivery
loss. Все SDK states имеют work histogram count128 и interaction count1, не pooled independent runs. В trace states
1 root + 128 children. Оба stock callbacks должны завершиться успешно, HTTP400 отвергает drain; provider cleanup
в finally. Concurrent drain и concurrent evidence/finalize разделяют каждый свой Promise, проверено browser harness.

External calibrated CDP/macOS ps snapshots отдельно окружают workload и selected finish (collect + optional serialize/
export + shutdown). **Input projection/base64/archive finalization после обоих CPU окон**; прежние C/burst finish
endpoints имели другую scope, сравнивать напрямую нельзя. Public SDK witness сохраняет contexts/parents/resources/
scopes/attributes/events/timestamps. Offline upstream serializer обязан byte-exact воспроизвести original serialize-only
bytes или actual stock HTTP body; внутри stock call нет добавленной auxiliary serialization. Fixture bounded root+
128 children, не generic ReadableSpan replay API. Configuration differences не являются additive pure clock/metric/
span/network CPU decomposition; вычитать serializer из exporter и называть остаток сетью нельзя.

6 fixed cyclic rotations × 6 states =36 fresh Chrome/profile/context; позиции сбалансированы, directed neighbours/
carryover нет. 250ms settling, visible1280×800/DPR1, no requested throttling. Six paired runs/state, не 768 independent
jobs. 5 selected states × 8 endpoints =40 contrasts с точными paired run IDs; all6^6 empirical paired-block bootstrap
exploratory95% nearest-rank mean intervals. Exchangeable-block assumption/n=6/fixed order/unmeasured thermal/power/
cache явно указаны. Нет p-values/multiplicity correction/timing exclusions/accepted overhead percentage.
All renderer threads/processes (включая spare), не browser/GPU/collector/harness. RSS sum может double-count shared
pages, не private heap/peak/leak. Stable PIDs/coarse CPU agreement обязательны; startup CPU unavailable, clocks не aligned.

**Финал:** `auxiliary-1794651983557-c494`, 36 passed integrity/finalized, 4608 jobs, 2322 local held SDK spans,
48 local cumulative points. Только full_export отправляет: 774 received spans +12 points; все before-finish exports=0.
Probe counts: disabled0, остальные258/run, всего7740 calls. Calibration CPU0.703792s/RSS+73.641MiB. Paired mean
selected-minus-disabled [exploratory95%], workload CPU / selected-finish CPU в ms:

- clock_probe: -4.644 [-14.062, 2.528] / +0.193 [0.064, 0.324];
- aggregate_only: +0.973 [-3.926, 4.546] / +0.685 [0.546, 0.823];
- spans_no_export: -3.028 [-13.664, 7.272] / +0.626 [0.331, 0.856];
- serialize_only: +8.527 [-9.715, 26.519] / +2.170 [1.940, 2.469];
- full_export: +6.275 [-5.911, 16.240] / +6.096 [5.705, 6.506].

Все workload CPU/body intervals пересекают ноль; это не speedup/equivalence/acceptable budget. Finish отличия
условны и включают measurement/UI/cleanup; не pure clock/network. Original serialize-only bodies94953–94967B/run,
none sent; full received94901–94955B/run. Byte equality внутри каждого run; между states разные IDs/kind resource/
timestamps, не byte-identical batches. Full экспортёр не получает дополнительную auxiliary serialization.
No-op timer может quantize0, не означает zero process cost. Все40 contrasts/paired endpoints сохранены в attachments.

**Проверено:** 95 JS +8 Python tests, typecheck/build pass. Real Observe/SDK semantics, public clock accounting,
parent-preserving byte equality, actual HTTP export/HTTP400 failure. 4 mutations пойманы: ignore probe clocks,
ignore serializer originals, ignore stock HTTP identity, ignore shared finish; sources restored до primary collection.
6 temporary-copy corruptions отклоняют SDK inputs/clocks/original bytes, process/HTTP receipt, OTLP, manifest,
frozen projection helper и missing membership; originals unchanged. Replay byte-identical, analysis SHA
`8849a5877baeb42c565440fd9b81c4732f52ca79b7ef27fac475773ea30d54b5`.
Старые A/B/CPU-source/trace-pipeline/serializer/metric-delivery/repeated-mode/burst hashes прежние. C regression
`cost-source-1794652146369-bbc0`: 9 fresh runs/90 actions/3 modes pass, disabled no SDK/export. Packed reader:
36 passed/144 explicit unavailable values/page errors0; final screenshots просмотрены. Development pilot и pre-final
validation отдельно; final protocol до сбора дополнительно фиксирует hashes Node projection/policy/backend helpers.
Primary runs не исключались и не выбирались повторно по timing.

Experiment commit `91c61ad` локален, remote отсутствует; raw reports ignored, сохраняем весь session.
Новых dependencies/native builds нет. Packed0.3.35 с installed-graph symlink, не clean install. Temporary collection
servers закрыты; viewer :4332 оставлен, старые viewers не менялись. AI review unavailable/timeout: hook сам продолжил fail-open, hooks не обходились.
**Дальше:** steady-state, monitor on-off и stripped-build comparison, затем overhead acceptance по явным требованиям.
Startup CPU, compression/wider retry faults, full F и native physical D/E/F открыты.

---

## Шестой шаг F — 14 ноября: настоящий synchronous burst из 128 jobs

Merge #109 подтверждён (`bf62563`); ветка `step-performance-burst-notes` от свежего origin/master.
**Чтобы** измерить burst без Playwright gaps между вычислениями, **сделали** отдельный `/burst.html`: один trusted
click выполняет 128 deterministic degraded jobs синхронно, без await/yield/per-job UI. App использует существующий
framework-independent Observe performance probe. Instrumentation в app/Observe, external process sampling/statistics
в harness, ingestion/archive в collector, Observer показывает прежний typed report. Runtime/dependencies монорепо
не менялись. [Метод, evidence и ограничения](research/performance-observability/F_BURST_STUDY.md).

Plain DOM entry не рендерит React. Endpoint — synchronous handler-body completed, не React Profiler commit/paint/INP.
Ранние C timings имеют другие endpoint/build и не являются matched control. Independent performance.now сохраняет
128 seed/checksum/job clocks и полный burst body, включая root/probe/timers/result-array work; DOM updates после
body timer. Diagnostic: 1 root + 128 children; production_like: 1 root и агрегаты; disabled: clocks/checksums/no-op
Observe, без SDK asset loading/export. Все modes на одном frozen artifact; это не monitor/stripped-build comparison.

Shared app/harness settings: queue 2048, batch 512, delay 30s, document-hide flush disabled, metrics interval 60s.
129-span trace ниже обоих limits; zero actual HTTP exports before finish проверено во всех runs. Это bounded many-span
burst, не saturation/max trace/loss-rate study или production defaults. После finish проверяются exporter failures,
затем capture finalize. Два final cumulative histograms: work count=128, interaction count=1; не подменяются и не
складываются как independent runs. Queue/drop/peak/startup CPU/accepted budget здесь unavailable, не fake zeros.

6 fixed mode permutations × fresh Chrome/profile/context = 18 runs, 768 jobs/mode; unit inference — run/block.
Все first/zero/quantized observations сохранены, timing exclusions нет. External SDK-free calibration: CPU 0.703755s,
RSS +73.641MiB для busy/page-touched retained64MiB. CDP+macOS ps snapshots дают отдельные workload/finish интервалы:
all renderer threads/processes (включая spare), без browser/GPU/collector/harness CPU. RSS endpoint sum может дважды
учесть shared pages, не private heap/peak/leak. Finish включает SDK shutdown/export, archive/download/UI/automation,
не pure network/SDK-flush CPU. App shutdown wall пересекается с finish; не складываем. Startup только ready host
wall; host/browser clocks не aligned. Stable PIDs/coarse CDP/ps agreement обязательны.

**Финал:** `burst-study-1794650515193-73b6`, 18 passed integrity/finalized, 2304 jobs, 780 spans и 24 metric points.
Burst body ranges disabled 978.1–995.2ms, diagnostic 986.0–997.8ms, production_like 980.7–999.6ms. OTLP bytes/run:
0 / 95676–95715 / 3924–3974, не полный HTTP/socket cost. 8 endpoints × 2 modes = 16 descriptive contrasts с точными
paired run IDs; все 6^6=46656 empirical paired-block bootstrap resamples, exploratory95% nearest-rank percentile
interval mean difference. Exchangeable-block assumption/n=6/fixed order/unmeasured thermal/power/cache явно указаны;
нет job pooling/p-values/multiplicity correction или overhead threshold. Selected-minus-disabled:

- workload CPU: diagnostic +13.671ms [6.666, 19.391], production_like +3.563ms [-3.636, 11.273];
- finish CPU: +7.330ms [6.590, 8.526] / +5.098ms [4.768, 5.605], включает external finish work;
- burst body: +7.233ms [1.717, 11.433] / +4.800ms [-0.217, 9.900];
- RSS sum after burst: +3.188MiB [1.656, 4.466] / +1.607MiB [-0.182, 2.745];
- app shutdown timer: +36.300ms [32.717, 40.800] / +27.433ms [25.867, 29.133].

Округлённые job-median contrasts=0 из-за quantization/малой выборки не означают zero cost. Disabled shutdown timer
измеряет no-op app flush и может дать measured0; это не SDK timing. Ни положительный diagnostic contrast, ни пересечение
нуля production_like не задают acceptable budget/causal population claim/equivalence/speedup.

**Проверено:** 90 JS + 8 Python tests, typecheck/build pass. Real installed Observe probe во всех modes проверяет
синхронность/128 calls/span counts/distinct histogram counts/first-zero retention. 4 mutations пойманы: потерять job,
accept untrusted click, ignore early export, ignore parent. Sources restored до финала. 6 temporary-copy corruptions
отклоняют job samples, process/HTTP receipt, OTLP, manifest, frozen build и missing membership; originals unchanged.
Replay byte-identical, SHA `6639af9f24a082dc9a18a245a6a3caf06433bf606e9728b02d88cb2c29c7c990`.
A/B/CPU-source/trace-pipeline/serializer/metric-delivery/repeated-mode old replay hashes прежние. C regression
`cost-source-1794650685588-8609`: 9 fresh runs/90 actions/3 modes pass, disabled no SDK/export. Первая отдельная
попытка `cost-source-1794650603119-e56b` отклонена RSS calibration до действий (runs=[]), сохранена incomplete,
причина не установлена. Regression retry не включён в final burst dataset. Pilot отдельно; primary timing runs
не исключались и не пересобирались по результату. Packed reader:18 passed/72 unavailable/page errors=0;
final analysis/UI screenshots просмотрены.

Experiment commit `66d86ca` локален, remote отсутствует; raw reports ignored, сохраняем весь session.
Новых dependencies/native builds нет. Packed 0.3.35 с installed-graph symlink, не clean install. Temporary servers
закрыты, saved viewer :4331 оставлен; старые viewers не менялись. AI review unavailable/timeout: hook сам продолжил fail-open; hooks не обходились.
**Дальше:** steady-state, auxiliary clock/aggregate/spans-without-export, monitor on-off и stripped-build comparison,
затем overhead acceptance по явным требованиям. Startup CPU, compression/wider retry faults, full F и native physical
D/E/F остаются открытыми.

---

## Пятый шаг F — 14 ноября: повторные сравнения режимов и неопределённость

Merge #108 подтверждён (`391e853`); ветка `step-performance-repeated-modes-notes` от свежего origin/master.
**Чтобы** перейти от functional gates к сравнению стоимости режимов, **сделали** внешний repeated study на прежнем
C degraded. Instrumentation/app не менялись; independent CPU/RSS и statistics — в harness, collector сохраняет
raw captures, Observer читает существующий typed report и проверенные attachments. Runtime/dependencies монорепо
не менялись. [Дизайн и все результаты](research/performance-observability/F_REPEATED_MODES.md).

6 блоков всех перестановок disabled/diagnostic/production_like: каждый mode дважды в каждой позиции, каждый ordered
within-block neighbour pair дважды. Порядок фиксированный, не randomized. 18 fresh Chrome/profile/context, один
production-profiling artifact, 30 trusted actions/run с requested 16ms gap, 250ms settling. Все первые/quantized-zero
samples сохранены, timing-based exclusions/reruns нет. Host action brackets показывают фактический cadence с
Playwright/UI/OS work; это не true burst, saturation или steady-state. Disabled оставляет Profiler/harness/no-op probe,
но не загружает SDK-bearing assets и не экспортирует. Stripped bundle/normal release React/monitor on-off не измерены.

SDK-free known-load calibration: 0.710172s renderer CPU, +73.609MiB endpoint RSS для busy/retained page-touched 64MiB.
Три external CDP+macOS ps snapshots дают два интервала: workload и отдельный finish. Все renderer threads/processes,
включая spare; browser/GPU/collector/harness CPU исключены. Stable PID set и coarse CDP/ps agreement обязательны.
RSS sum может дважды учитывать shared pages, не private heap/peak/leak. Workload включает scheduled trace export;
finish включает остаток SDK shutdown, automation/UI, archive finalization/download — не pure SDK flush CPU.
App shutdown timer пересекается с finish wall/CPU, интервалы не складываем. Startup CPU unavailable; navigation-to-ready
измерен только host wall. Handler-to-commit — Profiler callback, не paint/INP. Cross-clock alignment не заявлен.

Unit сравнения — независимый run paired by block, не 180 actions/mode. 7 endpoints × 2 selected modes = 14 contrasts,
в каждом все 6 paired differences и точные run IDs. Mean difference и exploratory 95% percentile interval получены
полным перечислением 6^6=46656 empirical paired-block bootstrap resamples; nearest-rank 2.5/97.5% endpoints.
Нет action-level pooling/seed/p-value/multiplicity-corrected significance или performance threshold. Exchangeable-block
assumption явно указан; n=6 sequential blocks, unmeasured thermal/power/OS caches/fixed order ограничивают inference.

**Финал:** `mode-study-1794649546330-cc4e`, 18 passed integrity/finalized, 540 actions, 540 spans + 36 metric points.
Histograms остаются одним cumulative checkpoint/run, не складываются как independent observations. Disabled OTLP=0;
diagnostic body bytes/run 65260–65389, production_like 44487–44608 (не полный HTTP/socket cost).
Selected-minus-disabled paired means [exploratory 95% interval]:

- workload CPU: diagnostic -0.697ms [-22.406, 21.079], production_like -9.290ms [-32.763, 12.042]; оба пересекают ноль;
- finish CPU: +5.639ms [4.874, 6.504] / +3.490ms [2.703, 4.310], со всем внешним finish work;
- RSS sum after workload: +4.646MiB [3.628, 6.013] / -1.107MiB [-18.208, 10.810];
- handler median: +0.100ms [0.100, 0.100] / +0.083ms [0.050, 0.100], близко к clock quantization;
- app shutdown timer: +36.367ms [32.100, 42.250] / +33.833ms [30.433, 39.833].

Negative differences/intervals crossing zero сохранены: это не доказательство speedup/equivalence/acceptable overhead.
Collapsed округлённый handler interval не означает точность до популяции. Все startup/workload wall contrasts в отчёте.

**Проверено:** 86 JS + 8 Python tests, typecheck/build pass. 4 mutations (bootstrap weights, conflated finish CPU,
wrong paired baseline, missing action receipt) пойманы, source restored до финала. 6 temporary-copy corruption checks
отклоняют action samples, process/action receipt, OTLP, manifest, frozen build и missing membership; originals unchanged.
Replay byte-identical, analysis SHA `0a1f487accccb8364c9bf31b967423ddb7469649930925cc612b0af8f297eae6`.
Старые A/B/CPU-source/trace-pipeline/serializer/metric-delivery replay hashes прежние. Сам новый study покрывает C
во всех modes/18 fresh runs, отдельный timing-selected regression не подмешан. Packed reader: 18 passed / 72 explicit
unavailable values (queue/drop, peak, startup CPU, accepted budget), page errors=0; final screenshots просмотрены.
Pilot отдельный; финальные запуски сохранены без исключений.

Experiment commit `178259a` локален, remote отсутствует; raw reports ignored, сохраняем весь session.
Новых dependencies/native builds нет. Packed 0.3.35 с installed-graph symlink, не clean install. Collection servers
закрыты, saved viewer :4330 оставлен; старые viewers не менялись. AI review unavailable/timeout: hook сам продолжил fail-open, hooks не обходились.
**Дальше:** steady/burst/large-trace, auxiliary modes, monitor on-off и stripped-build comparison, затем overhead
acceptance по явным требованиям. Startup CPU, compression/wider retry faults, full F и native physical D/E/F открыты.

---

## Четвёртый шаг F — 14 ноября: metric reader, реальные retry и ошибки доставки

Merge #107 подтверждён (`ef5b8bd`); ветка `step-performance-metric-delivery-notes` от свежего origin/master.
**Чтобы** проверить метрики при сбоях перед overhead comparison, **сделали** отдельный `/metric.html` в experiment
repo с upstream SDK metrics 2.11 PeriodicExportingMetricReader и stock browser OTLPMetricExporter 0.222.0.
Instrumentation остаётся в app/Observe, HTTP fault control во внешнем harness, ingestion/archive в collector,
Observer показывает существующий scenario report. Runtime/dependencies монорепо не менялись.
[Полный метод и evidence](research/performance-observability/F_METRIC_DELIVERY_GATE.md).

Reader interval=30s, timeout=6s; exporter timeout=5s. Initial provider.forceFlush, затем общий finish ждёт его и
делает provider.shutdown с повторным сбором. Это не natural periodic tick study. 8 значений 1..8 записываются в
cumulative counter (36) и histogram (count=8, sum=36, min=1, max=8). Два checkpoints имеют разные end timestamps,
но содержат те же underlying records: counts/values **не складываются**. Public wrapper сохраняет selectors,
SDK input witnesses, callback/error/times/pending/duplicates. Private queue/delegate не читаются и не патчатся.
Offline public serializer должен воспроизвести каждый исходный HTTP body; query points сверяются по resource,
scope, typed attributes, exact timestamps, values и histogram buckets. Transformer/build/source identity сохранены.

В установленном SDK reader forceFlush может разрешиться после callback failure. Поэтому flushError отдельно от
persistent delivery-error ledger. Даже успешно завершившийся shutdown не стирает прежнюю ошибку. Concurrent finish
разделяет один Promise; held gate проверяет initialSettled=false, phase=draining и 1 pending HTTP до release.
Shutdown export не может опередить callback начальной отправки. No metric queue/drop source — explicit unavailable.

**Финал:** `metric-1794646414485-258d`, 5 fresh Chrome/profile/context, fixed functional order:

- disabled: SDK не инициализируется/не загружается, HTTP/received=0; SDK counters/timing unavailable;
- healthy: 2 exports / 2 HTTP / 4 received metric points, passed;
- retry: HTTP503 + CORS-exposed Retry-After: 1 на первой попытке каждого body, затем HTTP200; 2 exports / 4 attempts /
  2 retries / 4 received points, passed; исходные и retry bytes совпадают;
- rejected: HTTP400 ×2, 2 callback failures, received=0, report failed / archive unfinalized, хотя flushError=null;
- held: response держится до внешней проверки finish barrier; 2 exports / 4 received points, passed.

Wire/received bytes healthy 2356/2356, retry 4688/2344, rejected 2362/0, held 2338/2338. Retry gaps на host clock
1008.742/1003.539ms; это 2 controlled observations, не backoff distribution. Finish remaining-drain+shutdown
44.9/2041.3/5.0/31.0ms; timer начинается при finish, не при первом export. Callback latency включает SDK/HTTP/fault/
receiver/scheduling; cross-clock alignment и pure-network cost не заявлены. Browser JSON uncompressed;
headers/preflight/socket cost исключены. Это functional validation, не overhead budget/CPU/RSS study.

**Проверено:** 82 JS + 8 Python tests, typecheck/build pass. Real upstream reader failures/held callbacks,
actual HTTP receiver, shared shutdown и fixture replay покрыты тестами. 4 mutations пойманы: стереть delivery
errors, убрать общий finish, игнорировать checkpoint identity, сломать temporality selector. Sources restored до
финала. 6 temporary-copy corruptions отклонены: SDK input/callbacks, wire, HTTP receipt, upstream retry source, OTLP,
missing membership; originals unchanged. Replay byte-identical, SHA
`8a107742ae5ac774366d9913b231ed58fd414d22b2e03c9833a64722cfa93ae9`.
Старые A/B/CPU-source/trace-pipeline/serializer hashes прежние. C regression `cost-source-1794646429706-f2c0`:
9 fresh runs / 90 actions / 3 modes pass, disabled SDK loading/export отсутствует. Packed Observer states
passed/passed/passed/failed/passed, page errors=0; final screenshots просмотрены. Первый pilot обнаружил typed
attributes projection mismatch, исправлен до финала; successful development pilot сохранён отдельно.

Experiment commit `4203cfa` локален, remote нет; raw reports ignored, сохраняем весь session.
Новых dependencies/native builds нет. Packed backend 0.3.35 с installed-graph symlink, не clean install.
Temporary collection servers закрыты; viewer :4329 оставлен, старые viewers не менялись. AI review unavailable/timeout: hook сам продолжил fail-open; hooks не обходились.
**Дальше:** repeated F mode/steady-burst/auxiliary/monitor on-off с независимыми CPU/RSS и stripped-build comparison,
затем overhead acceptance по явным требованиям. Compression, retry exhaustion/network abort/429/full 5xx matrix
не измерены. Полный F и native physical D/E/F остаются открытыми.

---

## Третий шаг F — 14 ноября: отдельный serializer и штатная доставка

Merge #106 подтверждён (`0c93c14`); ветка `step-performance-serializer-notes` от свежего origin/master.
**Чтобы** получить вспомогательные данные о сериализации до overhead study, **сделали** `/serialize.html` в отдельном
experiment repo. Public OTel JsonTraceSerializer вызывается 20 раз, затем неизменённый OTLPTraceExporter отправляет
тот же batch ended SDK spans. Instrumentation остаётся в app/Observe, HTTP harness снаружи, ingestion/archive —
в collector, Observer показывает существующий typed report. Runtime монорепо не менялся.
[Метод и границы](research/performance-observability/F_SERIALIZER_GATE.md).

4 matched blocks × compact/large с чередованием позиции = 8 fresh Chrome processes. Compact: 8 spans, large: 128.
Все 20 samples/page сохранены, включая первый и quantized zeros; это 4 независимых запуска/profile, не 80.
Serializer timer охватывает public SDK projection/JSON stringify/UTF-8 encoding. Проверка байтов и копирование
вне этого timer; input witness/base64/download/shutdown вне измеряемых фаз. Spans — входные fixture records:
их creation intervals **не** обозначают serialization/export. Rehydration ограничена этой ended-root/no-links/
no-tracestate fixture. Auxiliary body = stock HTTP body = offline upstream serialization, byte-exact.
Private exporter/delegate не патчится, transport не заменяется, внутри stock call нет добавленной сериализации.

Отдельные external CDP/macOS ps snapshots окружают whole serializer phase и whole export phase, после независимой
SDK-free busy/64MiB calibration. CPU включает all renderer processes/threads и byte-check/automation/acquisition;
это не per-call serializer CPU. RSS — сумма endpoint residency, shared pages могут учитываться повторно;
не private heap/peak/leak. В первой фазе 20 вызовов, во второй один export: totals не overhead ratio.
Fixed phase order прогревает data/code перед exporter. Stock callback включает собственную сериализацию, HTTP,
receiver и scheduling; разность с auxiliary timer не является pure network time. Cross-clock alignment не заявлен.

**Финал:** `serializer-1794644023258-125f`, 8 passed/finalized, 160 auxiliary calls, 544 уникальных spans доставлены.
Body compact/large: 6389 / 317191 B. Serializer run medians: compact 0.1ms во всех 4 запусках, large 1.7/1.6/1.6/1.6ms;
first calls 0.7–0.9 / 2.9–4.1ms; stock callback 18.6–37.6 / 32.5–40.2ms. Whole serializer-phase CPU compact
0.007569–0.009065s, large 0.109125–0.113969s; export-phase 0.004431–0.006237 / 0.017287–0.018643s.
Это локальные auxiliary observations, не production overhead budget.

**Проверено:** 76 JS + 8 Python tests, typecheck/build pass. 4 mutations пойманы: потерять first sample, игнорировать
stock bytes, смешать CPU phases, игнорировать offline equality. Sources restored до финального сбора. 6 corruption
checks на temporary copy отклоняют input/timings, auxiliary bytes, stock bytes, process receipt, OTLP и missing
membership; originals unchanged. Replay byte-identical, SHA
`1ac1397a2a471303f0d3a601708d7b33700deed6f0ca7ce3c2b6bd2d1fb0524e`.
Старые A/B/CPU-source/pipeline replay hashes прежние. C regression `cost-source-1794644083969-412d`: 9 fresh runs,
90 actions, 3 modes pass; disabled не загружает SDK и не экспортирует. Packed reader: 8 passed rows, 16 explicit
unavailable values (pure network/accepted budget), page errors=0; final screenshots просмотрены. Development pilot отдельно.

Experiment commit `c6494a3` локален, remote отсутствует; originals ignored, сохраняем весь session.
Pinned public experimental `@opentelemetry/otlp-transformer@0.222.0` стал direct experiment dependency; уже был
transitive installed, offline lock update не менял installed graph. Native builds/monorepo dependencies не менялись.
Packed 0.3.35 с symlink на installed dependencies, не clean install. Temporary servers закрыты, viewer :4328 оставлен.
AI review unavailable/timeout: hook сам продолжил fail-open, hooks не обходились.
**Дальше:** metric-exporter/retry/compression validation, repeated modes/auxiliary/monitor on-off/stripped builds,
затем согласование overhead budget по измеренным данным. Full F и native physical D/E/F остаются открытыми.

---

## Второй шаг F — 14 ноября: настоящие SDK queue/drop/export counters

Merge #105 подтверждён (`3a654df`); ветка `step-performance-pipeline-notes` от свежего origin/master.
**Чтобы** проверить счётчики потерь/экспорта до overhead comparison, **сделали** отдельный `/f.html` в experiment
repo с upstream OTel SDK 2.11 BatchSpanProcessor/OTLP exporter. App собирает SDK self-observation, public exporter
wrapper отслеживает вызовы/callbacks, внешний HTTP gate удерживает ответы или возвращает HTTP400, packed backend
принимает/архивирует, Observer показывает существующий typed scenario report. Instrumentation в UI не переносилась;
Observe/Observer runtime и dependencies монорепо не менялись. [Полный gate](research/performance-observability/F_PIPELINE_GATE.md).

Параметры намеренно тестовые: queue capacity 16, batch 4, exporter concurrency 16, schedule 30s, exporter/processor
5/5.5s timeout. Это не production defaults и не observed production loss rate. Real ManualReader/MeterProvider
получает SDK `.queue.capacity`, `.queue.size`, `.processed`, error.type=queue_full/export errors. Private fields
не читаются, queue/transport не переписываются. Original cumulative snapshots — sidecar artifacts; capture
metricPoints=0 ожидаемо. SDK code/build/maps сохранены, runtime selfObs config проверен реальными тестами.

Перед shutdown ждём queue forceFlush **и все** ранее начатые exporter callbacks; concurrent finish разделяют одну
операцию. Предшествующая отправка может пережить queue flush; предшествующая ошибка может завершиться раньше flush.
Delivery-error ledger поэтому отдельно от SDK flushError. Exporter event order восстанавливает in-flight high-water;
queue high-water — только max двух наблюдений, lower bound. SDK queue excludes in-flight. Callback latency включает
transport/намеренное ожидание/receiver; synchronous exporter call не называется isolated serialization. Flush включает
drain/self-metric collection/shutdown; durations пересекаются, не складываются. Cross-clock alignment не заявлен.

**Финал:** `pipeline-1794641370737-5d72`, 4 fresh Chrome/profile/context функциональных cases, не timing study:

- disabled: нет SDK imports/initialization, produced/OTLP=0; SDK queue/drop/flush unavailable, не fake measured zero;
- healthy: 8 produced / 8 received, drops=0, passed;
- overflow: 40 produced, queue=16, 20 queue_full drops, 20 received; incomplete/unfinalized;
- rejected: 8 failed spans, HTTP400 ×2, 0 received; failed/unfinalized.

Overflow gate ждёт 5 pending четырёх-span HTTP batches и app phase=draining до release; same finish Promise проверен.
Produced IDs = dropped + failed + successful; exported IDs/batches/raw wire/received IDs и body bytes сверены.
Healthy/overflow/rejected wire bytes 4536/11375/4546, received bytes 4536/11375/0; headers/preflight/socket не включены.
Max in-flight 8/20/4; final observed queue=0. Drain/collection/shutdown 50.1/100.4/1.5ms — controlled local receipts,
не exporter-overhead estimates. Rejected SDK flushError=null, но deliveryError хранит обе реальные HTTP400 ошибки.
Fault-validation pass не подменяет actual incomplete/failed delivery; reader показал правильные 4 states.

**Проверено:** 71 JS + 8 Python tests pass, typecheck/build pass. 4 mutations (убрать callback barrier, сменить
capacity, насильно сделать incomplete→passed, игнорировать queue_full) пойманы; sources restored до сбора.
6 temporary-copy corruption checks отклоняют SDK/exporter samples, wire, HTTP log, upstream SDK source, OTLP и
missing membership. Replay byte-identical, analysis SHA
`4d1d9702c4e7a11fce895119156a4853d46748d0d31e1f9c80821f2e8dfa18a9`. Старые A/B/CPU-source replay hashes прежние.
C regression `web-scenario-1794641490889-dc8afa` на новой сборке pass. Packed Observer states checked, page errors=0;
final screenshots просмотрены. Ранний pilot не прошёл property-order сравнение manifest; заменено на deep equality.
Development captures отдельно; disabled flush placeholder перед финалом заменён на explicit unavailable.

Experiment commit `d1a0e0e` локален, remote отсутствует. Новых dependencies/native builds нет. Packed 0.3.35 backend
с installed-graph symlink, не clean install. Temporary collection servers закрыты, saved viewer :4327 оставлен.
AI review unavailable/timeout, hook сам продолжил fail-open; hooks не обходились. **Дальше:** isolated serialization/
export phase costs, metric-exporter/retry validation, затем repeated modes/auxiliary/monitor on-off/stripped build
с независимыми CPU/RSS. Полный F, acceptable overhead budget и native physical D/E/F остаются открытыми.

---

## Первый шаг F — 13 ноября: независимые renderer CPU/RSS

Merge #104 подтверждён (`c5449a8`); ветка `step-performance-cost-source-notes` от свежего origin/master.
**Чтобы** получить независимые от Observe process cost sources до полного overhead study, **сделали** external
CDP/macOS ps adapter и source gate на существующем C без изменения app/Observe/Observer runtime. CPU — cumulative
seconds всех threads всех renderer-процессов одного fresh dedicated Chrome, включая spare/default; browser/GPU/
collector/harness исключены. RSS — endpoint sum из ps, 1024-byte units проверены по установленному man ps; shared
pages могут учитываться повторно. Это не private heap, peak memory, allocation volume или точный CPU одного tab.
Контракт: [F process sources](research/performance-observability/F_PROCESS_SOURCES.md).

Raw CDP process lists/ps stdout/projections и monotonic acquisition brackets сохранены. Invalid/missing source,
PID churn, backwards CPU/clocks, противоречивые units/projections отклоняются. CDP/ps CPU delta agreement — coarse
sanity bound max(50 ms, 25%), не accuracy estimate; источники читаются последовательно. Snapshot wall latency
6.18–22.68 ms, это не измеренная monitor distortion. CPU endpoints лежат внутри сохранённых host brackets;
workload wall включает Playwright gaps/React/UI, не называется CPU time. Отрицательный RSS change сохраняется.

**Калибровка:** отдельная SDK-free страница, ≥700 ms busy и удерживаемый page-touched Uint8Array 64 MiB; predeclared
response gates CPU ≥.2s и RSS rise ≥32 MiB. В финале CPU .710990s CDP / .71s ps, RSS +77168640 B (73.59 MiB).
Это проверка реакции источника, не точности/бюджета. После successful pilot — отдельная final session
`cost-source-1794606600135-3f62`: 3 Latin-rotation блока × disabled/diagnostic/production_like, 9 fresh Chrome
processes/profiles/contexts, по 10 trusted actions C degraded, zero warmup exclusion. Одна profiling сборка,
1280×800/DPR1, no requested CPU/network throttling; thermal/power/OS cache не контролировались.

**Получили:** renderer CPU disabled .214333/.209836/.209145 s, diagnostic .268598/.295093/.211172 s,
production_like .210903/.212103/.214021 s. Endpoint RSS after 279.08–279.98 / 281.19–281.42 / 281.52–282.98 MiB.
Медленные diagnostic/flush runs не исключались. App shutdown/flush после второго process snapshot, 0.1–0.2 /
32.0–97.4 / 26.5–36.4 ms; это не pure serialization cost. Browser POST body counts/bytes совпали с capture,
received bytes 0 / 23822–23873 / 17016–17032 B, не HTTP/socket totals. Finalized populations 0/20/10 spans,
0/3/3 metric points; каждый enabled final histogram count=10. Disabled не запрашивает source-map-indexed SDK
assets и не экспортирует. Captures остаются experiment=C, отчёт явно обозначает F prerequisite.

**Проверено:** 64 JS + 8 Python tests pass, build/typecheck pass. 4 mutations пойманы: неверные RSS units,
отключённый calibration CPU gate, разрешить disabled SDK loading, игнорировать span count. Code восстановлен до
сбора. 6 corruption checks на временной копии отклоняют calibration/process receipt/app samples/map/OTLP/membership.
Originals не менялись. Raw replay byte-identical, analysis SHA
`d79213b4e8a70d716616b696d9acf9e8a64aa7e2d70eb1801d5accfd812101fd`. Старые A/B replay hashes прежние.
Packed Observer browser проверил 9 passed rows, 18 explicit unavailable queue/drop/peak-memory values, page errors=0;
final screenshots просмотрены. Temporary measurement servers закрыты; saved viewer на :4326. Backend прежний packed
0.3.35 с installed-graph symlink, не clean install. Новых dependencies/native changes нет.

Experiment commit `bbc1bf0` локален, remote отсутствует. AI review unavailable/timeout, hook сам продолжил fail-open;
hooks не обходились. **Дальше:** producer queue/high-water/drop/serialization/export/flush accounting и deliberate
saturation/failure gate; затем steady/burst, independent monitor on/off, auxiliary modes/stripped build и run-level
uncertainty. Overhead percentage/budget не объявлен; полный F, native CPU/memory/presentation и D/E/F physical
acceptance остаются открытыми.

---

## Эксперимент B — 13 ноября: реальные JS-байты и стоимость старта

После merge #103 (`67ea8ec`) создана свежая ветка `step-experiment-b-notes`. **Чтобы** проверить зависимость
размера от времени выполнения, **сделали** B в отдельном experiment repo: один production-profiling artifact,
две runtime-конфигурации selected startup work (16/6000 redundant passes), одинаковый checksum. Допуск 2% для
шести byte measures и минимум 50 ms для paired compute/readiness gaps зафиксированы до сбора. Четыре matched
блока с чередованием порядка, fresh Chrome/process/context на condition, один startup без warmup exclusions.
Два gated CPU/timeline запуска исключены из primary comparison. Отрицательный результат не скрывается.
Полный протокол/данные/границы: [B gate](research/performance-observability/EXPERIMENT_B_GATE.md).

**Получили:** final session `bundle-b-1794566743221-443a`. Все 18 загруженных JS ресурсов имеют одинаковые hashes;
во всех primary pairs raw/decoded 368651 B, gzip/encoded 117765 B, Brotli artifact 112098 B, browser transfer
123165 B — разница 0%. Server сохраняет реальные gzip/Brotli bytes и SHA; Network cache flags/no-store/Content-Length
и ResourceTiming проверяются совместно. Brotli не передавался; transferSize содержит browser header accounting,
это не число socket bytes. OS filesystem cache не сбрасывался, thermal/power unmeasured, CPU/network throttling
не запрашивался. Desktop/DPR1/1280×800 одинаковы, вывод локальный описательный.

Selected compute baseline 1.4–3.2 ms, degraded 348.7–354.3 ms; navigation→first App.useLayoutEffect baseline
82.2–146.3 ms, degraded 424.4–448.1 ms. Paired compute gaps 345.5/348.2/352.9/349.6 ms, readiness gaps
296.1/334.3/365.9/344.2 ms. Long Tasks/LoAF 0/0 против 1/1 на каждом primary page. Module→ready сохраняется
отдельно; включает SDK/manifest/capture-control и React scheduling. Ни один elapsed endpoint не назван total
bundle CPU/parse time, paint или INP. CDP diagnostics: max RunTask 7.784/355.534 ms, 18/318 CPU samples mapped
к `src/load-workload.ts`; samples не CPU duration, clock alignment с OTLP не выдумывается.

**Проверено:** 57 JS + 8 Python tests pass, build/typecheck pass. Четыре mutations пойманы: игнорировать encoded
body size, disk cache, насильно сделать comparison valid, приписать другой CPU source. Исходники восстановлены до
финальных замеров. Шесть corruption checks на временной копии отклоняют gzip body/samples/Network/source map/OTLP/
missing membership. Оригиналы не менялись. Replay byte-identical, analysis SHA
`8d8894ac07683ce3c69a12c806b22b80db2a7e51f86037c465b2ad36b5255d82`. Старый A replay сохраняет прежний SHA.
C regression `web-scenario-1794566774159-a535ac` pass на новой общей сборке. Packed Observer browser проверил
10 passed rows, 4 explicit unavailable gated readiness values, page errors=0; screenshots просмотрены. Backend
тот же packed 0.3.35 с installed-graph symlink, не clean install. Report доступен на отдельном :4325; временные
measurement servers закрыты. Instrumentation в app/Observe, ingestion/archive в backend, Observer только показывает.

Три неполных пилота сохранены отдельно: trace >64 MiB; слишком узкие categories без RunTask; неправильный уровень
чтения gauge attributes в анализаторе. Исправления покрыты тестом/успешным two-block pilot до final collection.
Новых dependencies/native builds нет. Experiment commit `2239d0c` локален, remote отсутствует. AI review hook сообщил
unavailable/timeout и сам продолжил fail-open; hooks не обходились.

**Дальше:** отдельный web F gate: независимые CPU/memory и disabled/diagnostic/production-like, export/queue/drop/
flush cost. Native physical presentation и repeated-device D/E/F acceptance остаются открытыми.

---

## Эксперимент A — 13 ноября: Lighthouse load score и последующий input

**Чтобы** проверить A по заранее заданному протоколу, **добавили** отдельный `/a.html` в experiment repo: одна
production-profiling сборка, одинаковое начальное содержимое, selected work отсутствует при mount. После trusted
click baseline/degraded выполняют 16/6000 redundant passes с одинаковым checksum. App-local web bootstrap получил
optional experiment/source identity; C сохраняет прежние defaults. Observe/Observer/receiver runtime в монорепо не
менялись. Полный протокол/результаты: [A gate](research/performance-observability/EXPERIMENT_A_GATE.md).

Четыре matched блока, чередование порядка, три клика без warmup exclusions. Load и interaction — отдельные fresh
Chrome/profile с одинаковыми executable/flags/UA/1280×800/DPR1 и без запрошенного CPU/network throttling; Lighthouse
provided desktop. Navigation не нажимает кнопку и пропускает capture-control request. Две дополнительные profiled
диагностики исключены из primary comparison. Fixed criteria: все paired score gaps ≤5 points, все scores ≥90, каждый
paired handler median gap ≥50 ms. Отрицательная гипотеза остаётся demonstrated=false, не превращается в lost data.

**Получили:** session `load-a-1794560947170-6c40`, все 8 load scores 100/100. Baseline handler→commit run medians
1.6–2.2 ms; degraded 203.0–215.8 ms. Paired gaps 214.2/200.8/213.3/213.6 ms. Actual page-lifecycle web-vitals INP
baseline 16 ms, degraded 296/224/216/232 ms. Browser Long Tasks/LoAF 0/0 против 3/3 на каждом primary page. Это
локальное описательное наблюдение controlled workload, не mobile/field score и не population significance.

App handler/Profiler endpoint не подменяет Event Timing или INP. После finalize — настоящая navigation в about:blank;
visibilitychange-hidden отправляет loopback receipt, с run/timeOrigin/loss checks. Synthetic hidden events не используются.
Raw Event Timing threshold 16 ms и supported/unsupported distinction сохранены. CPU diagnostics дали 4/490 samples,
сопоставленных через source maps именно с `src/load-workload.ts`; max main-thread RunTask 6.891/216.968 ms. Их timing
не входит в primary distributions. Trace marks остаются в CDP clock, epoch alignment/CPU duration не выдумывается.

**Проверено:** 49 JS tests + 8 Python pass, web typecheck/build pass. Четыре mutations (игнорировать throttling,
сфабриковать INP из handler, насильно подтвердить hypothesis, приписать чужие CPU frames) пойманы; code restored до
финального сбора. Шесть corruption checks на временной копии отклоняют изменённые LHR/samples/lifecycle/source-map/
OTLP и missing run membership; original files не менялись. Frozen replay byte-identical, analysis SHA
`35f4c6c3402c652fea10a4e3d39b4726ef3cb42d442ae1447ce3da7fba0ce02f`. Raw reports/metrics, lifecycle receipts,
source/build/lock/maps, OTel archives, CDP trace/CPU profiles, standalone JSON/HTML и screenshots сохранены.

Packed Observer показал все 10 result rows, browser page errors=0; standalone analysis screenshot просмотрен.
C regression `web-scenario-1794561202710-7ff5f9` на той же новой сборке pass: прежние checksum, 6 spans/3 metric points.
Прежние C/native archives не менялись; 2-block A pilot отдельно. Пилотный trace не содержал RunTask в выбранных
categories; перед финальным сбором добавлены explicit toplevel/disabled timeline и source-map CPU verification.
Lighthouse/launcher/trace-mapping — pinned dev deps, web-vitals — pinned app dep. Packed backend прежний, dependencies
через installed-graph symlink, не clean install. Временные measurement/browser/receipt servers закрыты; saved report
доступен на отдельном :4324. Native/Xcode в этом web-шаге не проверялись.

Experiment commit `9b634e3` локален (remote у repo отсутствует). AI review hook сообщил unavailable/timeout
и сам продолжил fail-open; hooks не обходились.

**Дальше:** B — заранее определить tolerance для размера, сохранить реальные bundle/compressed/transfer/cache bytes
и сравнить повторные startup/readiness/execution distributions. Physical native presentation и D/E/F остаются open.

---

## Maestro — 13 ноября: настоящий iOS UI flow и общий JSON report

**Чтобы** запускать native-сценарии внешним runner и читать их рядом с web reports, **добавили** в отдельный
experiment repo Maestro flow для существующего cadence workload. Orchestrator запускает fresh Release Simulator
process с autoRun:false; Maestro проверяет run ID, нажимает реальную кнопку и ждёт completion. В host добавлены
стабильные accessibility IDs/status и optional validated protocol hash. Observe API, instrumentation и Observer
runtime не менялись; используется прежний packed scenario reader. Контракт: [Maestro gate](research/performance-observability/MAESTRO_GATE.md).

Adapter проверяет single-flow JUnit population/status/run property и command evidence через исходный artifact
manifest: completed matching app/run config, actual tap и completion assertion. Затем проверяет app receipt/source/
protocol/variant/mode, 2 spans/4 metric points, 16 JS samples/checksum и повторно анализирует raw CADisplayLink +
clock pairs. Native hitch count остаётся null/unavailable. Наличие Maestro XCTest driver не является XCTHitchMetric
measurement. Receipt writes coalesce identical concurrent retries; conflicting bodies/disk errors не заменяют evidence.

**Проверено:** 42 JS tests и 8 Python tests pass, web typecheck/build и native Release build pass. Четыре mutations:
потерять JUnit run association, игнорировать runner failure, принимать конфликтующий receipt, принимать failed command
как completed — пойманы, код восстановлен. Mutation concurrency test сначала ожидал собственный unreleased gate;
исправлен и повторён до финальных runs. Промежуточные sessions сохранены как pilots, итоговая пара снята отдельно.

Финальные `maestro-1794559097407-1a14dc` → passed/exit 0 и `maestro-1794559119640-609fd2` → failed/exit 1 при реальном
неверном UI completion assertion. Оба OTLP archives finalized, 2 spans/4 metric points, 16 JS samples. В каждом 72
native callbacks, условно внутри JS body — 22/21 по constant-offset model; max JS timer lateness 364.1/361.7 ms —
описательные значения functional smoke, не performance/overhead acceptance. Source SHA
`09ddd01fa8551dc5e73fdb035591bfdc8bdb45216926a57d9f4ee277f13b63d1`, bundle SHA
`ad3d8e5d3bac2948af9376839222a2fcc1de7d18b2b1f2386e9777af3f42c119`. Исходные JUnit/commands/artifact manifests,
Maestro/XCTest/simulator logs/screenshots, app receipts, native .app, prepared source manifest и matching source bodies,
runner/flow source, inventories и raw OTLP сохранены. Observer browser показывает правильный status и unavailable,
page errors=0; screenshot просмотрен. Native bootstrap regression `ios-bootstrap-1794559241499` на том же artifact:
0/4/2 spans и 0/4/4 metric points в disabled/diagnostic/production_like, pass.

Первый Maestro flow реально прошёл, но JUnit exporter оставил `${RUN_ID}` буквально: строгий adapter корректно
оставил incomplete. Исправлено генерацией concrete flow с actual run ID; checks не ослаблены. Maestro 2.12.1 и
Temurin Java 21 скачаны с official endpoints в /private/tmp с archive hash checks; глобальные PATH/JVM не менялись.
Новых npm dependencies нет. Packed backend прежний, dependencies через installed-graph symlink, не clean install.
Временные runner/browser/receipt servers закрыты; отдельный read-only просмотр отчёта оставлен на :4323, web на :4322.

Experiment commit `56ff991` локален (remote у repo отсутствует). AI review hook сообщил unavailable/timeout и сам
продолжил fail-open; hooks не обходились.

**Дальше:** эксперимент A через Playwright с заранее определённым interaction endpoint и повторными matched runs;
затем B и native-план. Physical hitch/presentation, calibrated clock precision/drift и D/E/F acceptance остаются open.

---

## Отчёты сценариев — 13 ноября: Playwright → JSON → Observer

**Чтобы** автоматизировать эксперименты через внешние runners и видеть результаты в одном месте,
**добавили** `observe.scenario-report/v1` рядом с прежним comparison contract. `PerformanceReport` type сохранён;
новый `ExperimentReport` — union comparison/scenario. Backend проверяет schema, artifact/manifest hashes, raw OTLP
replay и run/variant/mode/protocol association. Observer показывает checks, passed/failed/incomplete, source/unit,
null с причиной вместо ложного zero и ссылку в run timeline. Schema допускает Playwright/Maestro; Maestro flow/adapter
ещё не реализован. Контракт и команды: [scenario reports](research/performance-observability/SCENARIO_REPORTS.md).

В отдельном experiment repo runner на Playwright library выполняет три baseline/diagnostic действия существующего
production-profiling React Web приложения. Проверяет run/protocol, checksum, page errors, finalization и ожидаемые
6 spans/3 metric points. Сохраняет original samples, normalized result/protocol, source/build snapshots с hash index,
HEAD/dirty identity, trace.zip и app/Observer screenshots. Время приложения берётся из app-owned performance.now →
Profiler callback, не из длительности runner click/wait. Presentation явно unavailable. Collector launcher получил
optional report directory; Observe/app instrumentation и OTLP ingestion не менялись.

**Проверено:** 786 Observer tests pass (4 skipped), 36 experiment tests pass, typecheck/build обоих проектов pass.
Два backend mutations (убрать unavailable consistency, убрать hash validation) и checksum mutation в runner пойманы;
код восстановлен. Финальный packed backend/UI проверен Chrome: `web-scenario-1794557695710-194ff3` → passed;
`web-scenario-1794557699780-8fce26` с намеренно неверным expected checksum → failed в JSON/UI, exit 1 при finalized
capture. Browser page errors=0. Оба имеют исходные artifacts/screenshots; source snapshot фиксирует dirty checkout,
один HEAD не выдаётся за полную идентичность исходников. Прежний frozen comparison `hook-repeats-03` (27 runs/9 groups)
прошёл API/archive regression и browser UI (9 rows, page errors=0). Старые sessions не менялись. Новых dependencies нет;
tarball extracted с symlink к установленному dependency graph, не clean install. Временные runner/regression servers
закрыты. Sandbox отказал npm cache/loopback listen: использованы tmp cache и разрешённый запуск серверов. Pre-capture
pilot с пустым backend path сохранил runner-error; финальные runs используют явно выбранный packed backend.

**Дальше:** Maestro flow для существующего iOS workload и адаптер исходных reports в тот же contract; затем повторные
web A/B и matched native эксперименты. UI pass не закрывает physical hitch/presentation, statistical или overhead gates.
Arbitrary log/HTML reader, uploads и attachment download API в этот шаг не входят.
Experiment commit `fabfe0f` локален (у repo нет remote). AI review hook сообщил unavailable/timeout и сам
продолжил fail-open; hooks не обходились. Для просмотра нового report поднят отдельный packed collector на :4322.

---

## Системный gate экспериментов — 12 ноября: Instruments на Simulator

**Чтобы** проверить JS/native workload внешним системным инструментом, **записали** настоящий Animation Hitches
probe и два Time Profiler + Points of Interest диагностических запуска. Animation Hitches завершился exit 2:
`Hitches is not supported on this platform`. Исходные .trace/log/TOC сохранены, hitch count/ratio остаются unavailable,
не zero. Наличие XCTHitchMetric в локальном SDK проверено, XCTest не запускался. Physical hitch/presentation gate
остаётся открытым. Полный контракт: [system profiler gate](research/performance-observability/IOS_SYSTEM_PROFILER_GATE.md).

В отдельном experiment repo добавлены opt-in CadenceWindow/NativeCallback/JSWorkBoundary signposts с run ID, index
и native time. Native bracket включает bridge handoff/queue overhead, не подменяет selected-body span/CPU duration.
App signposts происходят из того же callback source, что buffer; сравнение подтверждает external recording/export,
не даёт второй compositor sensor. Time Profiler CPU sampling — отдельный system source. Observe/collector/storage/
Observer boundary сохранён; в монорепо меняются только docs, Observer runtime не тронут.

Session `reports/ios-system-1794455821579`: 51 idle / 85 blocked callbacks полностью совпали с system signposts,
внутри native bridge bracket — 0 / 35 callback events и 1 / 588 running JS/Hermes samples. Native bracket duration
0.408584 / 589.489583 ms включает handoff overhead. По одному profiled run на condition; статистика/overhead/
physical performance не заявляются. Source SHA `d1741c309ff7b3ebbd2ec01795a11bef529fceedf29ae3bac0ed3c4285ac9818`,
bundle SHA `6a0f867972bb98123692eb4ade836c88f8ee523b82524b1c297d23752bcb6c84`. Native .app/dSYM, matching source
body, raw captures, .trace/XML, build/backend identities и анализ JSON/HTML/screenshot сохранены. Packed backend
прежний с symlink installed dependencies, не clean install. Observer принимает соответствующий OTLP без изменений.

**Проверено:** 34 JS tests + 6 Python parser tests pass, web typecheck/build и native Release compile/link pass.
Три mutations (unsupported→zero, игнорировать callback population, принять foreign run) пойманы, код восстановлен.
Async-marker rejection test подтверждает cleanup без success. Typed XML scalar values/ID refs не заменяются localized
fmt strings; process/run/source/interval pairing/native timestamps/population/CPU проверяются. Повторный анализ
byte-identical, SHA `bd19dd0f7eff713b39e2757dfe31ff958a58896ea0e78d31cb1c9fa1adfd6e75`. Standalone timeline проверен
в браузере: два panels, actual timestamps, unsupported text, page errors=0; screenshot просмотрен (favicon 404 отдельно).

Пилоты с capture HTTP 400 из-за boolean label исправлены по реальному string-label schema с contract assertion;
нормальный завершённый launch target Instruments теперь допускает следующий terminate с "found nothing to terminate".
Пилоты сохранены отдельно. Регрессии `ios-cadence-1794456172771` и `ios-bootstrap-1794456200664` pass на том же artifact;
ordinary cadence receipts systemTracing=false / profiler=off. Старые web sessions не менялись, новых dependencies нет.

**Дальше:** supported physical-device setup/signing и реальная Instruments/XCTest hitch/presentation проверка с
исходными system artifacts. Текущий Simulator не закрывает Animation Hitches gate; T7/D/E/F acceptance остаются open.
Phone settings/accounts не менялись. Прежний native cadence шаг документируется отдельно в PR #99.
Experiment commit `5a19de8` локален (remote у repo отсутствует). AI review hook сообщил unavailable/timeout и сам
продолжил fail-open, hooks не обходились. Временный HTML preview server остановлен после проверки process command;
collector и обычный Simulator cadence-сценарий оставлены для просмотра.

---

## Текущее продолжение экспериментов — 12 ноября: JS stall при native-driver animation

**Чтобы** подготовить JS-часть эксперимента D на выбранном пользователем Simulator, **добавили** в отдельном
experiment repo idle-контроль, фиксированную работу 8 000 000 iterations (checksum 3644786808), Animated с
useNativeDriver:true и ограниченный deadline probe: 20 ms, 16 реальных callbacks, новый deadline после каждого
callback без catch-up samples. Перед сценарием ждём active AppState до 5 s; background во время замера оставляет
run incomplete. Native animation, timers и subscriptions очищаются. Synthetic timer response явно не touch latency.
В Observe/Observer runtime изменений нет: app-owned OTel → отдельный packed collector/storage → прежний UI.
Подробный контракт и команда: [iOS scheduling scenario](research/performance-observability/IOS_SCHEDULING_SCENARIO.md).

**Проверено:** 27 experiment tests pass, web typecheck/build pass, native Xcode Release build pass. Три focused
mutations (устаревший deadline, отсутствие animation cleanup, приём histogram count=15) пойманы; исходники
восстановлены, tests повторены. Первые два пилота выявили inactive state при cold launch; добавлено bounded ожидание
foreground и повторная проверка после subscribe. Пилоты сохранены отдельно с incomplete diagnostic archives.

Финальная session `reports/ios-scheduling-1794440751483`: один Release artifact, 6 свежих процессов
idle/blocked × disabled/diagnostic/production_like, все finalized. Disabled 0 OTLP requests; diagnostic 2 spans /
3 metric points, production_like 1 / 3. В каждом случае 16 external samples; delay histogram count=16, work/window
count=1. Native UI просит анимацию; её presentation не измеряется. Max timer lateness в этом functional smoke:
idle 13.3–13.5 ms, blocked 391.8–395.6 ms; synthetic response 13.3–13.5 / 375.2–378.9 ms. Это не repeated benchmark
и не overhead claim. Raw sample sums / 1000 совпали с OTLP seconds, checksum/source-file/event evidence проверены.

Сохранены source manifest body, native .app snapshot, build/backend hashes и log, raw archives, screenshots и полные
receipts. Source SHA `70fd85973087dd0a75604f9c865f64316794f2887cb35dc7182d5333b337b0be`, bundle SHA
`d2770e8e7947d25160dd7626a1caa2aa3c6e9cc38d4d027cb592f0ac32e07c4a`. Временный loopback artifact receiver сохраняет
samples, включая disabled, отдельно от OTLP и закрывается после smoke. Packed backend прежний, dependencies через
symlink к установленному graph, не clean install. Browser подтвердил Simulator/source metadata, root/body timeline,
synthetic response/completion events, histogram count 16 и disabled empty; fresh diagnostic page errors=0.
Bootstrap regression на том же artifact (`ios-bootstrap-1794440766803`) сохраняет 0/4/2 spans и 0/4/4 metric points.
Старые web sessions не менялись. Collector/Simulator оставлены для просмотра; новых dependencies нет. Experiment commit `f0a4477` локален: remote
у repo пока отсутствует. AI review commit hook сообщил timeout/unavailable и сам продолжил fail-open; hooks не обходились.

**Дальше:** независимый iOS cadence/hitch источник при заблокированном JS, с исходными native artifacts и clock
uncertainty; затем physical Release/signing и повторные matched-device runs. Native frames/input/drop accounting,
calibrated clocks и D/E/F acceptance остаются открытыми. Requested native driver не является presentation proof.

---

## Шаг 0. Что умеет `@vercel/otel` из коробки

**Чтобы** понять, что нам нужно дописать самим,
**делаем** пустой Next-проект с `instrumentation.ts` → `registerOTel()` и страницы на всех рантаймах: Node, Edge, SSG, клиентский компонент.

**Узнали:**
- `@vercel/otel` работает только на сервере. `import('@vercel/otel')` в браузере ломает сборку: `Can't resolve 'module'`.
- Next сам создаёт спаны своих внутренностей (`GET /`, `render route (app)`, `build component tree`…), как только зарегистрирован OTel-провайдер.
- В браузере `@opentelemetry/api` работает после регистрации `WebTracerProvider` в `instrumentation-client.ts`: этот файл Next выполняет до гидрации.
- SSG-страницы выполняют серверный код только при `next build`, в рантайме от них спанов нет.

**Вывод:** сервер берём у `@vercel/otel`. Клиент и инструментацию собственного кода пишем сами.

---

## Шаг 1. Имя и форма пакета

**Чтобы** CLI было коротким и пакет можно было опубликовать,
**делаем** проверку имён на npm.

**Решили:**
- Пакет `next-observe`, в bin два имени: `next-observe` и короткий алиас `nxo`.
- Scope `@nextjs/*` не используем: он нам не принадлежит, а «Next.js» — торговая марка Vercel.
- Один пакет с subpath-экспортами: `next-observe/server`, `next-observe/client`, `next-observe/config`, `next-observe/debug`.

---

## Шаг 2. Как снимать метрики React в проде

**Чтобы** видеть рендеры и тайминги компонентов в проде, а не только в dev,
**делаем** разбор того, что React отдаёт наружу в прод-сборке.

**Узнали:**
- В прод-сборке React вызывает `__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot` на каждый коммит. Из этого вызова видно, какие компоненты рендерились и почему.
- Тайминги (`actualDuration`, `selfBaseDuration`) есть только в profiling-сборке React. В Next 16 она включается **только флагом CLI** `next build --profile`, опции в `next.config` нет.
- Имена компонентов минификатор портит независимо от `--profile`. Нужен `displayName`, его проставляет наш трансформ (шаг 3).

**Решили:** `--profile` включён по умолчанию, но отключается опцией. UI показывает, в каком режиме собрано приложение.

---

## Шаг 3. Директива `'use observe'`

**Чтобы** инструментировать собственный код без ручных обёрток,
**делаем** директиву по аналогии с `'use client'`, `'use server'` и `'use cache'`:

```ts
'use observe'                      // уровень файла: все экспорты
export default async function Page() { ... }
```
```ts
export async function loadData() {
  'use observe'                    // уровень функции: только эта функция
}
```

### 3.1 Loader для Turbopack

Babel подключаем **как библиотеку внутри loader**, без babel-конфига в проекте, поэтому Next остаётся на SWC.

```ts
// next.config.ts
turbopack: {
  rules: {
    '*.{ts,tsx}': {
      condition: { all: [{ not: 'foreign' }, { content: /['"]use observe['"]/ }] },
      loaders: [observeLoader],
    },
  },
}
```

`condition.content` запускает loader только на файлах, где встречается директива. `not: 'foreign'` пропускает `node_modules`.

### 3.2 Трансформ

Тело функции переносится в стрелку и передаётся в `__observe.run()`:

```ts
// было
export async function loadData() { 'use observe'; ... }
// стало
import { __observe } from '../../observe-poc/runtime'
export async function loadData() {
  return __observe.run('loadData', 'function', 'app/observe/lib.ts', async () => { ... })
}
```

Сохраняются имя функции, hoisting, `this`, `arguments` и остальные директивы (`'use server'`). Компонентам (имя с заглавной буквы) добавляется `X.displayName = 'X'`.

### 3.3 Runtime

- **Сервер:** `tracer.startActiveSpan()`. Спан становится дочерним к спанам Next.
- **Браузер, компоненты:** `performance.now()` вокруг рендера. Замеры агрегируются по компоненту (count / total / max) и раз в 5s уходят одним спаном `react.renders`: спан на каждый рендер завалил бы коллектор.

### 3.4 Мини-коллектор

Файл `observe-poc/collector.mjs`: OTLP/HTTP JSON на `:4318`, с CORS для браузера. Печатает спаны и пишет их в `spans.jsonl`. Это заготовка будущего сервера.

### Как повторить

```bash
cd vercel-otel-test
node observe-poc/collector.mjs          # терминал 1
OBSERVE_DEBUG=1 npx next dev            # терминал 2, печатает результат трансформа
open http://localhost:3000/observe      # кликнуть кнопки
```

### Что получили

```
GET /observe
└ render route (app) /observe
  ├ render ObservePage   30.9ms
  │ └ loadData           30.8ms
  ├ render Counter  (SSR)
  └ render Badge    (SSR)
```

- Server action: браузерный `fetch POST` → `POST /observe` → `increment` образуют **один трейс**.
- Браузер: `react.renders { Counter.count: 2, total_ms: 4, max_ms: 2 }`.
- Прод (`next build --profile && next start`): все спаны на месте, `displayName` пережил минификацию.
- `actualDuration` в клиентском бандле: 0 упоминаний без `--profile`, 21 с `--profile`.

### Что узнали

- Next не ругается на неизвестную директиву, даже без loader.
- `'use client'` / `'use server'` остаются первыми, проверки Next для server actions проходят.
- Turbopack не резолвит абсолютные пути в `import`, которые добавил loader. В пакете будет `next-observe/runtime`.
- Статическая страница (○) не даёт серверных спанов в рантайме. Для теста понадобилось `export const dynamic = 'force-dynamic'`.
- Спан компонента на сервере меряет **только тело функции**. Дети рендерятся после возврата родителя, поэтому `Counter` оказался соседом `ObservePage`, а не дочерним.
- Клиентский `documentLoad` не связан с серверным `GET`, это разные трейсы. Нужно передать `traceparent` в HTML.

### Babel или SWC

**Чтобы** трансформ шёл внутри компилятора Next, а не через loader,
**проверили** поддержку SWC-плагинов: в Next 16.3.7 внутри Turbopack есть `swc_plugin_runner 30.0.1`, так что `experimental.swcPlugins` работает.

**Решили:** пока остаёмся на Babel. Причины:
- ABI плагина привязан к версии `swc_core` в Next.
- Плагин запускается на каждом модуле, а loader — только на файлах с директивой.
- Код на Rust тяжелее для воркшопа.

SWC-плагин записан в бэклог спринтов (`SPRINTS.md` → «Backlog — SWC plugin»). Babel-версия остаётся учебной.

---

## Шаг 4. Как это распространяется и где работает

**Чтобы** подключение занимало одну команду, а в облаке работало без CLI,
**делаем** такой дизайн:

- `npx next-observe init` запускается один раз. Команда ставит пакет, оборачивает `next.config` в `withObserve()`, создаёт `instrumentation.ts` и `instrumentation-client.ts`, меняет build-скрипт на `"build": "next build --profile"`. Всё это коммитится в репозиторий.
- Без правки `next.config` не обойтись: у Next нет флага `--config`, он читает только `next.config.{js,mjs,ts,mts}` из корня.
- Babel лежит внутри пакета и работает только во время сборки, в бандл не попадает.
- **Локально:** `nxo dev` поднимает observer (коллектор + UI) рядом с `next dev`.
- **Облако (Vercel):** нужны только `OBSERVE_ENDPOINT` и `OBSERVE_API_KEY` в env. Флаг `--profile` приходит через build-скрипт.

**Где живёт observer в проде:** на дроплете, не на Vercel. На Vercel каждый батч спанов — платный вызов функции, нет постоянного процесса для SQLite и детектора аномалий. Дроплет — это фиксированная цена и один долгоживущий процесс. HTTPS без своего домена: Caddy + `<ip>.sslip.io`.

**Формат воркшопа (3 часа):** участники работают только локально. Прод (приложение на Vercel + observer на дроплете) — демо ведущего, поднимается заранее.

---

## Шаг 5. POC → пакет `next-observe` с `withObserve()`

**Чтобы** пользователь подключал инструментацию одной строкой в `next.config`, а не копировал loader,
**делаем** пакет `nextjs-observe/packages/next-observe` и переносим в него трансформ, loader и runtime из POC.

**Архитектурные решения, принятые на этом шаге:**
- Агенты работают в процессе observer (`nxo dev`), а не в приложении.
- UI observer — готовый статический SPA, его раздаёт коллектор.
- Хранилище — в памяти + `node:sqlite`. Нативный `better-sqlite3` на Windows у участников падал бы при установке. Отсюда требование Node 22+.
- Пакет один, с subpath-экспортами. Монорепо пока не нужно.

### Структура пакета

```
next-observe/
  src/config.ts            withObserve(nextConfig)        → next-observe/config
  src/runtime.ts           __observe.run()                → next-observe/runtime
  src/transform/plugin.ts  Babel-плагин директивы
  src/transform/index.ts   transformObserve() — общий для loader и тестов
  src/transform/loader.cts loader (CommonJS, ESM-трансформ через import())
```

Подключение у пользователя:

```ts
// next.config.ts
import { withObserve } from 'next-observe/config'
export default withObserve({ /* обычный конфиг */ })
```

`withObserve()`:
- добавляет правило `turbopack.rules['*.{js,jsx,ts,tsx,mjs,mts}']` с `condition: { not: 'foreign' } + { content: /use observe/ }`;
- не трогает остальной конфиг и чужие правила;
- если на тот же glob уже есть правило пользователя, превращает его в массив, а не заменяет;
- поддерживает и конфиг-функцию `(phase) => config`.

Трансформ теперь вставляет `import { __observe } from "next-observe/runtime"`, это обычный bare-импорт из `node_modules`.

### Как тестировали

**1. Юнит-тесты (vitest), 23 теста:**
- трансформ: уровень файла и функции, что оборачивается, а что нет (не экспортированные, вложенные, генераторы), `'use client'` и `'use server'` остаются первыми, inline `'use server'`, стрелки с выражением, `displayName` только у компонентов, путь относительно корня. Результат каждый раз парсится Babel, чтобы убедиться, что код валиден;
- runtime на **настоящем** OTel-провайдере с `InMemorySpanExporter`: sync и async, спан закрывается только после promise, ошибки и reject дают статус `ERROR` + `exception`, вложенность parent → child, в браузере агрегация рендеров по таймеру;
- `withObserve`: правило, сохранение чужого конфига, слияние с правилом на том же glob, отсутствие мутации входного конфига, конфиг-функция.

**2. Проверка самих тестов.** Намеренно ломали код: плагин не вырезает директиву — упали 3 теста; runtime не ждёт promise — упали 2. Код вернули, снова 23 из 23.

**3. Сквозной тест как у пользователя.** `npm pack` → `npm install next-observe-0.0.1.tgz` в `vercel-otel-test` (копия, не симлинк, как из npm) → `next.config` с `withObserve()`. Затем открыть `/observe`, два клика, server action. Скрипт `observe-poc/verify.mjs` проверяет 10 утверждений по `spans.jsonl`.

```bash
cd nextjs-observe/packages/next-observe && npm test && npm run build && npm pack
cd vercel-otel-test && npm i ../nextjs-observe/packages/next-observe/next-observe-0.0.1.tgz
node observe-poc/collector.mjs &          # коллектор
npx next dev                               # или: npx next build --profile && npx next start
# открыть /observe, кликнуть счётчик 2 раза, нажать "server action"
node observe-poc/verify.mjs
```

### Результат

| Проверка | dev | prod (`--profile`) |
|---|---|---|
| `render ObservePage` под `render route (app) /observe` | ✅ | ✅ |
| `loadData` — дочерний к `render ObservePage`, ~30ms | ✅ | ✅ |
| `increment` внутри `POST /observe`, один трейс с браузерным `fetch` | ✅ | ✅ |
| `react.renders`, `Counter.count` | 6 | **3** |
| `displayName` Counter / Badge в бандле | — | ✅ |
| `actualDuration` в бандле | — | 21 |

### Что узнали

- `Counter.count = 6` в dev и `3` в проде: StrictMode в dev рендерит дважды. **Счётчики рендеров в dev завышены вдвое.** Их надо либо помечать в UI, либо делить на 2.
- В Babel 8 есть собственные TS-типы (`PluginAPI`, `PluginObject`, `NodePath`). `ExportSpecifier.local` может быть `StringLiteral`, а не только `Identifier`.
- `import()` в `.cts` при `module: NodeNext` остаётся `import()`, а не превращается в `require()`. Поэтому CommonJS-loader может грузить ESM-трансформ.
- Инструкция «Как повторить» из шага 3 устарела: `next.config` в `vercel-otel-test` теперь использует пакет. Файлы POC-loader в `observe-poc/` оставлены для истории, от POC используются только `collector.mjs` и `verify.mjs`.

---

## Шаг 6. `next-observe/server` и `next-observe/client`

**Чтобы** подключение сервера и браузера тоже было в одну строку, а адрес коллектора брался из env,
**делаем** две точки входа в пакете.

```ts
// instrumentation.ts
export { register } from 'next-observe/server'
```
```ts
// instrumentation-client.ts
import 'next-observe/client'
```

**`next-observe/server`** — обёртка над `@vercel/otel`:
- экспорт в OTLP/JSON на `${OBSERVE_ENDPOINT}/v1/traces` (по умолчанию `http://localhost:4318`);
- заголовок `x-api-key` из `OBSERVE_API_KEY`;
- `service.name` из `OBSERVE_SERVICE_NAME`;
- `service.version` из `OBSERVE_SERVICE_VERSION` или `VERCEL_GIT_COMMIT_SHA`. Это нужно агенту для вопроса «какой деплой всё сломал»;
- для своих настроек: `export const register = () => registerObserve({ ... })`.

**`next-observe/client`** — браузерный OTel из POC:
- `WebTracerProvider` + `DocumentLoad` + `Fetch`, `BatchSpanProcessor` (раз в 2s и при скрытии страницы);
- `service.name` = `<имя>-browser`;
- экспорт на **свой же домен** `/__observe/v1/traces`.

**`withObserve()` теперь дополнительно:**
- добавляет rewrite `/__observe/:path*` → `${OBSERVE_ENDPOINT}/:path*` в `beforeFiles`. Браузер шлёт на свой origin, Next проксирует в коллектор: **нет CORS и не нужна публичная переменная с адресом**. Пользовательские rewrite в любой из трёх форм (нет, массив, объект) сохраняются;
- кладёт `OBSERVE_SERVICE_NAME` в `env` конфига. По умолчанию это `name` из `package.json` проекта. Next подставляет его при сборке и в серверный, и в браузерный код.

Зависимости: `@vercel/otel` и его peer-пакеты (`api-logs`, `sdk-logs`, `sdk-metrics`, `sdk-trace-base`) — в `dependencies` пакета, чтобы pnpm и строгий npm их ставили.

### Как тестировали

1. **Юнит-тесты, 35 штук** (было 23):
   - `server`: что уходит в `registerOTel` и в экспортёр без конфига, из env, при приоритете опций над env и `OBSERVE_SERVICE_VERSION` над SHA от Vercel, при обрезке `/` в конце endpoint;
   - `client`: разрешение опций, импорт на сервере (SSR) не регистрирует провайдер;
   - `withObserve`: имя из `package.json`, приоритеты env и опций, rewrite во всех трёх формах, endpoint без `/` в конце.
2. **Проверка тестов:** сломали обрезку `/` на сервере и положение пользовательских rewrite — упали по одному тесту на каждую поломку.
3. **Сквозной тест** (tarball → `vercel-otel-test`): `verify.mjs` расширен до 13 проверок — `documentLoad` пришёл через прокси, запросы экспортёра не трассируются, `service.version` совпадает с ожидаемым (`EXPECT_VERSION`). Коллектор теперь сохраняет `service.version`.

```bash
OBSERVE_SERVICE_VERSION=v1 npx next dev                          # dev
OBSERVE_SERVICE_VERSION=v2 npx next build --profile && OBSERVE_SERVICE_VERSION=v2 npx next start
EXPECT_VERSION=v1 node observe-poc/verify.mjs                    # или v2 для прода
```

### Результат

| | dev (`v1`) | prod (`--profile`, `v2`) |
|---|---|---|
| все 13 проверок | ✅ | ✅ |
| `service.name` сервер / браузер | `vercel-otel-test` / `vercel-otel-test-browser` | то же |
| `service.version` на серверных спанах | `v1` | `v2` |
| `Counter.count` | 6 (StrictMode) | 3 |

### Что узнали

- **`ignoreUrls` для своих экспортов не нужен.** Проверили: убрали его и получили 0 трассированных запросов экспорта на 41 браузерный спан. OTLP-экспортёр сам отключает трассировку своих `fetch`. Строку удалили, e2e-проверка «нет петли» осталась как защита от регрессии.
- `env` из `next.config` доходит и до `instrumentation.ts`: серверный `register()` получил имя из `package.json`.
- Rewrite вычисляются **при сборке**. В проде `OBSERVE_ENDPOINT` должен быть задан во время `next build`. На Vercel env доступен при сборке, так что это нормально, но в документацию стоит записать.
- **У браузерных спанов пока нет `service.version`.** Добавить через тот же `env` в `withObserve()`.

---

## Шаг 7. Коллектор + хранилище + API запросов в пакете

**Чтобы** у UI и у агентов был один источник данных, а не файл `spans.jsonl`,
**делаем** `next-observe/collector` на встроенных модулях Node, без Fastify и вообще без зависимостей.

```ts
import { startCollector } from 'next-observe/collector'
const collector = await startCollector()          // http://127.0.0.1:4318
```

| Endpoint | Что возвращает |
|---|---|
| `POST /v1/traces` | приём OTLP/JSON; protobuf → `415` с подсказкой «настройте экспортёр на http/json» |
| `GET /health` | `{ status, spans }` |
| `GET /api/services` | сервисы с версиями — для вопроса «какой деплой» |
| `GET /api/traces?service&operation&minDurationMs&hasError&fromMs&toMs&limit` | сводки трейсов: корень, сервисы, длительность, число спанов и ошибок |
| `GET /api/traces/:traceId` | все спаны трейса в порядке waterfall |
| `GET /api/operations?service&operation` | **агрегаты** по операциям: count, errorRate, avg / p50 / p95 / p99 / max — то, что будут получать агенты |

Устройство:
- **`decode.ts`** — OTLP/JSON → `NormalizedSpan`. Id в hex, время в наносекундах через BigInt, все типы атрибутов, события-исключения.
- **`memory-storage.ts`** — `StorageAdapter` в памяти, по умолчанию лимит 100k спанов, старые вытесняются.
- **`server.ts`** — `node:http`: CORS, лимит тела 10 МБ → `413`, `x-api-key` → `401` (если задан `apiKey`), ошибки параметров → `400`.

### Как тестировали

1. **Контрактный тест декодера:** спаны создаёт настоящий OTel SDK, сериализует `JsonTraceSerializer` — тот же код, что в экспортёре. Проверяются id, связи parent/child, resource, kind, статус, все типы атрибутов, исключения, время.
2. **Хранилище:** перцентили сверены с эталонными значениями на 1..100, все фильтры, корень трейса при опоздавшем родителе, группировка операций, версии сервисов, вытеснение.
3. **HTTP:** настоящий `OTLPTraceExporter` шлёт в запущенный коллектор, потом API. Отдельно `415`, `400`, `404`, `413` (ответ доходит до клиента), `401`, CORS preflight.
4. **Сквозной тест:** `vercel-otel-test` → коллектор из пакета. Новый скрипт `packages/next-observe/e2e/observe-page.mjs` проверяет 12 утверждений **через API коллектора**, а не через файл.

```bash
node -e "import('next-observe/collector').then(m => m.startCollector())" &
OBSERVE_SERVICE_VERSION=v1 npx next dev          # сценарий /observe: 2 клика + server action
EXPECT_VERSION=v1 node ../nextjs-observe/packages/next-observe/e2e/observe-page.mjs
```

**Юнит-тесты: 59** (было 35). **E2E: 12 из 12** в dev (`v1`) и в prod `--profile` (`v2`).

### Что узнали (тесты поймали два настоящих бага)

- **Точность длительности.** Сначала `durationMs` считался как разность двух эпохальных миллисекунд (~1.8e12). У float64 на таком масштабе ошибка ~0.6 мкс. Исправили: вычитаем в наносекундах через BigInt, потом переводим. Поймал контрактный тест.
- **Порядок waterfall.** Родитель и потомок часто стартуют в одну миллисекунду, а экспортёр присылает потомка первым (он раньше закончился). Сортировка только по времени ставила потомка выше родителя. Исправили вторым ключом — глубиной в дереве. Поймал HTTP-тест с настоящим экспортёром, добавлен детерминированный юнит-тест, мутационная проверка его подтвердила.
- **`localhost` vs `127.0.0.1`.** Node может разрешить `localhost` в IPv6 `::1`, а коллектор слушает IPv4. Endpoint по умолчанию теперь `http://127.0.0.1:4318`.
- Для трейса server action корень — **браузерный** `POST`. Серверный `POST /observe` — его потомок. UI и агенты должны это учитывать: «корневой сервис» трейса может быть браузером.

### Git

`master` в GitHub отставал: PR #1 смержился в ветку хука (она стала веткой по умолчанию). Шаг 7 построен поверх коммита с шагом 6. **Нужно:** сделать `master` веткой по умолчанию и влить в него ветку хука.

---

## Шаг 8. CLI: `nxo dev` и `nxo collector`

**Чтобы** участник запускал всё одной командой из корня проекта (или с `--root`), а на сервере коллектор настраивался через env,
**делаем** CLI. У пакета два имени команды: `next-observe` и короткое `nxo`.

```bash
nxo dev                                   # из корня Next-проекта
nxo dev --root apps/web -- -p 3100        # из другой папки; всё после -- уходит в next dev
nxo collector --host 0.0.0.0 --api-key …  # только коллектор (сервер, дроплет)
```

- **`nxo dev`**
  1. проверяет, что в `--root` есть `package.json` и установлен `next`;
  2. поднимает коллектор;
  3. запускает `next dev` из `node_modules` проекта с `OBSERVE_ENDPOINT`, указывающим на этот коллектор. `register()` и браузерный прокси `/__observe` сами попадают в правильное место;
  4. Ctrl+C гасит `next dev` и коллектор. Если `next dev` упал, CLI выходит с его кодом.
- **`nxo collector`** — только коллектор. Всё настраивается через env: `OBSERVE_PORT`, `OBSERVE_HOST`, `OBSERVE_API_KEY`. `OBSERVE_ROOT` задаёт корень для `dev`. Флаги важнее env.
- **Понятные ошибки:** неизвестная команда, неверный порт, нет `package.json`, не установлен `next`, «порт 4318 занят — уже запущен другой nxo? используйте --port».

Устройство: вся логика в `cli.ts` — функция `run(argv, deps)`, куда подставляются `spawn`, env и сигнал остановки. `bin.ts` — пять строк, которые связывают её с настоящим процессом. Так CLI тестируется в том же процессе, без запуска `next`.

### Как тестировали

1. **Юнит-тесты: 70** (было 59). 11 на CLI: разбор аргументов (`--root` относительно cwd, `--root=…`, аргументы после `--`, env и приоритет флагов, ошибки), help, занятый порт. `collector`: работает до сигнала, требует ключ из env, после остановки порт закрыт. `dev`: фейковый `spawn`, но **настоящий** коллектор — проверяются путь к бинарнику `next` из проекта, `cwd`, `stdio`, что `OBSERVE_ENDPOINT` перекрывает внешний, что коллектор доступен, пока идёт `next dev`, что код выхода передаётся, что Ctrl+C убивает `next dev` и закрывает коллектор, что при ошибке ничего не запускается.
2. **Мутации:** не передавать `OBSERVE_ENDPOINT` — упал 1 тест; игнорировать `--root` — упали 4.
3. **Сквозной тест** на установленном из tarball пакете, запуск **из родительской папки**:

```bash
OBSERVE_SERVICE_VERSION=v1 vercel-otel-test/node_modules/.bin/nxo dev --root vercel-otel-test -- -p 3100
# сценарий /observe: 2 клика + server action
EXPECT_VERSION=v1 node nextjs-observe/packages/next-observe/e2e/observe-page.mjs     # 12/12
kill -INT <pid nxo>                                                                  # как Ctrl+C
```

После `SIGINT`: процессы `nxo` и `next dev` завершились, порты 3100 и 4318 свободны.

### Что узнали

- На macOS `tmpdir()` — симлинк `/var` → `/private/var`. `require.resolve` возвращает реальный путь, поэтому тесты сравнивают с `realpathSync`.
- Типы Next делают `process.env.NODE_ENV` обязательным в `NodeJS.ProcessEnv`, и это касается всех, кто подключает типы `next`. Для CLI у нас свой тип `Env = Record<string, string | undefined>`.
- Шебанг `#!/usr/bin/env node` TypeScript переносит в `dist/bin.js` как есть, а npm при установке делает bin исполняемым. Ничего дописывать не пришлось.

---

## Шаг 9. UI: список трейсов и waterfall

**Чтобы** после `nxo dev` было что открыть в браузере,
**делаем** React-SPA, которую раздаёт сам коллектор.

**Решение: SPA на Vite, а не Next внутри пакета.** Next-приложение из `node_modules` — это второй сервер и порт, десятки МБ в пакете и возможный конфликт версий с Next участника. При этом серверный Next здесь не нужен: данные и агенты живут в процессе коллектора. Dogfooding Next остаётся за shop app.

**Стек:** React 19, Vite 8, **TanStack Router** (фильтры в URL как типизированные search params) + **TanStack Query** (опрос API раз в 2s), **shadcn/ui + Tailwind 4** для быстрого прототипирования. TanStack Table и Form пока не нужны.

```
packages/next-observe/
  ui/                      отдельный Vite-проект (свой package.json, в npm не публикуется)
    src/api.ts             типы — import type прямо из src/collector/types.ts
    src/router.tsx         /  →  /traces?service&operation&minDurationMs&hasError,  /traces/$traceId
    src/pages/…            список трейсов, waterfall + панель атрибутов
    src/lib/waterfall.ts   чистая раскладка: глубина, смещение и ширина полос в %
  src/collector/static.ts  раздача dist/ui + SPA-fallback
```

- `npm run build` в пакете = `tsc` + `vite build` → `dist/ui`. В npm уходит только статика.
- Коллектор отдаёт UI на `/`. Любой неизвестный путь получает `index.html` (прямые ссылки `/traces/<id>` работают), `assets/*` кэшируются как immutable. `/api/*` и `/v1/*` никогда не уходят в fallback и отвечают JSON 404.
- Баннер `nxo` теперь показывает строку `ui  http://127.0.0.1:4318`.
- Разработка самого UI: `npm run ui:dev` — Vite с прокси `/api` на запущенный коллектор.

shadcn в неинтерактивном режиме: `npx shadcn@latest init -t vite -b radix -p nova --no-monorepo -y`. Без `-p` он задаёт вопрос, а `-d` включает шаблон Next. Утилита `cn` теперь отдельный пакет `cn` от команды shadcn (замена clsx + tailwind-merge).

### Как тестировали

1. **Юнит-тесты: 82** (было 70):
   - раскладка waterfall: порядок обхода в глубину, уровни вложенности, полосы в %, минимальная ширина, «сироты» становятся корнями;
   - формат длительности;
   - раздача UI: index без долгого кэша, SPA-fallback, типы и кэш ассетов, `/api` и `/v1` в JSON, отсутствие сборки → 404;
   - **выход за папку**: `..%2f..%2fsecret.txt`;
   - `register()` игнорирует `fetch` на коллектор.
2. **Мутации:** без проверки пути запрос `..%2f` **отдаёт файл за пределами UI** — тест ловит. Без исключения `/api/` из fallback — тоже ловит.
3. **Сквозной тест:** `nxo dev` → сценарий `/observe` → API-скрипт 12/12 → UI в Playwright:
   - `/` редиректит на `/traces`, в списке нужные трейсы;
   - `?operation=render%20ObservePage` оставляет ровно `GET /observe`, значение подставляется в поле;
   - в waterfall `render ObservePage` на уровне 3, `loadData` сразу под ним на уровне 4, в деталях `vercel-otel-test@v1` и `code.filepath`;
   - прямая загрузка `/traces/<id>` работает.

### Что узнали

- **Шум от прокси.** В UI сразу стали видны корневые спаны `http POST http://127.0.0.1:4318/v1/traces`. Это `@vercel/otel/fetch` трассировал, как Next пересылает браузерные батчи через `/__observe`: один шумный трейс на батч. Не вечная петля (без браузера число не растёт), но мусор. Исправление: `instrumentationConfig.fetch.ignoreUrls: ['<endpoint>/']` в `register()` (строки сравниваются через `startsWith`). После исправления таких спанов 0.
- В dev виден ещё и `fetch GET registry.npmjs.org/-/package/next/dist-tags` — Next проверяет свою версию. Это поведение Next, только в dev. Позже можно прятать в UI.
- **Визуальный баг, найденный по скриншоту:** подпись длительности лежала поверх полосы и не читалась. Вынесли её в отдельную колонку.
- **Скрипт `typecheck` натворил дел:** `npm --prefix ui exec tsc -b` запускает `tsc` не в `ui/`, а в текущей папке. Корневой tsconfig без `outDir` выложил `.js` рядом с исходниками, и vitest нашёл тесты дважды (162 вместо 81). Правильно — `npm --prefix ui run typecheck`: `run` выполняется в папке пакета.
- **Зависание `nxo` при остановке — причина не найдена.** Один раз после `SIGINT` `next dev` завершился и порты освободились, но процесс `nxo` висел, а второй `SIGINT` и `SIGTERM` его не убили. Проверили три гипотезы: открытая вкладка UI с keep-alive, preconnect-сокет без запроса, переустановка пакета на живом процессе. Ни одна не воспроизвелась: в Node 24 `server.close()` сам закрывает такие сокеты. Что сделали:
  - **второй Ctrl+C завершает процесс немедленно** (`exit 130`). Раньше `bin.ts` перехватывал и второй сигнал и ничего не делал — это настоящий баг;
  - `closeAllConnections()` при закрытии коллектора — как защитная мера, с честным комментарием;
  - тест на «сокет без запроса» удалили: он проходил и без исправления, то есть ничего не охранял.

---

## Шаг 10. Проверка: ADK 2.x + Kitana (Claude CLI)

**Чтобы** до постройки чата убедиться, что стек агентов вообще работает,
**делаем** две изолированные проверки в `spikes/adk-kitana/`. Модель — `KitanaLlm` с цепочкой только из `claude`, то есть подписка Claude через CLI, без API-ключей.

```bash
cd spikes/adk-kitana && npm install
npm run agent          # один агент + один инструмент
npm run orchestrator   # оркестратор + два агента-специалиста как инструменты (AgentTool)
```

Версии: `@google/adk` 2.1.0, `@kitana-sdk/adk` 0.1.7, `@google/genai` 2.24.0. Установка прошла без конфликтов peer-зависимостей, 197 пакетов.

API ADK JS 2.x, который нам нужен:

```ts
const tool = new FunctionTool({ name, description, parameters: z.object({…}), execute: async (args) => data })
const agent = new LlmAgent({ name, description, model: new KitanaLlm({ model: 'auto', chain: ['claude'] }), instruction, tools: [tool] })
const orchestrator = new LlmAgent({ …, tools: [new AgentTool({ agent }), …] })          // агент как инструмент
for await (const event of new InMemoryRunner({ agent: orchestrator }).runEphemeral({ userId, newMessage })) { … }
```

Данные синтетические, в форме наших `/api/operations`: `chargePayment` p99 310 → 2490 мс между `v1` и `v2`, `inventory.check` 30% ошибок `Inventory service timeout: upstream not responding`. Скрипты сами проверяют ответ: вызван ли инструмент, названы ли `chargePayment`, `v2`, точные цифры, исключение, язык ответа.

### Результаты

| Прогон | Результат | Время |
|---|---|---|
| Агент, инструмент v1 | ❌ агент искал `checkout`, получил пустой ответ и сдался | 10s |
| Агент, инструмент v2 (при пустом совпадении отдаёт всё) | ✅ 2 из 2: сам сопоставил checkout → `chargePayment`, назвал `v2`, точные p50/p95/p99 | 10–11s |
| Оркестратор | ❌ 1 из 3: специалист по латентности не вызвал свой инструмент, оркестратор **выдумал** связь | 43s |
| Оркестратор | ✅ 2 из 3: оба специалиста, обе проблемы названы как **независимые**, точные цифры и исключение | 35–37s |

**Вывод:** интеграция работает (ADK 2.1 → Kitana → Claude CLI → инструменты → ответ). Нестабильность — в поведении модели, а не в связке. Кейсы для воркшопа — в `WORKSHOP_PLAN.md` → «Кейсы для блока агентов».

### Что узнали

- **Проектирование инструментов важнее промпта.** Пользователь говорит «checkout», спаны называются `chargePayment`. Пустой результат фильтра ведёт к тому, что агент сдаётся. Исправили в инструменте, а не в инструкции: при пустом совпадении инструмент возвращает все операции с пометкой `note`.
- **Оркестратор галлюцинирует на неполных данных.** Когда специалист не отработал, оркестратор написал уверенный отчёт «checkout медленный из-за того же inventory» — в данных этого нет. Нужны правила «только факты из инструментов» и проверка ответа (evals).
- ~~**Личная конфигурация Claude Code участника влияет на агента.**~~ **Поправка (шаг 12):** причина русского ответа — не личные настройки `claude` CLI, а промпт самого `@kitana-sdk/adk`: инструменты и историю вызовов он описывает модели по-русски («Доступные инструменты…», «Вызов инструмента…»). Нашли, читая код адаптера. Лечится английским промптом в Kitana; до этого — `Answer in English` в инструкции.
- **Время:** один агент ~10s, оркестратор с двумя специалистами ~35–45s. Каждый агент — отдельный вызов CLI. Для чата нужен индикатор «агент работает» и стриминг промежуточных шагов (какой специалист что вызвал).
- `@google/adk` 2.1.0 фиксирует `@opentelemetry/api` на `1.9.0`, у нас `^1.9.1`. Агенты будут жить в процессе коллектора (`nxo`), где OTel API не используется, а не в Next-приложении. Конфликта там нет.
- ADK тянет тяжёлые зависимости (mikro-orm, google-cloud, vertexai). Для `next-observe` это должна быть **опциональная peer-зависимость** только для `next-observe/debug`.

---

## Шаг 11. Инструменты агентов поверх хранилища

**Чтобы** агенты отвечали по настоящим данным, а не по синтетике из шага 10,
**делаем** `next-observe/debug`: шесть инструментов как **чистые функции над `StorageAdapter`**. ADK здесь не импортируется: инструменты тестируются без модели, а обёртка в `FunctionTool` на следующем шаге займёт одну строку.

```ts
import { createAgentQueries } from 'next-observe/debug'
const q = createAgentQueries(collector.storage)
await q.compareVersions()   // → { changes: [{ operation: 'chargePayment', from: { version: 'v1', p95Ms: 300 }, to: { version: 'v2', p95Ms: 2490 }, p95Ratio: 8.3 }] }
```

| Инструмент | Возвращает | Вопрос |
|---|---|---|
| `getServices` | сервисы, версии **в порядке деплоя**, давность последнего спана | есть ли трафик |
| `getOperationStats` | топ операций по p95 + error rate | что медленное |
| `compareVersions` | **последняя версия против предыдущей** по каждой операции, по убыванию роста p95 | какой деплой всё сломал |
| `getErrors` | падающие операции, доля ошибок, топ-3 сообщения исключений, примеры traceId | почему падает |
| `searchTraces` | короткий список трейсов | покажи примеры |
| `getTrace` | дерево: глубина, длительность, **self time**, ошибка, `code.filepath`; `repeated` — ≥3 одинаковых вызова у одного родителя (**сигнатура N+1**) | первопричина |

Правила для всех инструментов (из кейсов шага 10):
- **компактно**: агрегаты, а не сырые спаны; округлённые числа; только ключевые атрибуты;
- **никогда не пустой ответ по фильтру имени**: если ничего не совпало, возвращается всё с `note: "nothing matches …"`;
- **поиск по имени без учёта регистра**, в том числе в хранилище и UI: `payment` находит `chargePayment`;
- окно по времени `sinceMinutes` (по умолчанию 15).

В хранилище добавлено: `getOperationStats({ byVersion: true })` и `querySpans(filter)`.

### Как тестировали

1. **Детерминированный набор «магазин»** (`test/fixtures/shop.ts`) — сценарий воркшопа:
   - деплои `v0` → `v1` → `v2`, в `v2` `chargePayment` медленнее в ~8 раз;
   - `inventory.check` падает в 30% случаев с `Inventory service timeout: upstream not responding`;
   - в каталоге N+1: 5 × `db.query`;
   - старые данные за пределами окна.
2. **14 тестов на инструменты** (всего 96): каждый инструмент на этом наборе; порядок деплоя **не алфавитный** (`f00d` → `a1b2`); регистр; fallback; пустое окно; N+1 и self time; сообщение об ошибке и `code.filepath`; **бюджет токенов** — каждый ответ меньше 4000 символов.
3. **Мутации:** без fallback, алфавитный порядок версий, порог N+1 = 6, поиск с учётом регистра — каждая мутация роняет свой тест. Одна мутация сначала «прошла», потому что `sed` не нашёл строку. Повторили через Python с проверкой, что замена произошла, и тогда упали два теста. Мораль: мутационную проверку тоже нужно проверять.
4. **Настоящие данные:** `e2e/agent-tools.mjs` поднимает коллектор, ждёт, пока спаны перестанут приходить, и печатает ответы всех инструментов после сценария `/observe`. `getTrace` для `GET /observe`: `loadData` `selfMs 30.5` из 30.8 мс страницы, `code.filepath: app/observe/lib.ts` — прямой указатель на первопричину. Все ответы меньше 2 КБ.

### Что поймало AI-ревью в git-хуке (коммит был заблокирован)

- **Ложный fallback в `getErrors`.** Fallback срабатывал, когда по фильтру не было **ошибок**, а не когда не было **операции**. Вопрос «ошибки `chargePayment`» (операция здоровая) получал ответ «такой операции нет, вот чужие ошибки» — агент ушёл бы не туда. Исправили: fallback только если имя не совпало ни с одной операцией, иначе `note: '"chargePayment" has no errors in this window'`. Добавили 2 теста, мутация их роняет.
- **`rows: object[]` в `getTrace`** стирал форму строки, в тестах были приведения типов. Добавили экспортируемый тип `TraceRow`.
- Для воркшопа: ревью увидело то, что пропустили 96 тестов, потому что тестов на этот случай не было. Fallback — хорошая идея, но у него есть граница применимости.

**Итого тестов: 98.**

### Что узнали на настоящих данных (задачи на потом)

- **Шум Next в dev:** `fetch GET https://registry.npmjs.org/-/package/next/dist-tags` оказался второй по медленности операцией. Агент может отвлечься на него.
- **Холодная компиляция в dev:** первый `GET /observe` занял 1654 мс, это компиляция, а не приложение. Агенту нужно это знать, иначе он «найдёт проблему».
- **Маленькие выборки:** у операций с `count` 1–2 перцентили бессмысленны. Нужен флаг `lowSample` в ответе.
- **Безымянный корень браузерного трейса:** `POST` без URL. Стоит обогащать имя из `http.url`.

---

## Шаг 12. Агенты ADK поверх инструментов: `next-observe/agents`

**Чтобы** на вопрос отвечали агенты с настоящими данными, а отлаживать весь конвейер можно было без токенов,
**делаем** оркестратор и трёх специалистов поверх инструментов шага 11 и выбор модели через env.

```ts
import { createInvestigator, getModel } from 'next-observe/agents'
const investigator = createInvestigator({ storage, model: await getModel(), onStep: (s) => console.log(s) })
const { text, steps, transcript } = await investigator.ask("Checkout is slow. Which deployment caused it?")
```

- **`OBSERVE_AI=mock`** (по умолчанию) → `MockLlm`: детерминированная заглушка без сети. За каждый ход вызывает следующий ещё не вызванный инструмент: пустые аргументы или `{ request: вопрос }` для агента-как-инструмента. Инструменты с другими обязательными аргументами (`traceId`) пропускает, а в конце отдаёт `[mock]`-сводку результатов. Прогоняет весь путь оркестратор → специалисты → инструменты.
- **`OBSERVE_AI=real`** → при `GEMINI_API_KEY` модель из `GEMINI_MODEL` (без хардкода, ADK сам читает ключ), иначе `KitanaLlm`.
- **Агенты:** `orchestrator` → `latency_agent` (stats, compare_versions, search, get_trace), `error_agent` (errors, search, get_trace), `traffic_agent` (services, stats). Общее правило в инструкциях: «только факты из инструментов, точные числа, не угадывать причины, по-английски». У оркестратора дополнительно «разные находки — разные проблемы, пока инструмент не показал связь» (урок кейса 2).
- **`ask()` возвращает** `text`, `steps` (каждый вызов с указанием, какой агент его сделал, дублируется в `onStep`) и `transcript` (вызовы специалистов и их ответы). Это заготовка для промежуточных шагов в чате.
- `@google/adk` и `@kitana-sdk/adk` — **опциональные** peer-зависимости, нужны только для `next-observe/agents`. `next-observe/debug` (инструменты) их не импортирует. `zod` — обычная зависимость.

### Как тестировали

1. **Mock-тесты, 11 штук** (всего 109): выбор модели (mock по умолчанию, ошибка на неизвестный режим, Gemini без `GEMINI_MODEL` → понятная ошибка, иначе `KitanaLlm`); `MockLlm` напрямую (пустые аргументы, `request`, **пропуск инструмента с `traceId`**, без повторов, итоговая сводка); полный прогон оркестратора на наборе «магазин»: вызваны все три специалиста и их инструменты, у каждого шага правильный агент, `onStep` получает те же шаги.
2. **Мутации:** атрибуция шагов (всё помечено одним агентом) → тест падает. Правило пропуска в заглушке → сначала **не поймали**. ADK проверяет аргументы zod-схемой *до* `execute`, поэтому шаг не записывался, а ошибка `Error in tool 'get_trace'` уходила специалисту и терялась в обрезанной сводке. Добавили прямые тесты `MockLlm`, после этого мутация ловится.
3. **Настоящая модель** — `e2e/investigate.real.test.ts`, запускается только при `OBSERVE_AI=real`. Три сценария воркшопа, проверки по фактам:

| Сценарий | Результат |
|---|---|
| 1. «Checkout is slow… which deployment?» → `chargePayment`, `v2` | ✅ 1/1 |
| 2. «500 errors on product pages» → `inventory.check`, 30%, `upstream not responding` | ✅ 1/1 |
| 3. «Catalog slower, no single span stands out» → N+1, 5 × `db.query` | 4/5 ✅ (~33–52s) |

Удачный протокол сценария 3: `latency_agent` → `get_operation_stats` → `compare_versions` → `search_traces` → **`get_trace`** → «N+1 confirmed: 5 identical `db.query` calls (`SELECT * FROM products WHERE id = ?`) after `getProductIds`, 90ms of the 120ms trace — should be batched».

### Что узнали

- **Неудачный прогон сценария 3** провалился двумя способами сразу:
  - специалист не открыл ни одного трейса (`get_trace`), поэтому не увидел `repeated`;
  - «ответ» оркестратора оказался сырым JSON `{"tool_call":{"name":"traffic_agent",…}}`.

  Офлайн `parseToolCall` из Kitana разбирает этот текст корректно, даже с прозой вокруг и в markdown. **Гипотеза:** вызов сгенерировал сам `latency_agent`, пытаясь делегировать работу `traffic_agent`, которого у него нет. Парсер законно отбросил вызов, и JSON стал «ответом» специалиста. Тогда тот прогон шёл без протокола, а в следующих 4 прогонах сбой не повторился, поэтому гипотеза **не подтверждена**. Протокол теперь пишется всегда.
- **Кейс 3 шага 10 объяснён заново:** русский ответ давал не личный конфиг `claude`, а промпт самого `@kitana-sdk/adk`. Описание инструментов и пересказ вызовов в нём на русском («Доступные инструменты…», «Вызов инструмента…»). Поправка внесена в шаг 10 и в план. **Предложение для Kitana:** перевести этот промпт на английский.
- Протокол Kitana — **один вызов инструмента за ход**. У ADK с Gemini вызовы могут идти параллельно, поэтому число ходов и время будут отличаться.
- Vitest 5 не печатает `console.log` успешных тестов. Для протоколов нужен `--silent=false`.
- Время: один сценарий через оркестратор ~35–52s.
- **AI-ревью в хуке снова заблокировало коммит, и по делу:** список `steps` был общим на экземпляр и обнулялся в начале каждого `ask()`. Два одновременных вопроса в чате перемешали бы шаги. Исправили: агенты и инструменты собираются заново на каждый `ask()`, у каждого расследования свой список. Тест «два параллельных вопроса» проверили на воспроизведённом старом поведении: он падает. После рефакторинга сценарий 1 с настоящей моделью снова прошёл (43s). Всего тестов 110.

---

## Шаг 13. Чат: вопрос → шаги агентов вживую → отчёт

**Чтобы** агентов можно было спросить из UI и видеть, что они делают, пока думают (ответ идёт 35–90s),
**делаем** `/api/chat` в коллекторе и страницу `/chat`.

**Транспорт — поток NDJSON на `POST /api/chat`**, по одному событию на строку:

```
{"type":"status","mode":"real","text":"Investigating…"}
{"type":"step","agent":"orchestrator","tool":"latency_agent","args":{"request":"…"}}
{"type":"step","agent":"latency_agent","tool":"compare_versions","args":{…}}
{"type":"report","text":"…"}          ← или {"type":"error","message":"…"}
```

Для интерактивного вопроса это проще SSE: не нужны сессии и склейка POST с отдельной подпиской. SSE понадобится для проактивных сообщений детектора. `GET /api/chat` отдаёт `{ enabled, mode }`.

**Как всё связано:**
- Коллектор **не импортирует ADK**. Он принимает обработчик `chat: { mode, handle }` извне (`ChatHandler` в `collector/chat.ts`).
- `nxo` создаёт хранилище и **лениво** импортирует `next-observe/agents`. Если `@google/adk` не установлен, коллектор работает, а чат выключен: баннер пишет `chat disabled — npm i -D @google/adk @kitana-sdk/adk @google/genai`, UI показывает то же. Неверный `OBSERVE_AI` или `real` без Gemini и без Kitana — понятная ошибка при старте.
- `createChatHandler()`: `status` → `step…` → `report` | `error`. **Таймаут 180s** превращается в `error`. Расследование после таймаута доживает в фоне, но его поздние шаги в закрытый ответ **не попадают**.
- `ask(question, { onStep })` — колбэк на вызов, чтобы два чата не получали чужие шаги.
- UI `/chat`: бейдж `MOCK — no real model` / `REAL model`, три кнопки с вопросами из сценариев воркшопа, шаги (специалисты с отступом) с «working…», отчёт или ошибка.

### Как тестировали

1. **Юнит-тесты: 121** (было 110):
   - транспорт: выключен → `GET` с причиной и `503`; включён → режим, NDJSON по порядку, вопрос обрезается; **события уходят по ходу работы** — обработчик стоит на паузе, а клиент уже читает первое событие; падение обработчика → `error`; `400` на плохой ввод;
   - обработчик: порядок и один `report`; таймаут без утечки поздних шагов (медленная заглушка); падающая модель → `error`;
   - CLI: `chat mock` с настоящим загрузчиком, `chat disabled` при отсутствующем ADK (коллектор жив), ошибки конфигурации.
2. **Мутации:** буферизация до конца, отсутствие защиты от поздних шагов, «нет ADK» = падение CLI — каждая роняет свой тест.
3. **Сквозной тест в три этапа, как у пользователя:**
   1. `vercel-otel-test` **без** ADK → баннер `chat disabled — npm i -D …`, `/chat` показывает подсказку;
   2. та самая команда `npm i -D @google/adk @kitana-sdk/adk @google/genai` → `chat mock`: бейдж MOCK, 10 шагов оркестратора и трёх специалистов, `[mock]`-отчёт на данных приложения;
   3. `OBSERVE_AI=real` → через 15s видны 2 шага и «working…», кнопка «Investigating…» — **шаги идут вживую**. Отчёт пришёл через ~90s.

### Что узнали

- **Правило «только факты» работает.** На вопрос «почему `/observe` медленная» агент ответил: «замедления не обнаружено: `GET /observe` 78.5 мс, `ObservePage` 32.8 мс; данных мало, по одному примеру». Ложную предпосылку опроверг, ничего не выдумал.
- **Но на «где именно тратится время» не ответил:** трейс не открыл, `loadData` (30 из 32 мс) не назвал. Это кейс 4: агрегаты не показывают структуру. Для вопросов «где время» специалисту нужно явно предписать `get_trace`.
- **~90s на ответ** — долго для зала. Каждый специалист — отдельный вызов CLI через Kitana. Варианты: Gemini API (быстрее, параллельные вызовы), меньше специалистов на простой вопрос, `replay` для демо.
- **Markdown в отчёте** (`**…**`, обратные кавычки) показывается сырым. Закроют карточки: Report Agent со структурированным выводом.

---

## Шаг 14. Карточки-доказательства в чате

**Чтобы** вместо стены текста чат показывал факты, на которые можно кликнуть,
**делаем** карточки. **Решение (отличается от исходного плана):** карточки строит **код из результатов инструментов данных**, а не Report Agent вызовами `showAnomalyCard(...)`.

Почему так:
- в карточке не может быть выдумки (кейс 2);
- у Kitana один вызов инструмента за ход: четыре карточки — это +4 хода по 5–10 секунд к и без того 35–90 секундам;
- работает в `mock`: заглушка не умеет заполнять обязательные поля;
- урок для зала: **модель рассуждает — код показывает доказательства.**

| Результат инструмента | Карточка | Порог |
|---|---|---|
| `compare_versions` | **Регрессия**: версия было → стало, полосы p50/p95, «p95 ×8.3» | p95 ≥ 1.5× или ошибки +10 п.п. |
| `get_errors` | **Ошибки**: доля, точный текст исключения, 3 ссылки на трейсы | доля ≥ 5% |
| `get_trace` → `repeated` | **N+1**: «5 × db.query, 90ms» | ≥ 3 одинаковых вызова |
| `get_trace` | **Горячая точка**: спан и файл кода | собственное время ≥ 50% трейса + есть `code.filepath` |
| `get_services` | **Нет трафика** | последний спан > 120s назад |
| `search_traces` | **Список трейсов** (до 5) со ссылками в waterfall | непустой |

Устройство:
- `ask(question, { onStep, onResult })` — `onResult` вызывается после каждого инструмента данных с его результатом;
- `cardsFromResult(tool, args, result)` — чистая функция с порогами `THRESHOLDS`;
- дедупликация по `cardKey`: одну находку от двух агентов показываем один раз;
- событие `{ type: 'card', card }` уходит **сразу** после инструмента, до отчёта модели;
- UI: компоненты карточек на shadcn, ссылки ведут в waterfall; в тексте отчёта рендерятся `**жирный**` и `` `код` `` (React-элементы, не HTML — инъекция невозможна);
- в инструкции латентного агента: «на вопрос "где время" всегда открывай трейс».

**`nxo collector --demo`** засевает хранилище сценарием «магазин» (время относительно «сейчас»). Им можно показать чат и карточки без приложения — для репетиций и запасного демо. Сценарий переехал из тестов в пакет (`demoSpans(now)`, `seedDemo(storage)`), тесты вызывают его с фиксированным временем.

### Как тестировали

1. **Юнит-тесты: 129** (было 121):
   - карточки для каждого инструмента на данных «магазина»: регрессия `chargePayment` v1 → v2 ×8+, отсечение ниже порога; ошибки `inventory.check` 30% с точным сообщением, отсечение 1%; N+1 для каталога; горячая точка `lib/payment.ts` для медленного checkout; «нет трафика» только через 10 минут тишины; список трейсов с подписью по фильтрам;
   - обработчик в `mock`: карточки регрессии, ошибок и трейсов, без дублей, до отчёта;
   - `--demo` в CLI.
2. **Мутации:** без порога регрессии, без дедупликации, «горячая точка» никогда не срабатывает — каждая роняет свой тест.
3. **Настоящие данные «магазина» тоже поймали особенность:** последние спаны были 126s назад, это больше порога 120s, и сервис честно выглядел **молчащим**. Сдвинули окно `v2` на «5–1 минут назад».
4. **Сквозной тест** (`nxo collector --demo`):
   - `mock`: 5 карточек — регрессия `chargePayment` ×8.3 и `POST /api/checkout` ×7.8, ошибки `inventory.check` и маршрута 30%, список трейсов; 11 ссылок, клик открывает waterfall падающего запроса;
   - **настоящая модель**, сценарий 3: `search_traces` → карточка списка появилась **сразу, до отчёта**; `get_trace` → карточка **«N+1 · 5 × db.query 90ms»**; отчёт: «death by many small queries rather than one slow one» — верно, `**`/`` ` `` отрисованы.

### Что узнали

- Инструкция «открой трейс» сработала: в сценарии 3 агент дошёл до `get_trace`, и карточка N+1 появилась сама.
- **Демо-данные стареют:** через ~2 минуты после старта `--demo` сервис станет «молчащим», и карточка «нет трафика» будет правдой. Для долгого демо данные надо подливать.
- **Чат без памяти:** агент закончил встречным вопросом («want me to run that comparison?»), но каждый вопрос — новое расследование. Нужна история диалога.
- Ссылки на трейсы в карточках надо было явно выделить цветом, без этого они не читались как ссылки (нашли по скриншоту).

---

## Шаг 15. Kitana на английском и исправление `get_errors`

**Чтобы** агенты отвечали по-английски без подсказок и не пропускали ошибки на «чужих» операциях,
**делаем** две правки: одну в Kitana, одну у себя.

### Kitana: английский протокол (0.1.8 → 0.1.9 → 0.1.10)

1. **0.1.8 — дословный перевод сломал вызовы инструментов.** «Available tools… To call a tool…» — и `claude -p`, то есть Claude Code **со своими нативными инструментами**, стал искать `latency_agent` своим `ToolSearch`, не нашёл и ответил «tools not available». Специалисты оркестратора: **0 из 3** прогонов вызвали инструменты (на 0.1.7 в тех же условиях 2 из 2). Нашли, логируя сырые ответы модели.
2. **0.1.9 — формулировка «это функции текстового протокола, НЕ твои нативные инструменты, их выполняет вызывающая сторона».** Оркестратор **3 из 3** полностью (лучше 0.1.7), агент 2 из 2, ответы на английском **без** подсказки «Answer in English». Тесты Kitana: в модель не уходит кириллица, промпт содержит «NOT your native tools».
3. **0.1.8 и 0.1.9 в npm оказались неустанавливаемыми:** `"@kitana-sdk/core": "workspace:^0.1.6"`, опубликованы через `npm publish` вместо `pnpm publish`. Любой `npm i @kitana-sdk/adk` падал с `EUNSUPPORTEDPROTOCOL` — в том числе команда из баннера `nxo`. **0.1.10** — тот же код, собранный через `pnpm pack`; проверено обычным `npm install` в пустой проект.

### `get_errors`: здоровая операция скрывала чужие ошибки

- Настоящая модель в сценарии «500 на страницах товара» вызвала `get_errors({ operation: "product" })`. `GET /api/products` здорова → ответ «у "product" нет ошибок» → 30% ошибок `inventory.check` (которые и роняют страницы товара) агент не увидел, итог «всё чисто».
- Исправление шага 11 (не выдавать «операции не существует» для здоровой операции) закрыло одну ловушку и открыло другую. Теперь: `note: '"product" has no errors in this window; showing failing operations elsewhere'` **плюс** реальные ошибки остальных операций.
- Тест на этот случай, мутация («здоровая операция без ошибок других») его роняет. Всего тестов 129.

**Итог после публикации 0.1.10:** в реестре `"@kitana-sdk/core": "^0.1.6"`, `latest` = 0.1.10, `npm install` в пустой проект проходит; 0.1.8 и 0.1.9 помечены deprecated. В `next-observe` Kitana `^0.1.10` (dev) и `>=0.1.10` (peer): 129 юнит-тестов, **3/3 сценария воркшопа** с настоящей моделью на версии из npm.

### Что узнали

- **Промпт адаптера — это код, и его формулировки ломают поведение.** Перевод «слово в слово» изменил смысл для модели, которая сама является агентом.
- **Проверять надо ровно то, что будет опубликовано.** Мои прогоны на tarball из `pnpm pack` прошли, а в реестр ушёл другой артефакт.
- **Fallback-логика инструментов требует сценарных тестов:** каждое исправление граничного случая (шаг 11 → шаг 15) надо прогонять на вопросах пользователя, а не только на юнит-тестах.

---

## Шаг 16. Память диалога через сессии ADK

**Чтобы** на встречный вопрос агента («want me to…?») или уточнение («which version introduced **it**?») можно было ответить,
**делаем** сессии ADK. Никакой своей истории: ADK сам кладёт в сессию вопросы, вызовы специалистов и ответы.

- **Investigator:** один `InMemorySessionService`. `startSession(id?)` продолжает сессию или начинает новую (неизвестный id после перезапуска `nxo` — тоже новая, с тем же id). `ask(question, { sessionId })` идёт через `new Runner({ …, sessionService }).runAsync({ userId, sessionId, newMessage })` вместо `runEphemeral`. Оркестратора по-прежнему собираем на каждый `ask()` — сессия живёт в сервисе, а не в объекте агента.
- **Память только у оркестратора.** Специалисты (`AgentTool`) стартуют с чистого листа и получают контекст через запрос оркестратора — их промпты не растут.
- **Протокол:** `ChatRequest { question, sessionId? }`; событие `status` несёт `sessionId`; коллектор проверяет формат id (`[\w-]{1,100}`). Второй вопрос в ту же сессию, пока идёт первый, получает ошибку «this chat is still answering the previous question», иначе история перемешается.
- **`MockLlm`** смотрит только на текущий ход (после последнего вопроса пользователя). Иначе на втором вопросе заглушка решила бы, что всё уже вызвано.
- **UI:** `sessionId` берётся из первого `status`, кнопка «New chat» начинает новый разговор.
- Сессии в памяти процесса и пропадают при перезапуске. Для воркшопа достаточно (в ADK есть `DatabaseSessionService`).

### Как тестировали

1. **Юнит-тесты: 135 → 137** (было 129):
   - заглушка на втором вопросе снова вызывает инструменты;
   - **шпион-модель**: на втором ходу оркестратор получает первый вопрос, ответ на него и новый вопрос, специалисты снова работают; в новой сессии первого вопроса нет;
   - неизвестный id после перезапуска принимается;
   - занятая сессия отклоняет второй вопрос, после ответа снова свободна;
   - коллектор передаёт `sessionId` и отклоняет `../etc` и числа.
2. **Мутации:** вернуть `runEphemeral`; заглушка по всей истории; без блокировки — каждая роняет свой тест.
3. **Настоящая модель**, `e2e` сценарий 4: «Checkout is slow. What's the slowest operation?» → «Which deployment introduced **it**? p95 before and after?» — **2 из 3**. Второй ход **8s против ~45s** у первого: оркестратор отвечает по памяти, без специалистов. В неудачном прогоне «which deployment» понят как «id/время деплоя», которых в данных нет.
4. **Сквозной тест в браузере** (`nxo collector --demo`, `OBSERVE_AI=real`): первый вопрос → отчёт + карточки регрессии, трейсов и горячей точки; уточнение «Which version introduced it, and what exactly takes the time inside it?» → почти мгновенно «v2… `chargePayment` (`lib/payment.ts`) 2490 из 2510 ms»; в запросе браузера ушёл `sessionId`; «New chat» очистил экран, и следующий запрос ушёл **без** `sessionId`.

### Что узнали

- **Уточнения по памяти — быстрые (секунды), но без карточек:** инструменты не вызываются, поэтому доказательства только в первом ответе. Можно просить оркестратора ссылаться на прошлые карточки или перепроверять данные на вопросы «с цифрами».
- В TypeScript пакета пришлось поднять `target`/`lib` до ES2023 (`findLastIndex`), что согласуется с требованием Node 22+.
- У shadcn `Button` по умолчанию `type="submit"`. Кнопка вне формы безвредна, но явный `type="button"` защищает от случайной отправки, если разметка поменяется.
- **AI-ревью в хуке заблокировало коммит — два настоящих бага в блокировке сессии:**
  1. **Гонка (TOCTOU):** `busy.has()` проверялся синхронно, а `busy.add()` стоял после `await startSession()` — два одновременных запроса в одну сессию проходили оба. Теперь переданный `sessionId` резервируется **до** любого `await`.
  2. **Таймаут снимал блокировку, хотя расследование продолжалось в фоне** и писало в ту же сессию. Теперь после таймаута сессия освобождается, только когда фоновое расследование действительно закончилось.

  Два теста («ровно один из двух одновременных запросов», «после таймаута сессия занята, пока фон не кончится»); мутации, воспроизводящие старый код, роняют каждый. **Тестов 137.** Урок тот же, что в шаге 12: блокировки и таймауты требуют тестов на конкурентность, а не только на счастливый путь.

---

## Шаг 17. Детектор аномалий: чат сообщает о проблеме сам

**Чтобы** в финале демо сказать «смотрите, я ничего не делаю», а приложение само нашло и объяснило проблему,
**делаем** детектор и проактивные расследования.

**`AnomalyDetector`** (`next-observe/debug`) — чистый класс с подставляемыми часами:
- скользящее окно **10s** по времени получения спанов; считаются **только серверные запросы** (`kind = server`). Внутренние спаны Next (~7 на запрос) размыли бы 30% ошибок ниже порога — это исправление к исходному плану;
- правила: доля ошибок **> 20%**; доля медленных (> **1000 ms**) **> 30%**; тишина **> 120s** после того, как трафик был;
- **минимум 5 запросов** в окне — «1 из 1» не 100%; **cooldown 5 минут** на тип;
- аномалия несёт операции-виновники; `questionFor(anomaly)` превращает её в вопрос агентам с этими фактами.

**Коллектор:** при приёме отдаёт спаны детектору, раз в 5s проверяет окно. При аномалии:
- событие `anomaly` уходит всем вкладкам через **SSE `GET /api/chat/events`**;
- если есть агенты — **расследование запускается само** тем же обработчиком чата; его `status/step/card/report` идут в тот же поток с тем же `turnId`;
- расследования **в очереди, по одному**;
- новая вкладка получает недавние проактивные события при подключении; у каждого события `seq`, клиент пропускает повторы после переподключения `EventSource`;
- heartbeat-комментарий раз в 15s держит SSE живым через прокси.

**CLI:** детектор включён по умолчанию (`OBSERVE_DETECTOR=off` выключает), баннер: `detector errors > 20%, slow (>1000ms) > 30%, silence > 120s → agents investigate on their own`. Без ADK аномалии всё равно показываются.

**UI:** подписка на поток; проактивное сообщение — красная плашка аномалии (тяжесть, доля, окно, операции) вместо пузыря вопроса, под ней шаги «agents are investigating on their own…», карточки и отчёт. Ввод блокируют только свои вопросы. Когда проактивное расследование закончилось, **следующий вопрос продолжает его сессию** («is this new?»).

**Генератор трафика** `e2e/traffic.mjs`: `node e2e/traffic.mjs healthy 15 failing 25` — серверные спаны `shop@v2` по фазам (`healthy` / `failing` — 40% `Inventory service timeout` / `slow` — 40% checkout > 2s). Засеянные `--demo` данные детектор не видит — он смотрит только на приём.

### Как тестировали

1. **Юнит-тесты: 152 → 153** (было 137):
   - детектор: здоровый трафик; ошибки с виновником первым; **внутренние спаны не размывают долю**; медленные; минимум выборки; окно забывает старое; cooldown; тишина только после трафика; текст вопроса;
   - проактивный поток через **настоящий SSE**: 40% ошибок → `anomaly` → `status` → `report` с одним `turnId` и `seq` 1, 2, 3; без агентов — только аномалия; поздняя вкладка получает историю; две аномалии разом → расследования **строго по очереди**; здоровый трафик → тишина;
   - CLI: баннер детектора и `OBSERVE_DETECTOR=off`.
2. **Мутации (6):** все спаны вместо серверных, без минимума выборки, без cooldown, без очереди, детектор не получает спаны, без повтора истории — каждая роняет свой тест.
3. **Сквозной тест в браузере** (`nxo collector --demo` + генератор; чат открыт заранее, **ни одного клика**):
   - `mock`: 15s здорово → 0 проактивных сообщений; ~5s после начала ошибок → «High error rate · 30% of 40 requests failed in 10s, `GET /api/inventory/[id]` 12 errors», 10 шагов, карточки, отчёт; одно сообщение за 25s фазы (cooldown);
   - **настоящая модель**: «38% of 40 requests» → оркестратор **сам** → `error_agent` → `get_errors` → `get_trace` → карточка «Failing 51%» → отчёт: точное исключение (44 случая), «сбой внутри самого обработчика, дочерних вызовов нет» — верно для генератора;
   - уточнение «Is this new? Did the latest deployment start it?» ушло **с `sessionId` проактивного расследования**, агент понял «this» = ошибки inventory.

### Что узнали

- **Пробел в инструментах для «это новое?»:** агент честно ответил «нет данных о времени деплоев». Сравнение версий ответило бы (в данных `inventory.check` падает на 30% и в v1, и в v2 — проблема не новая), но `compare_versions` есть только у латентного агента, а вопрос ушёл агенту трафика. Нужно: `compare_versions` у агента ошибок и время первого появления каждой версии в `get_services`.
- **Первая доля в окне смешанная** (30–38%, а не 40%): окно захватывает хвост здоровой фазы. Для демо это даже лучше — видно, что детектор считает окно.
- **12 ошибок «(no message)»** в отчёте — корневые спаны демо-данных помечены ошибкой без сообщения. Правильнее, чтобы демо-данные выглядели как настоящий OTel (сообщение на корневом спане).
- **Ссылки на трейсы из одинаковых начальных нулей** (id демо-данных и генератора) выглядели одинаково — теперь показываем начало и конец id.
- **AI-ревью хука было недоступно**, коммит прошёл без него. Раз в шагах 12 и 16 ревью ловило гонки, проверили конкурентные места сами и нашли: расследование из очереди может пережить `collector.close()` и писать в уже закрытые SSE-ответы — `ERR_STREAM_WRITE_AFTER_END` в процесс. Исправили (пишем только в открытые ответы, при закрытии список подписчиков очищается). Первый тест баг **не** воспроизводил — клиент отключался раньше закрытия и подписчик уже удалялся; усиленный тест держит вкладку подключённой в момент закрытия и на старом коде падает. **Тестов 153.**

---

## Шаг 18. `CLAUDE.md` и стартовое приложение Porto Shop

**Чтобы** новая сессия стартовала с той же строгостью, а участникам было на чём работать,
**делаем**:
- `CLAUDE.md` в `nextjs-observe`: структура, команды, правила (минимальные шаги, мутационная проверка, e2e на tarball, журнал), git и хуки, публикация Kitana;
- **стартовое приложение** `workshop-ai-observability` (отдельный репозиторий): Next.js 16 «Porto Shop» с тремя заложенными проблемами — их находят агенты, а не README.

| Проблема | Где | Как проявляется |
|---|---|---|
| медленный платёж в **v2** («ретраи без таймаута») | `lib/payment.ts` | `SHOP_VERSION=v1` — 150–300 ms, `v2` — 1.4–2.5 s |
| **N+1** в каталоге | `lib/catalog.ts` → `lib/db.ts` | `getProductIds` + 5 × `getProductById` подряд |
| **~30% таймаутов** склада | `lib/inventory.ts` | `Inventory service timeout: upstream not responding` → 500 |

- `'use observe'` на файлах `lib/`, `withObserve()`, `instrumentation*.ts` — подключение как у пользователя.
- **Два «деплоя»:** `npm run observer` (наблюдатель отдельно) + `npm run dev:v1` → нагрузка → `npm run dev:v2` → нагрузка. `nxo dev` «всё в одном» терял бы историю v1 при перезапуске — поэтому наблюдатель отдельно, как в проде. Скрипты кросс-платформенные (без `VAR=… cmd`, у участников будет Windows).
- `npm run load [сек]` — нагрузка по всем маршрутам; сначала проверяет, что по `BASE_URL` отвечает **именно магазин**.
- README для участников — на английском.

### Проверка на настоящем приложении и настоящей модели

`OBSERVE_AI=real npm run observer` → `dev:v1` + 40s нагрузки → `dev:v2` + 40s → три вопроса через `/api/chat`:

| Вопрос | Ответ агентов | Карточки | Время |
|---|---|---|---|
| Checkout slow, which deployment? | регрессия в **v2** ×7.5, причина — `chargePayment` | регрессия `POST /api/checkout` v1→v2 330→2487 ms; **горячая точка `lib/payment.ts`** 2450/2487 ms | 51s |
| 500 on product pages | **источник** `checkInventory` (`lib/inventory.ts`), точное исключение, 24%; маршрут и GET — «пассивные жертвы» | ошибки + горячая точка `lib/inventory.ts` | 32s |
| Catalog slow, nothing stands out | **N+1: 5 × `getProductById` в `listProducts`**, 100/126 ms; по `compare_versions` — старая проблема, не из релиза | **N+1 · 5 × getProductById** | 59s |

Все три — ровно заложенные баги, с файлами кода.

### Что узнали

- **Детектор слепнет на реалистичной смеси маршрутов.** 30% ошибок склада — это ~12% от всех серверных запросов (склад — 2 из 5 типов), ниже порога 20%. На синтетическом генераторе этого не было видно. Сработал он лишь раз, на маленьком окне (2 из 7). **Нужно правило по каждой операции** — следующий шаг.
- **Порт 3000 был занят другим приложением** (чужой `next-server`), магазин поднялся на 3002, а нагрузка ушла в чужое приложение (79 «ошибок» из 99). Теперь `load` проверяет, что отвечает магазин, и подсказывает `BASE_URL`. У участников это случится.
- **Шум Next в карточках:** внутренний спан `executing api route (app) /api/...` даёт дубли карточек регрессии и ошибок рядом с настоящими операциями. Стоит предпочитать спаны кода и корневые запросы.
- **AI-ревью хука заблокировало коммит** стартового приложения: `quantity` из тела запроса без проверки шёл в сумму платежа. Исправлено (целое 1–10, иначе 400), проверено шестью запросами.
- Хук перенёс первый коммит нового репозитория в ветку `WOR-…`. Для публикации нужен GitHub-репозиторий, и `master` в нём создаётся осознанно (как было с `nextjs-observe`).
- `next-observe` пока подключён из tarball (`file:…tgz`) — для участников пакет нужно опубликовать в npm.

---

## Шаг 19. Детектор по операциям и битые вызовы инструментов

**Чтобы** финальное демо на Porto Shop срабатывало само и доходило до полного отчёта,
**делаем** две правки, которые показало реальное приложение.

### 1. Правило детектора по каждой операции

- На реалистичной смеси маршрутов 30% ошибок склада — это ~10–12% от всех серверных запросов, ниже общего порога 20%. Детектор молчал.
- Теперь, кроме общей доли, считается доля **по каждой операции** (минимум 5 её запросов в окне). У аномалии `scope: 'all' | 'operation'` и `subject { service, operation }`; вопрос агентам и заголовок в UI — про эту операцию («High error rate · 50% of 10 GET /api/inventory/[id] requests failed in 10s»).
- Если общая доля уже сработала для этого типа, операции отдельно не дублируются. Cooldown у операционных аномалий — свой на каждую операцию.
- Тесты: реалистичная смесь → аномалия по операции, общей нет; минимум выборки для операции; раздельный cooldown (две сломанные операции — обе); без дублей при общей; текст вопроса. Мутации «без правила по операциям» и «общий cooldown» роняют тесты. **Всего 158.**
- На Porto Shop: `npm run dev:v1` + `npm run load 45`, чат открыт заранее — через ~15s аномалия по `GET /api/inventory/[id]` (50%, critical) и расследование **без единого клика**.

### 2. Отчёт оказывался сырым JSON — настоящая причина

- Дважды подряд проактивный отчёт был `{"tool_call":{"name":"latency_agent",…}}`, а в шагах не было вызова `orchestrator → latency_agent`.
- **Первая гипотеза была неверной** («специалист пытался вызвать чужого агента»). Побайтный разбор строки из браузера показал: JSON **битый** — в конце `}}` вместо `}}}`. Модель потеряла закрывающую скобку, строгий парсер Kitana не распознал вызов, и он ушёл как текст; цикл агентов остановился, не вызвав второго специалиста. Вероятно, так же объясняется «специалист не вызвал инструмент» в кейсе 2 шага 10.
- **Kitana 0.1.11:** если ответ *начинается* как вызов инструмента, но не разбирается, пробуем дописать до трёх `}`. Обычный текст, неизвестные инструменты и незакрытые строки вызовом не считаются. Обе сегодняшние строки теперь разбираются; тесты Kitana 52/52, мутация «без починки» роняет тест.
- **`next-observe`:** если итоговый текст всё же начинается с `{"tool_call":`, он не показывается как отчёт — пользователь видит честное «the agents did not finish the report…», карточки остаются. Проверка по началу строки, а не `JSON.parse` — первая версия защиты пропустила именно битый JSON. В инструкции специалистов добавлено «только свои инструменты; если данных не хватает — скажи».
- **Итог на Porto Shop (проактивное расследование, настоящая модель):** до исправления **0 из 2** полных отчётов, после — **2 из 2**: `error_agent` → `get_errors` → `get_trace` → `latency_agent` → статистика, сравнение версий, трейс → полный отчёт с исключением, источником `checkInventory` (`lib/inventory.ts`) и разбором латентности. **Тестов 160.**

### Что узнали

- **Первое правдоподобное объяснение надо проверять на сырых данных.** Две гипотезы подряд оказались неверными; ответ дал побайтный текст ответа, а не пересказ.
- Защита, которая «повторяет» строгость парсера (`JSON.parse`), пропускает ровно тот случай, от которого защищает.
- Kitana 0.1.11 пока установлена из tarball — после публикации поднять зависимость в `next-observe` и в Porto Shop.

---

## Шаг 20. `next-observe` готов к публикации в npm

**Чтобы** участники ставили пакет обычным `npm install`, а не из локального tarball,
**делаем** пакет публикуемым.

- Версия **0.1.0**; `author`, `repository` (с `directory`), `homepage`, `bugs`, `keywords`, `engines: node >= 22`; LICENSE (MIT, Andrei Tazetdinov — как у Kitana).
- README пакета (для страницы npm): быстрый старт в три файла, `'use observe'`, агенты и режимы `OBSERVE_AI`, CLI, переменные окружения, точки входа. Корневой README репозитория переписан: старое описание (`@nextjs/observe`, Docker, Fastify) не соответствовало продукту.
- `prepublishOnly: npm test && npm run build` — непроверенную или несобранную версию опубликовать нельзя.
- **`next` — опциональная peer-зависимость:** ради `nxo collector` (например, на дроплете) npm 7+ иначе ставил бы весь Next.js.

### Как проверили

- `npm pack --dry-run`: в пакете только `dist` (с собранным UI), README, LICENSE — без исходников и тестов; 268 kB, 92 файла.
- **Установка как у пользователя:** пустая папка → `npm install next-observe-0.1.0.tgz` → 64 пакета, **без Next.js** (53 MB) → `npx nxo --help` → `npx nxo collector --demo`: UI отдаётся, чат честно выключен с подсказкой, демо-данные на месте. Сценарий Next-приложения на tarball проверен в шагах 18–19 на Porto Shop.
- 160 юнит-тестов, type-check пакета и UI.

**Публикует пользователь** (npm-вход у него): `cd packages/next-observe && npm publish` — у пакета нет `workspace:`-зависимостей, поэтому здесь подходит обычный `npm publish`; `prepublishOnly` сам прогонит тесты и сборку.

---

## Шаг 21. Свои агенты проекта: `observe.agents.ts`

**Чтобы** участники воркшопа писали своего специалиста сами, а не правили код пакета,
**делаем** специалистов данными и подгружаем файл проекта.

- **Специалист = данные** (`src/agents/specialists.ts`): `name`, `description`, `instruction`, `tools` (подмножество шести инструментов). Встроенные latency/error/traffic — те же, только вынесены из кода в `BUILT_IN_SPECIALISTS`.
- Правила «только факты из инструментов», «только свои инструменты», «по-английски» дописываются к **любой** инструкции автоматически — участник пишет только суть.
- Инструкция оркестратора **генерируется** из описаний специалистов: добавили своего — оркестратор о нём знает.
- `defineSpecialist()` проверяет имя (snake_case, не `orchestrator`), непустые тексты, известные инструменты — ошибка сразу понятная: `unknown tools run_sql — available: …`.
- **`observe.agents.{ts,mts,js,mjs}` в корне приложения:** то же имя, что у встроенного, — заменяет его; новое имя — добавляется. `nxo` показывает это в баннере:
  ```
  agents     observe.agents.ts: latency_agent (replaces built-in); built-in: error_agent, traffic_agent
  ```
- `.ts` без сборки: Node ≥ 22.18 сам убирает типы, поэтому `engines: node >= 22.18`. Предупреждение Node `MODULE_TYPELESS_PACKAGE_JSON` (у Next-приложений нет `"type": "module"`) глушим — только для нашего файла и только на время импорта.

```ts
// observe.agents.ts — то, что пишет участник
import { defineSpecialist } from 'next-observe/agents'

export default [
  defineSpecialist({
    name: 'latency_agent',
    description: 'Finds slow operations and the deployment that made them slow',
    instruction: `You investigate slowness. First call compare_versions: a p95 ratio above 2 between versions is a regression —
name the operation, both versions and the ratio. Then open one slow trace (search_traces, get_trace) and name the span
with the highest selfMs and its code file.`,
    tools: ['compare_versions', 'search_traces', 'get_trace'],
  }),
]
```

### Находка на настоящей модели: модель угадывает имя сервиса

Первый прогон этого агента на Porto Shop (демо-данные, Claude через Kitana): отчёт верный про `chargePayment` в `lib/payment.ts`, но «не могу подтвердить, какой деплой виноват». Причина — у агента участника нет `get_services`, и модель **угадала** `service: "checkout"`. Фильтр по сервису был точным → пустой результат. Для имён операций у нас давно есть фолбэк с `note`, а для сервисов не было.

**Исправили в инструментах, а не в промпте:** неизвестный сервис → данные по всем сервисам + `note: no service "checkout" (services: shop), showing all services instead`; регистр не важен. Повторный прогон: модель снова начала с `checkout`, прочитала заметку, следующим вызовом взяла `shop` — отчёт: `POST /api/checkout` p95 320 → 2510 ms (**×7.8**) между v1 и v2, 2490 ms self-time в `chargePayment` (`lib/payment.ts`), карточки regression + traces + hotspot.

### Как тестировали

- Юнит: валидация `defineSpecialist` (7 случаев), слияние, расследование с MockLlm — каждый специалист вызывает **только свои** инструменты; записывающая модель проверяет, что специалист получил свою инструкцию + общие правила, а оркестратор — список специалистов; CLI на временных проектах: `.ts` с аннотациями типов, одиночный `export default` в `.mjs`, без файла, 5 понятных ошибок (неизвестный инструмент, дубль имени, нет `default`, синтаксическая ошибка, два файла сразу); фолбэк по сервису во всех четырёх фильтрующих инструментах. 181 тест (+4 с настоящей моделью, пропускаются).
- Мутации (9): все инструменты каждому специалисту; встроенный не заменяется; без общих правил; CLI не передаёт специалистов; без проверки дублей; два файла разрешены; старый точный фильтр сервиса; регистрозависимое сравнение; `search_traces` игнорирует найденное имя — каждый раз падает тест.
- E2E на упакованном tarball в Porto Shop под обычным Node (не vitest): баннер, чистый вывод без предупреждения, mock-чат вызывает инструменты замещённого агента, прогон с настоящей моделью — выше.

### Что узнали

- У агента с урезанным набором инструментов модель **додумывает аргументы**. Это хороший момент для воркшопа: почему инструменты должны прощать ошибки и объяснять себя (`note`), а не возвращать пустоту.
- Сделать специалистов данными оказалось дешевле, чем писать документацию «как править investigator.ts»: встроенные агенты стали примером того же формата.

---

## Шаг 22. Внутренние спаны Next.js не дублируют проблемы

**Чтобы** одна проблема была одной находкой, а не тремя,
**делаем** так, чтобы агенты не видели внутренние шаги Next.js.

Что было на настоящем Porto Shop: медленная оплата видна как `POST /api/checkout`, `executing api route (app) /api/checkout` и `chargePayment`, падения инвентаря тоже трижды; в списках операций — `render route`, `resolve page components`, `start response`, `build component tree`…

- **Признак по атрибутам, а не по именам:** у спанов Next есть `next.span_type`. Запрос (`kind: server`, `BaseServer.handleRequest`) — это эндпоинт, его оставляем; остальные спаны с `next.span_type` — внутренности фреймворка (`isFrameworkSpan`, `src/collector/framework.ts`).
- **Агрегаты агентов** (`get_operation_stats`, `compare_versions`, `get_errors`) пропускают внутренние спаны — флаг `hideFramework` в фильтрах хранилища. API и UI показывают всё как было.
- **`get_trace` для агента:** внутренние спаны скрыты, их дети подвешены к ближайшему видимому предку — N+1 «родитель» и первый спан с ошибкой теперь код приложения, а не `executing api route …`. Сколько скрыто — `nextInternalSpansHidden`. Трейс только из спанов Next показывается как есть.
- **Время внутри скрытых спанов не приписываем обработчику:** `selfMs` всегда считается от настоящих детей, а собственное время скрытых спанов идёт в `nextInternalMs` ближайшего видимого предка. Первая версия складывала его в `selfMs` родителя — и настоящая модель отчиталась про «необъяснимые 500 мс в обработчике». Поймали только прогоном на реальном приложении.
- Демо-данные (`--demo`, тесты) теперь как настоящие: спан запроса с `next.span_type` и обёртка `executing api route (app) …` вокруг кода.

### Как тестировали

- Юнит: внутренних спанов нет в статистике, сравнении версий и ошибках; `get_trace` подвешивает детей и считает скрытые; разбиение времени `selfMs` / `nextInternalMs`; трейс только из спанов Next. Ожидания старых тестов (глубина, N+1-родитель, число спанов) обновлены осознанно. 184 теста.
- Мутации (7): спан запроса считается внутренним; ничего не считается внутренним; хранилище игнорирует флаг; нет защиты «весь трейс из Next»; нет переподвешивания; время скрытых спанов теряется; `selfMs` по видимым детям — каждый раз падают тесты.
- E2E на tarball: Porto Shop v1 → v2 под нагрузкой, настоящая модель. Ошибки: две карточки (источник `checkInventory` в `lib/inventory.ts` + эндпоинт-жертва) вместо трёх. «Did the last deployment make anything slower?» → `chargePayment` ×8 (300 → 2414 ms), `lib/payment.ts`.

### Что узнали

- **Холодная компиляция в dev — ложная регрессия.** Медленные запросы к `/api/inventory/[id]` — ровно первые после каждого старта `next dev` (587 ms против ~20): ~480 ms между спанами Next, не покрытые ни одним спаном, — Turbopack компилирует маршрут. На ~18 запросах версии один холодный запрос даёт p95 ×5, и агенты честно называют это регрессией v2. На воркшопе это будет при каждом переключении версии — следующий шаг.
- Сводка трейса для `search_traces` (общая с UI) по-прежнему считает ошибки всех спанов, включая обёртку Next (3 вместо 2) — расхождение с `get_trace` известно и оставлено.

### Kitana 0.1.11 опубликована

Пользователь опубликовал `@kitana-sdk/adk` 0.1.11 (ремонт обрезанных вызовов инструментов, шаг 19) — из `packages/adk` через `pnpm publish` (из корня монорепо `pnpm publish` падает: у корневого `package.json` нет версии). Проверка из реестра: чистая папка, `npm i @kitana-sdk/adk@0.1.11` → зависимость `@kitana-sdk/core ^0.1.6` (не `workspace:`), spike оркестратора с Claude CLI: оба специалиста вызвали инструменты, 5/5 проверок (в одном из двух прогонов модель пересказала текст исключения вместо цитаты — разброс формулировок, не протокол). В `next-observe` — `^0.1.11` в dev и `>=0.1.11` в peer.

---

## Шаг 23. Два пакета: `next-observe` в приложение, `nxo` — обзервер через `npx`

**Чтобы** в приложении участника не было ничего, кроме OpenTelemetry, а обзервер с агентами запускался одной командой,
**делаем** из одного пакета два.

`next-observe` 0.1.0 опубликован в npm (пользователь) и проверен из реестра: чистая папка, CLI, UI, демо, mock-чат. Porto Shop переведён на него. И сразу стало видно проблему: в `package.json` магазина появились `@google/adk`, `@google/genai`, `@kitana-sdk/adk`. Обзервер был командой `nxo` **внутри** `next-observe`, агенты запускались в его процессе, а зависимости Node искал в `node_modules` приложения — поэтому ADK приходилось ставить в приложение (опциональные peer-зависимости). Для воркшопа это плохой пример: обзервер и приложение — разные вещи.

| Пакет | Где | Что |
|---|---|---|
| `next-observe` 0.2.0 | зависимость приложения | `withObserve`, `register`, браузерный OTel, `'use observe'`, типы для `observe.agents.ts`. 14 КБ, без AI |
| `nxo` 0.1.0 | `npx nxo dev`, глобально или на сервере | коллектор, UI, детектор, агенты; ADK, genai, Kitana, zod — **обычные** зависимости |

- Имя `nxo` — потому что `npx nxo dev` работает без установки, только если пакет называется как команда.
- Граница была чистой: код обзервера ничего не импортировал из кода приложения. Переезд — `git mv` с историей: collector, debug, agents, CLI, UI, их тесты и e2e.
- `next-observe/agents` — только типы и `defineSpecialist` (возвращает объект как есть), без зависимостей: файл участника импортирует его из приложения. Проверяет специалистов `nxo` при загрузке файла, как и раньше. Чтобы два списка инструментов не разъехались, тест в `nxo` сравнивает их.
- Из `nxo` убраны ветки «ADK не установлен» и «Kitana не установлена»: теперь это невозможно, подсказка «поставьте ADK в проект» — ровно то, от чего уходим.
- У `next-observe` убраны `bin`, `collector`, `debug`, полные `agents`, `zod`, peer ADK/Kitana; `next` теперь обязательная peer-зависимость (пакет только для приложений).

### Как проверили

- `next-observe`: 36 тестов; `nxo`: 148 тестов (тест «чат выключен без ADK» удалён вместе со сценарием; новый — синхронность списков инструментов, мутация «лишний инструмент» его роняет). Type-check обоих пакетов и UI.
- **Путь участника на tarball'ах:** копия Porto Shop, в зависимостях только `next-observe` 0.2.0 — 91 пакет вместо 277, ни `@google`, ни Kitana, ни бинарника `nxo` в приложении. `npx --package=nxo-0.1.0.tgz nxo dev` → обзервер скачался сам, поднял UI и `next dev`, подхватил `observe.agents.ts` приложения (импорт `next-observe/agents` резолвится без ADK), трейсы идут, mock-чат вызывает инструменты замещённого агента.
- Настоящая модель через Kitana из зависимостей `nxo`: «Why is checkout slow?» → ×7.8 в `chargePayment` (`lib/payment.ts`), карточки regression + hotspot + traces.

### Что узнали

- При первом `npx nxo` npm печатает два `deprecated` (`uuid@9`, `node-domexception`) — из транзитивных зависимостей `@google/adk` 2.2.0 (последняя), убрать не можем. `node-domexception` ещё и через Kitana: `@kitana-sdk/core` держит `@anthropic-ai/sdk@0.30.1` — обновить в Kitana.
- Опубликованный `next-observe` 0.1.0 с `bin: nxo` у кого-то в проекте перекроет `npx nxo` (npx предпочитает локальный бинарник) — поэтому 0.2.0 без `bin`, а 0.1.0 стоит пометить deprecated после публикации.

**Публикует пользователь:** сначала `nxo` 0.1.0, затем `next-observe` 0.2.0 (из `packages/<name>`, `npm publish`). После — Porto Shop: убрать ADK/Kitana из зависимостей, скрипты через `npx --yes nxo@^0.1 …`.

---

## Шаг 24. Обзервер называется `next-observer`

**Чтобы** обзервер можно было опубликовать,
**делаем** другое имя пакета: npm отклонил `nxo`.

`npm publish` → `403 Package name too similar to existing packages nx, xo, np, n3, nib, nps, nwb, nyc, nsp, net`. Проверка имени при `npm view` (404 = свободно) этого не ловит — правило похожести срабатывает только при публикации. `next-observe` 0.2.0 к этому моменту уже вышел с README про `npx nxo dev`.

- Пакет и папка: `nxo` → **`next-observer`** (`git mv`). Пара читается сама: приложение — `next-observe`, обзервер — `next-observer`. Выбрал пользователь из трёх вариантов (`@next-observe/cli` и `@ataztech910/nxo` — длиннее для участника).
- Два бинарника: `next-observer` (его запускает `npx next-observer dev` — npx берёт бинарник с именем пакета) и короткий `nxo` для глобальной установки.
- `bin` без `./`: npm 11 нормализует `./dist/bin.js` → `dist/bin.js` и пишет пугающее «script name … was invalid and removed», хотя бинарник остаётся (у `next-observe` 0.1.0 в реестре он есть). Проверили на минимальном пакете.
- `next-observe` 0.2.1 — только README и описание с новым именем.

### Как проверили

- 148 + 36 тестов, `npm publish --dry-run` без предупреждений, в архиве `bin: { next-observer, nxo }`.
- Копия Porto Shop на `next-observe` 0.2.1 + `npx --package=next-observer-0.1.0.tgz next-observer dev`: баннер, `observe.agents.ts`, трейсы, mock-чат.

**Публикует пользователь:** `next-observer` 0.1.0, затем `next-observe` 0.2.1; `npm deprecate next-observe@0.1.0` с новым текстом и `npm deprecate next-observe@0.2.0` (README про несуществующий `nxo`).

---

## Шаг 25. Холодный старт — не регрессия

**Чтобы** перезапуск `next dev` при «деплое» v2 не выглядел как замедление,
**делаем** так, чтобы обзервер узнавал первый запрос маршрута в новом процессе.

Сначала — что сделали между шагами: пользователь опубликовал `next-observer` 0.1.0 и `next-observe` 0.2.1 (0.1.0 и 0.2.0 помечены deprecated), Porto Shop переведён на них и выложен в GitHub (`ataztech910/workshop-ai-observability`, приватный до воркшопа): в приложении 91 пакет, скрипты — `npx --yes next-observer@^0.1 …`, в README — скачать обзервер заранее (Wi-Fi на конференции). Проверено из реестра: `npm run dev` и сценарий воркшопа на скриптах магазина.

Факт из шага 22: первый запрос маршрута после старта `next dev` — 580 мс против ~16 (Turbopack компилирует маршрут), и на ~18 запросах версии он и есть p95 → «регрессия ×5». Сначала проверили, чем такой спан отличается от обычного, — **ничем**: те же атрибуты, а в ресурсе нет ничего про процесс. Обзерверу не за что зацепиться.

- **`next-observe` 0.2.2:** `register()` добавляет стандартный атрибут ресурса `service.instance.id` — UUID на процесс (`globalThis.crypto`, работает и в Node, и в Edge). Каждый запуск `next dev` и каждый серверный инстанс в проде — свой id.
- **`next-observer` 0.1.1:** хранилище помнит самый ранний серверный спан на (сервис, инстанс, маршрут) — это холодный старт (`isColdStart`). Спаны приходят пачками не по порядку: более ранний вытесняет. Без `service.instance.id` (старый `next-observe`, чужие OTel-источники) ничего не помечается.
- Агентам: `get_operation_stats` и `compare_versions` считают латентность без холодных стартов и пишут в `note`, сколько исключено; операция, у которой только холодные запросы, не пропадает — помечена `onlyColdStarts`. `get_trace` ставит `coldStart: true` на такой запрос. Ошибки не прячем: упавший холодный запрос — всё равно ошибка.
- Детектор аномалий не видит холодные старты — перезапуск не повод для расследования.

### Как тестировали

- `next-observe`: id есть и одинаковый для всех вызовов в процессе (37 тестов).
- `next-observer`: отдельный файл тестов — пометка по инстансу и маршруту, порядок прихода, без id и не-серверные спаны, после вытеснения; сценарий «v1 30 запросов, перезапуск, v2 18 запросов» — p95 v2 без компиляции и ratio < 1.5; операция только из холодных; отметка в `get_trace`; детектор через настоящий приём OTLP. 157 тестов. Мутации (9): первый пришедший вместо самого раннего; не-серверные спаны; ключ без инстанса; холодные не исключаются; операции только из холодных пропадают; `compare_versions` без фильтра; `get_trace` без отметки; детектор видит холодные; заметка считает «только холодные» — каждый раз падают тесты (одна мутация сначала не применилась из-за экранирования в shell — повторили скриптом).
- E2E на tarball'ах: копия Porto Shop, `next-observer` отдельно, v1 → перезапуск → v2 под нагрузкой. Mock: карточки регрессий только `chargePayment` и `POST /api/checkout`, «8 cold-start request(s) left out» (4 маршрута × 2 запуска). Настоящая модель: «v2 — `chargePayment` ×9.1 (`lib/payment.ts`), checkout ×8.1, остальное ~1.1–1.2× — обычный шум».

### Что узнали

- Отличить холодный запрос по самому спану нельзя — нужен идентификатор процесса. Стандартный `service.instance.id` закрывает это и в dev, и для холодных стартов serverless в проде.
- Карточка «regression» появилась и для `GET /api/inventory/[id]` (p95 115 → 140 мс, ×1.2) — не из-за латентности (порог ×1.5), а из-за второго условия: доля ошибок выросла на ≥ 0.1. У инвентаря случайные 30% падений, и на 15–20 запросах доля скачет между версиями. Модель правильно назвала это шумом; карточке нужен минимум запросов или проверка значимости разницы долей.

**Публикует пользователь:** `next-observer` 0.1.1 и `next-observe` 0.2.2. После — Porto Shop: `next-observe@^0.2.2`.

---

## Шаг 26. Сервер шлёт в любой OTLP-бэкенд: стандартные переменные OTel

**Чтобы** приложение с `next-observe` могло отправлять трейсы не только в наш обзервер,
**делаем** серверный экспортёр настраиваемым так, как принято в OpenTelemetry.

Пользователь спросил про транспорт, и разбор нашёл четыре ограничения: путь `/v1/traces` дописывался всегда; из заголовков был только `x-api-key`; адрес один; браузерный прокси — rewrite, зашитый при `next build`; а обзервер не принимает protobuf. Решили закрыть все, по шагу: 26 — сервер, 27 — браузерный прокси, 28 — несколько получателей, 29 — protobuf в обзервере.

- `register()` читает стандартные `OTEL_EXPORTER_OTLP_ENDPOINT` (база, `+ /v1/traces`), `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` (полный URL как есть), `OTEL_EXPORTER_OTLP_(TRACES_)HEADERS` (`k=v,k2=v2`, значения percent-encoded) и `OTEL_EXPORTER_OTLP_(TRACES_)PROTOCOL` (`http/json` | `http/protobuf`; `grpc` — предупреждение и JSON: экспортёры `@vercel/otel` работают через fetch, в Node и Edge).
- Опции: `register({ endpoint, tracesUrl, headers, protocol })`.
- **Приоритет:** опции → `OBSERVE_ENDPOINT` → `OTEL_*` → локальный обзервер. `OBSERVE_*` главнее, иначе глобальная `OTEL_EXPORTER_OTLP_ENDPOINT` у человека увела бы трейсы мимо `next-observer dev`.
- Битые записи в заголовках пропускаются, а не роняют запуск приложения.
- Собственные запросы экспортёра в чужой бэкенд тоже не трассируются (`ignoreUrls`).
- `next-observe` 0.3.0 (новые возможности).

### Как тестировали

- 43 теста: база и полный URL, приоритеты (`OBSERVE` над `OTEL`, опции над всем), порядок слияния заголовков, разбор с битыми записями и процент-кодированием, выбор protobuf-экспортёра, `grpc` → предупреждение. Мутации (7): игнор полного URL; `OTEL` главнее `OBSERVE`; игнор traces-заголовков; без декодирования; битые записи не пропускаются; protobuf игнорируется; запросы экспортёра трассируются — каждый раз падает тест.
- E2E: фейковый «чужой бэкенд», записывающий путь, заголовки и тип; копия Porto Shop на tarball без `OBSERVE_ENDPOINT`, только `OTEL_*`: `POST /custom/otlp/traces`, `Authorization: Bearer xyz`, `x-team: porto` — в `application/json` и в `application/x-protobuf`.

### Что узнали

- Браузер пока по-прежнему идёт через rewrite на `OBSERVE_ENDPOINT` — это шаг 27. Наш обзервер на protobuf отвечает 415 — шаг 29.

---

## Шаг 27. Браузерный прокси при запуске + две ошибки шага 26

**Чтобы** адрес и ключи для браузерных трейсов задавались при запуске, а не при сборке, и не попадали в браузер,
**делаем** необязательный маршрут-прокси `next-observe/proxy`.

- Подложить маршрут из библиотеки в приложение Next не даёт: нужен файл в самом приложении. Поэтому по умолчанию ничего не меняется (rewrite, ноль файлов — для `next dev` и воркшопа этого хватает), а для прода — один файл в одну строку: `app/api/next-observe/[...path]/route.ts` → `export { POST } from 'next-observe/proxy'`. `withObserve()` находит его (в `app/` или `src/app/`) и направляет `/__observe/*` во внутренний маршрут вместо внешнего URL.
- `__observe` как папку использовать нельзя: папки с `_` в app router — приватные, не маршруты. Отсюда `api/next-observe`.
- Обработчик берёт настройки так же, как `register()` (общий модуль `exporter-config.ts` без `@vercel/otel`): `OBSERVE_*`, `OTEL_EXPORTER_OTLP_*`, заголовки добавляются на сервере. Только `v1/traces` (остальное 404), лимит 5 МБ (по заголовку и по факту), статус бэкенда пробрасывается, недоступный бэкенд → 502.

### Две ошибки шага 26, найденные прод-сборкой

E2E в этот раз — `next build` без адресов + `next start` с `OTEL_*` и настоящий браузер (Playwright). Фейковый бэкенд получил лишнее:

1. **Каждый серверный спан уходил дважды.** `@vercel/otel` 2.1.3 при заданном `OTEL_EXPORTER_OTLP_(TRACES_)ENDPOINT` сам добавляет свой экспортёр (по умолчанию protobuf) рядом с переданным `traceExporter` — нашли в его коде. В e2e шага 26 я считал запросы через `uniq -c`, и два одинаковых JSON-запроса склеились в «2» — принял за две пачки. Исправление: `spanProcessors: []`, а на Vercel с его коллектором (`VERCEL_OTEL_ENDPOINTS`, трейс-дрейны) — `['auto']`, там он добавляет только его.
2. **Имя сервиса в проде — `next-app`.** Next подставляет в сборку только буквальное `process.env.OBSERVE_SERVICE_NAME`; в шаге 26 разбор переехал на `env.OBSERVE_SERVICE_NAME` (параметр `env = process.env`) — подстановка пропала, а у `next start` такой переменной нет. В `next dev` Next кладёт `env` из конфига в `process.env`, поэтому dev этого не показал. Вернул буквальное обращение.

Обе ошибки — в смерженном, но не опубликованном 0.3.0; опубликованный 0.2.2 их не содержит.

### Как тестировали

- 54 теста `next-observe`: прокси (пересылка с серверными заголовками, адрес читается при запросе, статус бэкенда, только трейсы, 413 по заголовку и по размеру, 502), поиск маршрута в `app/` и `src/app/`, выбор rewrite; один экспортёр и `auto` на Vercel; имя сервиса из буквального `process.env`. Мутации (11) — каждая роняет тест.
- E2E: копия Porto Shop с файлом маршрута, `next build` **без** адресов (в `routes-manifest` только `/__observe/:path*` → `/api/next-observe/:path*`), `next start` с `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` + `Authorization` только при запуске, открыли страницы в браузере: бэкенд получил ровно 2 запроса — браузерные спаны (`workshop-ai-observability-browser`) и серверные (`workshop-ai-observability`), оба JSON, оба с `Bearer runtime-secret`.

### Что узнали

- Считать запросы нужно по одному, а не `uniq -c`: одинаковые дубли склеиваются.
- Прод-сборка ловит то, чего не видно в `next dev` (подстановка env, поведение `@vercel/otel`) — для транспорта e2e делаем на `next build` + `next start`.

---

## Шаг 28. Несколько получателей трейсов

**Чтобы** трейсы шли одновременно в наш обзервер и в корпоративный OTel-бэкенд,
**делаем** список получателей вместо одного адреса.

- `OBSERVE_*` описывает обзервер, `OTEL_EXPORTER_OTLP_*` — OTel-бэкенд. Заданы оба — каждый спан идёт в оба, **у каждого свои заголовки и протокол**: `Authorization` вендора не попадает в обзервер, `x-api-key` обзервера — к вендору. Это меняет правило шага 26 («`OBSERVE` главнее, `OTEL` игнорируется») — теперь работают оба.
- Ничего не задано — локальный обзервер; это же адрес по умолчанию у самого OTel, поэтому `OTEL_*_HEADERS`/`_PROTOCOL` применяются к нему (как в шаге 26). Один и тот же URL с обеих сторон — один получатель, заголовки объединяются.
- Из кода — полный контроль: `register({ destinations: [{ url, headers, protocol }, …] })`.
- `register()`: по `BatchSpanProcessor` на получателя, без `traceExporter` и без `'auto'` (кроме Vercel с его коллектором). Все адреса получателей — в `ignoreUrls`.
- Прокси браузерных спанов рассылает всем; браузер получает ответ первого получателя, остальные отправляются фоном — медленный или упавший вендор не задерживает и не ломает ответ. Без маршрута-прокси (rewrite) браузерные спаны идут только в обзервер.

### Как тестировали

- 59 тестов `next-observe`: оба получателя со своими заголовками и протоколом, один URL с двух сторон, `destinations`, по процессору на получателя; прокси — каждому свои заголовки, ответ первого, медленный/падающий второй не мешает. Мутации (8): OTEL-получатель теряется при заданном обзервере; `Authorization` вендора утекает в обзервер; ключ обзервера утекает к вендору; нет объединения одинаковых URL; `destinations` игнорируется; `register` шлёт только первому; прокси шлёт только первому; прокси ждёт остальных — каждый раз падают тесты.
- E2E: прод-сборка Porto Shop с маршрутом-прокси; обзервер — опубликованный `next-observer` из npm; «вендор» — фейковый бэкенд, считающий спаны. После захода на страницу в браузере: обзервер прибавил **23** серверных и **13** браузерных спанов, вендор получил ровно **23** и **13**, по одной пачке, с `Bearer vendor-secret`. Дублей нет.

---

## Шаг 29. Обзервер принимает OTLP protobuf и gzip — трейсы от любого OTel

**Чтобы** в `next-observer` можно было слать трейсы из любого приложения со стандартным OTel SDK или из OTel Collector,
**делаем** приём `application/x-protobuf` и `Content-Encoding: gzip` на `/v1/traces`.

- В плане (`SPRINTS.md`, фаза B) стоял `protobufjs` + `.proto`-файлы. Сделали свой декодер wire-формата (~200 строк, без зависимостей): из protobuf нужны только сообщения трейсов (`ExportTraceServiceRequest` → `ResourceSpans` → `ScopeSpans` → `Span`, `Event`, `Status`, `KeyValue`, `AnyValue`). Он переводит protobuf в ту же структуру, что OTLP/JSON, — дальше общий проверенный путь (`decodeOtlpJson`).
- 64-битные времена и `int` — через BigInt; отрицательные `int64` (varint в дополнительном коде) — `BigInt.asIntN`; неизвестные поля пропускаются (совместимость с будущими версиями), неверная длина и неподдерживаемый wire type — ошибка → 400.
- gzip для JSON и protobuf; лимит размера действует и **после распаковки** (`maxOutputLength`) — маленький gzip не раздуется в гигабайты (413). Другие кодировки и типы — 415 с подсказкой. На protobuf отвечаем пустым `ExportTraceServiceResponse` в protobuf, как требует OTLP.

### Как тестировали

- Контракт на настоящих байтах: одни и те же спаны через официальные `JsonTraceSerializer` и `ProtobufTraceSerializer` → после декодирования **полностью совпадают** (id, времена, kind, атрибуты включая отрицательный int, массивы, юникод, события, статус, ресурс, scope). Плюс обрезанное сообщение, лишнее неизвестное поле, пустое тело. Приём по HTTP: protobuf, gzip для обоих форматов, битый protobuf/gzip, gzip-бомба 64 КБ при лимите 1 КБ → 413. 167 тестов.
- Мутации (12). **Две сначала выжили:** без проверки длины поля и без ошибки на неизвестный wire type тесты проходили — «обрезанное сообщение» ловилось глубже, а случай «поле заявляет больше байт, чем осталось» молча давал укороченные данные. Добавили точечные тесты на вручную собранных байтах — теперь все 12 роняют тесты.
- E2E на tarball `next-observer` 0.2.0: (1) обычный Node-сервис на стандартном OTel SDK (`@opentelemetry/exporter-trace-otlp-proto`, `compression: 'gzip'`), без Next и без нашего пакета — 10 спанов `billing-worker` b7, ошибка `renderPdf` видна; (2) Porto Shop на `next-observe` 0.3.0 с `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` — спаны магазина на месте. Ни одного 415.

### Что узнали

- Мутация, которая «выжила», почти всегда значит, что тест ловит ошибку не там, где мы думаем. Обрезанный protobuf падал на чтении varint дальше по потоку, а не на проверке длины.

**Публикует пользователь:** `next-observe` 0.3.0 (шаги 26–28) и `next-observer` 0.2.0 (шаг 29).

---

## Шаг 30. Карточки регрессий без шума

**Чтобы** на экране воркшопа карточка «регрессия» означала настоящую регрессию,
**делаем** пороги, которые отличают сигнал от случайности.

Сначала — между шагами: пользователь опубликовал `next-observe` 0.3.0 и `next-observer` 0.2.0, проверили из реестра (обычный OTel-сервис в protobuf+gzip и магазин). Porto Shop — PR #1: `next-observe@^0.3.0` и `npx next-observer@^0.2` (диапазон `^0.1` никогда не взял бы 0.2.x).

- **Доля ошибок — z-тест для двух долей** (95%, `|z| ≥ 1.96`, минимум по 10 запросов в каждой версии; `debug/stats.ts`). Раньше хватало прироста ≥ 0.1, а у инвентаря случайные 30% падений: на 15–20 запросах доля «прыгает» на 10–15 пунктов между версиями. `compare_versions` отдаёт агенту `errorRateChangeSignificant`, описание инструмента объясняет, что `false` — шум; карточка — только при приросте ≥ 0.1 **и** значимости.
- **Латентность — ещё и абсолютный минимум +50 мс** к порогу ×1.5. Нашлось на реальных данных: `getProductById` 21.9 → 49 мс — ×2.2, но +27 мс у быстрой операции без всякого бага. Цифры остаются в выводе инструмента — агент их видит, просто без карточки.

### Как тестировали

- Z-тест на цифрах из реальных прогонов: 29% → 33% (32/18 запросов) и 29% → 44% — шум; 0% → 30% (30/30) — сигнал; те же +15 пунктов на 2000/2000 — сигнал; меньше 10 запросов, нулевой разброс — никогда; падение тоже значимо. Карточки: прирост ≥ 0.1 без значимости — нет карточки; ×2.2 при +27 мс — нет; ×1.1 при +100 мс — нет; ×10.7 при +2254 мс — есть. 174 теста.
- Мутации (9): карточка без значимости; без минимума запросов; односторонний тест; порог 0.2; неверная стандартная ошибка; флаг всегда `true`; без абсолютного минимума; без отношения (сначала выжила — добавили случай «1000 → 1100 мс»). Ещё одна выжила честно: проверка `se === 0` оказалась мёртвым кодом (`0 / 0 = NaN`, а `NaN >= 1.96` — `false`), убрали её.
- E2E: Porto Shop v1 → v2 под нагрузкой, обзервер из tarball (в одном прогоне — прямо в скрипте, чтобы видеть `compare_versions` целиком): инвентарь 26.7% → 22.2% и 14% → 0% — `significant=false`; карточки регрессий — только `chargePayment` ×8.1 и `POST /api/checkout` ×7.3.

### Что узнали

- «Порог по отношению» в одиночку шумит на быстрых операциях, «порог по разнице долей» — на малом трафике. Нужны оба измерения: относительное и абсолютное (или статистическое).

---

## Шаг 31. `compare_versions` помнит предыдущую версию после деплоя

**Чтобы** агент называл виновный деплой и через 15 минут после него,
**делаем** сравнение с последним окном трафика предыдущей версии, когда в текущем окне её уже нет.

Начинали с `--demo`, которое «замолкает» через пару минут, но сначала проверили, отчего. Проба на часах демо, сдвинутых вперёд: `+0` и `+5 мин` — `chargePayment v1→v2 ×8.3`; `+10 мин` — «only one version seen — nothing to compare». История v1 в демо — 12–8 минут назад, окно по умолчанию — 15 минут. **Это не про демо, а про прод:** после деплоя старая версия перестаёт слать трафик, и через окно сравнивать становится не с чем — ровно тогда, когда нужен ответ «какой деплой виноват». «Живое» демо — следующим шагом.

- Хранилище помнит, когда каждую версию видели в последний раз (`versionLastSeenMs` в `getServices`).
- Если у операции в окне одна версия, а у сервиса есть предыдущая, `compare_versions` берёт статистику предыдущей версии за **её последнее** окно той же длины и пишет в `note`: «v1 has no traffic in this window — compared with its last 15 min of traffic (until 9 min ago)».
- Именно последнее окно, а не вся история: давний инцидент в v1 не должен спрятать регрессию.

### Как тестировали

- Узкое окно (только v2) — сравнение v1 → v2 есть, с заметкой; через 20 минут — по-прежнему v1 → v2 ×8+; сервис действительно с одной версией — «only one version»; v1 с инцидентом 2 часа назад (3000 мс) и здоровая перед деплоем (200 мс) → сравнение с 200 мс, ×12. Два старых теста сужали окно, чтобы «спрятать» v1, и ждали «сравнивать не с чем» — это и было багом, переписали. 181 тест.
- Мутации (5): старое окно не используется; вся история вместо последнего окна; первая версия вместо предыдущей; без заметки; «первое появление» вместо «последнего» — каждый раз падают тесты.
- E2E в реальном времени: `next-observer collector --demo` из tarball, через 8½ минут (v1 уже вне окна) вопрос в чат → карточки регрессий `chargePayment` v1 → v2 ×8.3 и `POST /api/checkout` ×7.8.

---

## Шаг 32. Живой `--demo`: трафик не кончается, детектор срабатывает сам

**Чтобы** `next-observer collector --demo` работал как запасной вариант для сцены сколько угодно долго,
**делаем** демо с живым трафиком.

Шаг 31 починил главное (сравнение версий через 15 минут). Оставалось: демо-история заканчивалась минуту назад — агент трафика через пару минут видел «тишину», а детектор вообще не получал демо-спаны и ничего не находил.

- После засева истории каждые 2 с — свежий тик v2 с теми же тремя багами (`liveDemoSpans`): медленная оплата, 30% падений инвентаря, N+1 в каталоге. Спаны идут и в хранилище, и в детектор — как настоящий трафик. При остановке таймер гасится до закрытия коллектора.
- **Первый вариант давал три почти одинаковых расследования за 25 секунд.** Генератор ронял инвентарь пачкой (`tick % 10 < 3`), а в первые секунды в окне детектора мало запросов: одна ранняя ошибка — уже 22% по приложению, и вместе с «ошибками инвентаря» срабатывали «ошибки по всему приложению». Случайные падения в жизни размазаны: теперь тики 2, 5, 8 из каждых 10 — те же 30%, по приложению максимум ~15%, у инвентаря стабильно ~33%.

### Как тестировали

- Генератор: только v2, оплата ≥ 1.4 с, 3 из 10 падений инвентаря, каталог каждый 5-й тик с N+1, уникальные id. Таймер (фейковое время): тик каждый интервал, детектор получает те же спаны, после `stop()` — ничего. Детектор на живом трафике находит «ошибки инвентаря» и «задержку по приложению», но не «ошибки по приложению». CLI: число спанов растёт. 181 тест. Мутации (6): детектор не получает спаны; `stop()` не работает; инвентарь не падает; CLI без живого демо; падения пачкой; падение в первом тике — каждый раз падают тесты.
- E2E в реальном времени на tarball 0.2.3 с включённым детектором: за 40 секунд — ровно две аномалии (задержка по приложению; ошибки `GET /api/inventory/[id]`), по каждой агенты сами провели расследование (5 карточек: регрессии `chargePayment` и checkout, ошибки инвентаря, трейсы). Через 3 минуты последний спан — 1.4 с назад.

---

## Шаг 33. Porto Shop: стартовое состояние и решения блоков

**Чтобы** участник начинал с `git clone` и мог догнать группу одной командой,
**делаем** `master` магазина стартом блока 2, а решения блоков 3 и 4 — git-тегами.

`next-observer` 0.2.3 (живой `--demo`) опубликован пользователем; `npx next-observer@^0.2` его подтянул.

- По плану воркшопа участники **сами** добавляют `'use observe'`, браузерную инструментацию и свой спан (блок 3) и пишут Latency Agent (блок 4), а магазин был уже доделан. Старт (`master`): `withObserve` + `instrumentation.ts` — серверные трейсы видны сразу; без директив в `lib/` и без `instrumentation-client.ts`.
- **Спойлеры:** в коде лежали комментарии «BUG 1 — slow payment, introduced in v2…», «BUG 2 — N+1…», «BUG 3 — times out on ~30%…» — участник открыл бы файл поставить директиву и прочитал ответ. Заменены на нейтральные (что делает код); описание багов для ведущего — в этом плане.
- Решения — ветка `solutions` поверх старта, теги после мержа: `block-3-instrumentation` — директивы, `instrumentation-client.ts`, свой спан `placeOrder` с атрибутами заказа (`@opentelemetry/api`); `block-4-agents` — свой `latency_agent` в `observe.agents.ts`. В README магазина — как догнать: `git stash -u && git checkout block-3-instrumentation && npm install`.

### Как проверили

- Блок 3 на `npm run observer` + `npm run dev:v2`: `placeOrder` (`order.quantity`, `product.id`, `order.total_cents`) — родитель `getProductById` (`lib/db.ts`) и `chargePayment` (`lib/payment.ts`); браузерные спаны пришли из настоящего браузера (Playwright).
- Блок 4, настоящая модель, сценарий 3 («каталог медленный, но ни один спан не выделяется»). **Первый вариант агента провалился:** у него не было `get_operation_stats`, и модель гадала имена — искала сервис `product-catalog`, трейсы по слову «catalog», получила фолбэк «все трейсы», открыла медленный **checkout** и честно написала «данных для диагноза каталога нет». С `get_operation_stats` и шагом «сначала посмотри операции и используй их точные имена» — `listProducts` → трейс → **N+1: 5 последовательных `getProductById` в `lib/catalog.ts`**, карточка n-plus-one.

### Что узнали

- Готовый пример для блока 4: агенту нужен инструмент **обзора** (какие операции есть), иначе он не знает имён и подставляет слова пользователя. «Минимальный» агент на 2 инструментах из плана этот сценарий не проходит — в плане теперь 4.

---

## Шаг 34. `npx next-observer init` — подключение одной командой

**Чтобы** любое Next-приложение (и Porto Shop на старте воркшопа) подключалось к телеметрии одной командой,
**делаем** `init` в обзервере.

Вопрос пользователя: «в магазине на старте только серверная инструментация — а `npx next-observer init` её добавит?» Команды не было (бэклог). Сделали — и она меняет начало воркшопа: старт может быть **голым** Next-приложением.

- `init` в папке приложения: ставит `next-observe` пакетным менеджером проекта (по lock-файлу: npm/pnpm/yarn/bun); оборачивает экспорт `next.config` в `withObserve()`; создаёт `instrumentation.ts` и `instrumentation-client.ts` (в `src/`, если приложение там; `.js`, если нет TypeScript; `next.config.mjs` вместо `.ts` для JS-приложения); добавляет скрипт `observe` = `npx --yes next-observer@^X dev`; `--proxy` — маршрут-прокси из шага 27.
- **Ничего не ломать:** уже подключённое не трогается (повторный запуск — всё `unchanged`); свой `register()` не переписывается — `manual` с подсказкой; в существующий `instrumentation-client` добавляется только импорт сверху; конфиг, который нельзя переписать наверняка (`export { a as default }`, два экспорта), — `manual`, файл не тронут.
- `next.config` не разбирается парсером: `export default nextConfig` → `export default withObserve(nextConfig)` (так выглядит у create-next-app); любое другое выражение → `const nextObserveConfig = <выражение>` + экспорт в конце; CommonJS (`module.exports`, `.cjs`, `.js` без `"type": "module"`) — через `require`.

### Как тестировали

- 14 тестов `init` + 2 теста CLI: синтаксис переписанных конфигов проверяет **сам Node** (`node --check`, для `.ts` — с удалением типов; TypeScript 7 нативный, JS-API `transpileModule` у него нет), и проверено, что проверка ловит битый файл. Свежее приложение, повторный запуск, `src/app`, `--proxy`, свой `register()`, свой `instrumentation-client`, CommonJS и `.cjs` в `"type": "module"`, неудачная установка, не-Next папка, JS-приложение без конфига. 197 тестов всего.
- Нашлось по ходу: в JS-приложении `init` создавал `next.config.ts` рядом с `.js`-файлами; подсказка «npm run observe» в pnpm-проекте. Исправлено.
- Мутации (10): повторное оборачивание; переписывание при двух экспортах; повторная установка; чужой `register()` считается подключённым; код `instrumentation-client` теряется; `src/` игнорируется; `.cjs` как ESM (сначала выжила — добавили тест); не-Next принимается; `.ts`-конфиг в JS-приложении; без «простого» пути для переменной — каждая роняет тесты.
- E2E: `npx create-next-app@latest --yes` → `npx --package=<tarball> next-observer init` → конфиг `export default withObserve(nextConfig)`, второй запуск — всё `unchanged`, `next build` проходит; `next-observer dev` + настоящий браузер → `fresh-app` (сервер, 17 спанов) и `fresh-app-browser` (браузер, 22 спана), без ошибок в консоли.

### Дальше

- [x] Обзервер перечитывает `observe.checks.*` и `observe.agents.*` на лету, шаг 81 (`next-observer` 0.3.33 опубликован)
- [x] Теги магазина пересобраны поверх PR №15–17
- [ ] Репетиция с таймером
- Опубликовать `next-observer` 0.3.0 — до этого скрипт `observe` (`npx next-observer@^0.3`) не найдёт пакет.
- Porto Shop: старт = голое приложение (без `next-observe`), блок 2 начинается с `npx next-observer init`.

---

## Шаг 35. Porto Shop начинается с голого приложения

**Чтобы** блок 2 показывал главное — подключить чужое Next-приложение одной командой,
**делаем** старт магазина без телеметрии, а состояние после `init` — тегом.

Между шагами: `npm run doctor` (PR магазина #5) — Node ≥ 22.18, `npm install`, обзервер скачан, порт 4318 (свободен или там уже обзервер — по телу `/health`, с таймаутом: хук ревью поймал зависание), теги, настоящий AI (необязательно). Каждый сбой — с подсказкой; проверено на всех случаях. `next-observer` 0.3.0 (с `init`) опубликован.

- `master` = голое приложение: без `next-observe`, `withObserve` и файлов инструментации (32 пакета вместо 92). Скрипты и README — на `next-observer@^0.3`; `doctor` не требует `next-observe` на старте.
- Теги перенесены (репозиторий приватный, клонов участников ещё нет): `block-2-start` (голое), **`block-2-init`** (новый — результат **настоящей** `npx next-observer@^0.3 init` из npm, а не ручная правка), `block-3-instrumentation` (+ директивы, `placeOrder`), `block-4-agents` (+ агент). Коммиты решений ушли **только тегами**, без ветки — чтобы не повторилась история с PR #3, когда ветка решений была смержена в `master`.

### Как проверили

- Чистый клон: `master` = `block-2-start`; для каждого тега — ожидаемое состояние, `next build` и `npm run doctor` проходят.
- `npx next-observer init` на `block-2-start` даёт дерево, **идентичное** `block-2-init` (кроме lock-файла): участник после `init` — ровно там, куда ведёт тег для отставших.
- `npm run observe` на `block-2-init` поднимает обзервер и магазин, трейсы идут.

---

## Шаг 36. Генеральная репетиция; детектор видит медленную операцию со средним трафиком

**Чтобы** найти шероховатости до 10 ноября, **прошли воркшоп как участник**: чистый клон Porto Shop, настоящая модель (Claude через Kitana).

### Репетиция

- Блок 0: `npm install`, `npx next-observer@^0.3 --help`, `npm run doctor` — всё зелёное.
- Блок 2: `npx next-observer init` → `npm run observe` → магазин и обзервер; в браузере — трейсы, браузер и сервер склеены в одном трейсе.
- Догонялка из README: `git stash -u && git checkout block-4-agents && npm install` — работает.
- Блок 4, `npm run observer` (`OBSERVE_AI=real`) + v1 → v2 под `npm run load`, три вопроса из README — **все решены верно**: checkout — v1 → v2 ×7.2, 98.8% времени в `chargePayment` (`lib/payment.ts`) внутри `placeOrder`; 500 — `checkInventory`, 31.7%, «Inventory service timeout», источник `lib/inventory.ts`; каталог — N+1: 5× `getProductById` в `listProducts` (`lib/catalog.ts`), деплой ни при чём. Детектор сам нашёл ошибки инвентаря, агенты расследовали без вопроса.

**Находки:** (1) детектор **не поднял тревогу по медленному checkout**; (2) в списке трейсов — `fetch GET https://registry.npmjs.org/…` (проверка обновлений `next dev`); (3) браузерные трейсы называются просто `GET`; (4) `git checkout <тег>` пугает «detached HEAD»; (5) первый запрос 671 мс против 18 на сервере — в UI не объяснено; (6) в шапке UI `next-observe` вместо `next-observer`; (7) `npx` запускает бинарник `nxo`.

### Находка 1 — окно детектора

Детектор, логирующий каждую проверку, под той же нагрузкой: `npm run load` — 3 запроса/с на 5 маршрутов, checkout ≈ 0.6/с; в 10-секундное окно попадает **3–5 checkout** при `minSamples: 5` — правило по операции почти никогда не судит, а по приложению медленных ≈ 20% при пороге 30%. Сработает или нет — дело случая (в одном прогоне сработало, на репетиции нет).

- У правила по операции своё окно — `operationWindowMs: 30_000` (≈ 15 checkout); по приложению — по-прежнему 10 с, чтобы всплески ловились быстро. Аномалия несёт своё окно — вопрос агентам и UI говорят «за последние 30 с».

### Как тестировали

- Тест на сценарий репетиции: 3 checkout по 2.4 с каждые 5 секунд среди остального трафика → `high_latency` по `POST /api/checkout`, при этом правило по приложению не срабатывает. Окна: через 11 с — только аномалия операции, через 31 с — ничего. 198 тестов. Мутации (4): окно операции снова 10 с; операция судится по короткому окну; приложение — по длинному; аномалия сообщает не своё окно — каждый раз падают тесты.
- E2E: тот же логирующий детектор на tarball 0.3.1, магазин v1 → v2 под `npm run load`: на v1 медленных 0, тревоги по задержке нет; на v2 через ~20 с — `high_latency: POST /api/checkout`.

---

## Шаг 37. Шероховатости репетиции: шум, имена, потеря браузерных спанов

**Чтобы** экран участника был понятным и ничего не терял,
**делаем** пачку правок по находкам репетиции (шаг 36).

`next-observer` 0.3.1 (окно детектора) опубликован.

- **Шум `next dev`.** Трейс `fetch GET https://registry.npmjs.org/…` — это `next dev` проверяет новую версию Next из серверного процесса. `register()` не трассирует `https://registry.npmjs.org/` — **только в development**: если прод-приложение само ходит в npm, это его трафик.
- **Имена браузерных трейсов.** OTel называет HTTP-клиентский спан только методом (`GET`) — так и должно быть для группировки. Имя спана не трогаем, а подпись для человека (`spanLabel`) добавляет путь из `url.full`: в списке трейсов и в waterfall — `GET /api/inventory/2`.
- **Шапка и заголовок UI** — `next-observer`.
- **`git checkout -B workshop <тег>`** в README магазина (PR магазина #7) — вместо абзаца про «detached HEAD» одна строка.
- **`nxo` в `ps`** — разобрали: оба бинарника — ссылки на один `dist/bin.js`, при одинаковой цели npm берёт первый; поведение и баннер одинаковые, чинить нечего.
- **Нашлось по ходу — потеря браузерных спанов.** Комментарий в `client.ts` утверждал, что браузерный `BatchSpanProcessor` сам отправляет накопленное при скрытии страницы. Проверили код `sdk-trace-base`/`sdk-trace-web` — такого там нет. Пачка копится 2 с, и всё, что не ушло до перехода на другую страницу, терялось. `flushWhenHidden`: на `pagehide` и при скрытии вкладки — `forceFlush()`; экспортёр шлёт через `fetch` с `keepalive` (до 64 КБ), запрос переживает уход со страницы.

### Как тестировали

- `next-observe`: 62 теста — игнор npm только в development; `flushWhenHidden` на настоящих `EventTarget` из Node (уход и скрытие — отправка, показ — нет; ошибка отправки не вылетает в страницу). `next-observer`: подпись спана, имя корня в списке трейсов. Мутации (6): серверные спаны тоже переподписываются; полный URL вместо пути; список с `GET`; нет `pagehide`; отправка и при показе вкладки; reject вылетает наружу — каждый раз падают тесты.
- E2E в настоящем браузере на tarball'ах в клоне репетиции: шапка `next-observer`, трейса npm нет, браузерные трейсы — `GET /api/inventory/3` (браузер + сервер).
- **Потеря спанов — с контролем:** «открыть товар → 1 с → уйти». С опубликованным клиентом 0.3.0 браузерный спан **пропал** (сервер оба запроса получил); с новым — дошёл. Отдельно: при уходе через 112 мс спана нет и с исправлением — запрос ещё шёл, незавершённый спан отправить нечем; это не потеря пачки, а оборванный запрос.

### Что узнали

- Комментарий «библиотека сама сделает X» — гипотеза, пока не проверена по коду этой версии библиотеки.
- E2E на потерю данных нужно с контролем на старой версии и с правильным таймингом — иначе легко «доказать» не то.

---

## Шаг 38. Холодный старт виден человеку, не только агентам

**Чтобы** «671 мс против 18» на экране участника объяснялось прямо там, а не вопросом из зала,
**делаем** пометку `cold start` в UI.

`next-observe` 0.3.1 и `next-observer` 0.3.2 опубликованы.

- Агенты холодный старт учитывают с шага 25 (`coldStart` в `get_trace`, исключение из статистики) — человек в UI видел только цифру.
- Сводка трейса получает `coldStart`, если в трейсе есть холодный запрос (у трейса из браузера холодный — серверный спан внутри); `/api/traces/:id` помечает сам этот спан.
- UI: значок `cold start` у трейса в списке и в заголовке трейса, с подсказкой: первый запрос маршрута после старта сервера, в `next dev` включает компиляцию, агенты не учитывают его в латентности. В waterfall сразу видно, куда ушло время: пустой промежуток между `resolve page components` и `executing api route`.

### Гипотеза, которая не подтвердилась

На экране рядом с помеченным `GET /api/inventory/2` (699 мс) был такой же **без** пометки (721 мс): React в dev вызывает эффект дважды, два одинаковых запроса уходят разом. Предположили, что второй обрабатывается параллельно и ждёт ту же компиляцию, и ввели правило «начался, пока первый ещё шёл — тоже холодный». Проверка на сырых спанах: **нет** — Next держит второй запрос в очереди; его серверный спан начинается на +657 мс, когда первый закончился, и длится 104 мс; браузер ждал до начала серверного спана. По серверным данным он не холодный, правило к нему не применимо — откатили (вместе с тестом). Ожидание и так видно в waterfall: серверная полоса двойника начинается на +657 мс.

### Как тестировали

- Тест: в трейсе из браузера с холодным серверным спаном внутри — сводка с `coldStart`, у тёплого — без; `/api/traces/:id` по настоящему HTTP помечает **только** холодный спан. 202 теста. Мутации (2): список без пометки; все спаны помечены — падают тесты.
- В настоящем браузере на tarball 0.3.3 (свежий `next dev`): в списке `cold start` у первых `GET /product/[id]` (1.36 с) и `GET /api/inventory/2` (699 мс); в заголовке трейса — значок. Значок у строки waterfall обрезается в узкой колонке имени — опора на список и заголовок.

### Что узнали

- Гипотезу о поведении фреймворка проверяем на сырых данных до того, как писать правило: правило «по интуиции» было бы тихо неверным и для агентов (исключало бы запросы из латентности).

---

## Шаг 39. Повторная репетиция на опубликованных версиях

**Чтобы** убедиться, что четыре шага правок (36–38) ничего не сломали,
**прошли воркшоп ещё раз** как участник: чистый клон, `next-observe` 0.3.1 и `next-observer` 0.3.3 из npm, настоящая модель.

- Блоки 0 и 2: `doctor` зелёный, `init` → `npm run observe`. В браузере: подписи `GET /api/inventory/1`, `cold start` у первых запросов, шума npm нет; ушли со страницы через 1 с — оба запроса дошли вместе с браузерной частью.
- Догонялка `git checkout -B workshop block-4-agents` — одна строка вместо «detached HEAD».
- Блок 4: три вопроса — верно (checkout ×7.4 в `chargePayment`, `lib/payment.ts`; `checkInventory` 41.7%; N+1 в `listProducts`). **Детектор теперь сам поднял `high_latency: POST /api/checkout`**, агенты: «`chargePayment` ~99% времени, деплой v2» (на первой репетиции эту тревогу он пропускал).

### Находки

- **Теги держали в lock-файле `next-observe` 0.3.0.** Догнавший тегом получал клиент без исправлений шага 37, а сделавший `init` сам — 0.3.1. Пересобрали цепочку на текущем `master` магазина (уже с новым README): `block-2-init` — снова настоящей `init`; блоки 3 и 4 — тем же содержимым. Отличие от прежних тегов — только README и `next-observe ^0.3.1`. Проверка чистым клоном: у каждого тега 0.3.1, сборка и `doctor` проходят, `init` на старте = `block-2-init`. **Правило: после каждого выпуска `next-observe` до воркшопа — пересобирать теги.**
- **Четыре проактивных расследования на две проблемы.** На каждую сработали и правило по операции, и по всему приложению — в разные проверки, так что одно не гасит другое. Отчёты верные, но на сцене дублируются.
- Серверные спаны приходят пачкой раз в 5 с (умолчание OTel): открыть список сразу после клика — увидишь только браузерную часть, через секунды подтянется сервер. Объяснять на сцене или уменьшить задержку для dev.
- UI молча опрашивает остановленный обзервер (36 ошибок в консоли) — можно показывать «обзервер недоступен».

---

## Шаг 40. Одна проблема — одно расследование

**Чтобы** на сцене на две проблемы приходило два расследования, а не четыре,
**делаем** так, чтобы детектор не повторял уже объяснённую аномалию на другом уровне.

На повторной репетиции (шаг 39) на две проблемы пришло четыре проактивных расследования: каждую поймали и правило по операции (окно 30 с), и правило по всему приложению (10 с). Срабатывали они в **разные** проверки, а прежняя защита («аномалию операции не показываем, если в этой же проверке есть аномалия по приложению») действовала только внутри одной проверки.

- Детектор помнит отчёты в пределах cooldown. Аномалию **по приложению** не показываем, если **у всех** её операций-виновников уже была своя аномалия того же типа; аномалию **операции** — если недавняя аномалия по приложению уже назвала её виновником.
- Если по приложению виноваты две операции, а отчёт был только об одной, — аномалия по приложению остаётся: она говорит новое. После cooldown старый отчёт ничего больше не объясняет. «Тишина» не дедуплицируется.

### Как тестировали

- Тесты: операция → потом приложение (тот же виновник) — одно; приложение → потом операция — одно; новый виновник — приложение показывается; старый отчёт после cooldown не гасит; трафик репетиции на минуту — ровно две аномалии (`high_error_rate` инвентаря, `high_latency` checkout). 21 тест детектора. Мутации (6): без дедупликации; «хватит одного известного виновника»; операция никогда не гасится; без cooldown для дедупликации (сначала выжила — добавили тест на устаревание); отчёты не запоминаются; «тишина» всегда гасится — каждый раз падают тесты.
- E2E: tarball 0.3.4, Porto Shop v1 → v2 под `npm run load`, поток проактивных событий: **2 аномалии, 2 расследования** (на репетиции — 4).

---

## Шаг 41. Трейсы почти сразу после клика; «обзервер недоступен» в UI

**Чтобы** участник видел трейс сразу после клика, а открытая вкладка UI честно говорила, что обзервер остановлен,
**делаем** две маленькие правки из бэклога репетиции.

- **`next-observe` 0.3.2 — серверная пачка в dev раз в 1 с.** По умолчанию OTel отправляет раз в 5 с: в `next dev` это «кликнул — и секунды ждёшь серверную половину трейса». В проде остаются 5 с — меньше запросов. `serverBatchDelayMs()`; `register()` передаёт её каждому получателю.
- **`next-observer` 0.3.5 — баннер «обзервер недоступен».** UI раздаёт сам обзервер, так что это про вкладку, оставленную открытой, когда обзервер остановили (Ctrl+C, переключение v1 → v2): раньше она молча замирала с ошибками в консоли. Опрос `/health` раз в 2 с, без повторов; когда обзервер вернулся — баннер исчезает сам.

### Как тестировали

- `next-observe`: 64 теста — 1 с в development, 5 с иначе; `register()` передаёт задержку обоим получателям. Мутации (2): всегда 5 с; `register()` не передаёт — падают тесты.
- **Замер с контролем** на Porto Shop: через сколько после запроса серверный спан виден в обзервере. Опубликованный клиент 0.3.1 — 5.1 / 5.2 / 5.1 с; новый 0.3.2 — **1.2 / 1.2 / 0.6 с**.
- Баннер в настоящем браузере на tarball 0.3.5: UI открыт → обзервер остановлен → баннер; обзервер запущен снова → баннер исчез.

### Заметки

- Демо-данные: id трейсов — счётчик с ведущими нулями, и в списке (первые 16 символов) все выглядят как `0000000000000000`. Сделать демо-id случайными.
- Один раз снимок страницы показал адрес `/traces/0000…023d` без моего перехода; при повторном снимке — `/traces`. Не повторилось, причина не найдена.

---

## Шаг 42. «Это новое?» — агент ошибок видит историю ошибки

**Чтобы** на вопрос «эти ошибки принёс последний деплой?» агент отвечал фактами,
**делаем** историю сообщения об ошибке и сравнение версий для агента ошибок.

Между шагами: опубликованы `next-observe` 0.3.2 и `next-observer` 0.3.5; теги магазина пересобраны на 0.3.2 и проверены чистым клоном (правило шага 39).

- `get_errors`: у каждого частого сообщения — `firstSeenMinutesAgo`, `firstSeenVersion` и `seenInVersions` (в порядке деплоя). **По всем хранимым данным**, не только по окну `sinceMinutes`: деплой мог быть давно. Сообщение сравнивается точно и только в своей операции — у `POST /pay/refund` та же строка не попадает в историю `POST /pay`.
- Агенту ошибок добавлен `compare_versions` (значима ли разница доли ошибок — z-тест шага 30) и инструкция: сказать, новая ли ошибка.

### Как тестировали

- Демо: сообщение инвентаря — впервые в v1, есть в v1 и v2, первая встреча > 10 мин назад — **даже при окне 5 мин**. Ошибка только в v2 — `firstSeenVersion: v2`, `seenInVersions: [v2]`; одинаковое сообщение в операции с похожим именем не смешивается. С mock-моделью агент ошибок вызывает `compare_versions`. 210 тестов. Мутации (5): история только по окну; операции по подстроке смешиваются; самая поздняя вместо самой ранней; версии не в порядке деплоя; агенту не дали `compare_versions` (сначала выжила — добавили проверку вызова) — каждый раз падают тесты.
- Настоящая модель, Porto Shop v1 → v2 под нагрузкой, «Are the inventory errors new? Did the last deployment introduce them?» → «**не новые и не из-за последнего деплоя**: есть в v1 и v2; доля 27.5% → 10%, изменение незначимое (`errorRateChangeSignificant: false`); давняя проблема upstream в `lib/inventory.ts`».

---

## Шаг 43. Пароль на UI, API и чат обзервера

**Чтобы** обзервер можно было держать на публичном сервере (прод-демо блока 5),
**делаем** пароль для людей — UI, API запросов и чата.

`next-observer` 0.3.6 опубликован.

Начали писать инструкцию к прод-демо и сначала проверили, что защищает `--api-key`: **только приём трейсов** (без ключа — 401). UI, `/api/traces`, `/api/services` и **`/api/chat`** отвечали 200 без всякой проверки: любой, кто знает адрес, читает все трейсы и гоняет агентов — на сервере это токены Gemini за счёт владельца. README при этом обещал «x-api-key on ingest and API».

- **`--ui-password` / `OBSERVE_UI_PASSWORD`** — HTTP Basic Auth (браузер сам показывает окно входа, имя любое) на всё, кроме приёма `/v1/traces` (у него свой `x-api-key`) и `/health` (для проверок доступности). Сравнение без утечки по времени (sha256 + `timingSafeEqual`), только схема `Basic` и только форма `user:password`.
- Баннер: какие двери закрыты; если обзервер слушает не `127.0.0.1` и двери открыты — **WARNING** с подсказкой флага.
- README: исправлено описание ключа, раздел «On a server».

### Как тестировали

- По настоящему HTTP: без пароля UI, `/traces`, `/api/*` и чат (GET и POST) — 401 с `WWW-Authenticate: Basic`; с паролем (любое имя, пароль с `:` и пробелом) — 200; неверный пароль, другая схема с верными данными, «голый» пароль без `user:` — 401; `/health` открыт; приём — по `x-api-key`, пароль ему не подходит. Баннер: предупреждения на `0.0.0.0`, их нет на `127.0.0.1`. 216 тестов. Мутации (7): без проверки пароля; пароль с `:` ломается; заголовок без `user:` принимается; любая схема принимается; `/health` закрыт; нет предупреждения — каждый раз падают тесты (две сначала выжили — тесты не различали случаи, переписаны: другая схема с **верными** данными; пароль без двоеточия).
- В браузере на tarball 0.3.7 (`--host 0.0.0.0 --api-key … --ui-password …`): без пароля — 401; после входа — список трейсов (191), поток проактивных событий, вопрос в чате и ответ, 0 ошибок в консоли.

### Что узнали

- Проверка входа через `user:pass@host` в адресе ломает `fetch` на странице (браузер не строит запросы от URL с учётными данными) — UI показал «обзервер недоступен». Это артефакт способа проверки, не продукта: у человека после окна входа адрес чистый. Повторили с чистым адресом — всё работает.
- Прежде чем писать инструкцию «как развернуть», стоит проверить, что развёрнутое безопасно: так нашлась открытая дверь.

---

## Шаг 44. Инструкция к прод-демо блока 5 — с проверкой связки

**Чтобы** блок 5 (Vercel + свой сервер) не прогонялся впервые на сцене,
**делаем** инструкцию [`PROD_DEMO.md`](PROD_DEMO.md) и проверяем локально всё, что можно проверить в прод-режиме.

`next-observer` 0.3.7 (пароль на UI) опубликован.

- Связка как в проде, локально: магазин в состоянии финала + `npx next-observer init --proxy` (добавил **только** маршрут-прокси); `next build` **без** адресов; обзервер с `--api-key` и `--ui-password`, настоящая модель; `next start` v1 с `OBSERVE_ENDPOINT` + `OBSERVE_API_KEY` → нагрузка → «редеплой» v2 → нагрузка.
- Результат: серверные трейсы v1 → v2 и браузерные (через прокси, ключ добавляется на сервере); чат по паролю: «v1 → v2, `chargePayment` ×8.5, `lib/payment.ts`, внутри самой функции»; без пароля — 401.
- Нашлось для инструкции: обзервер берёт `observe.agents.ts` из своей папки — на сервере файла агентов участника нет, его надо положить рядом с обзервером. У браузерных спанов нет `service.version` (старый пункт бэклога) — сравнению деплоев не мешает.
- Риск Vercel «функция заморозилась до отправки спанов» — проверили по коду `@vercel/otel` 2.1.3: на старте корневого спана он регистрирует `waitUntil(… forceFlush())`, это отправляет все процессоры, включая наши. На настоящем Vercel не проверено — первый пункт пробного деплоя.
- В инструкции помечено, что проверено (✅), а что нет (⚠️): systemd, Caddy/HTTPS (Caddy локально не установлен — ставить софт без спроса не стали), Vercel, **Gemini с настоящим ключом в проекте ещё не прогонялся**. В конце — чек-лист пробного деплоя.

---

## Шаг 45. Версия у браузерных спанов; демо-id как настоящие

**Чтобы** браузерная часть трейса тоже знала, какой это деплой, а список демо-трейсов не выглядел как ряд нулей,
**делаем** две правки из бэклога.

- **`next-observe` 0.3.3:** `withObserve()` при сборке передаёт в бандл `OBSERVE_SERVICE_VERSION` (иначе `VERCEL_GIT_COMMIT_SHA`) — так же, как имя сервиса; клиент кладёт её в ресурс как `service.version`. Раньше у `…-browser` версий не было (`[]`) — видно было в прод-связке шага 44.
- **`next-observer` 0.3.8:** id демо-данных — детерминированный хеш от счётчика вместо счётчика с ведущими нулями: в списке трейсов все были `0000000000000000`. Воспроизводимость для тестов сохранена.

### Как тестировали

- `next-observe`: 66 тестов — версия в `env` сборки (из переменной, из SHA Vercel, из опции; нет — не задаётся), клиент берёт её. `next-observer`: демо-id — 32/16 hex, без нулевого префикса, уникальны, одинаковы при повторе. Мутации (4): версия не передаётся в бандл; нет SHA Vercel; клиент игнорирует версию; id снова с нулями — каждый раз падают тесты.
- Настоящая сборка Next: Porto Shop `dev:v2` с tarball 0.3.3, страница в браузере → `workshop-ai-observability-browser ['v2']` (подстановка `env` работает и для кода из `node_modules`).

---

## Шаг 46. Шум `next dev` (проверка версии в npm) — отбрасывать до отправки

**Чтобы** в списке трейсов и у агентов не было `fetch GET https://registry.npmjs.org/-/package/next/dist-tags` — на репетиции 3 он снова появился, хотя шаг 37 его «убрал»,
**делаем** фильтр спанов перед экспортом вместо `ignoreUrls`.

- **Почему шаг 37 не помог.** `next dev` проверяет свою версию один раз — когда к HMR подключается первый браузер. Кто трассирует этот fetch, зависит от момента: после `register()` это делает `@vercel/otel` (он выставляет `NEXT_OTEL_FETCH_DISABLED=1`), и `ignoreUrls` срабатывает. Но если открытая вкладка переподключается, пока сервер ещё стартует (рестарт v1 → v2 на репетиции), Next пишет спан **сам** — scope `next.js`, `AppRender.fetch`, — и `ignoreUrls` его не видит. Прежнее «исчезновение» было удачным таймингом.
- **`next-observe` 0.3.4:** `DropSpans` — обёртка над `BatchSpanProcessor` каждого адресата, `isDevNoise()` отбрасывает спаны с `http.url`/`url.full` на `https://registry.npmjs.org/` **только при `NODE_ENV=development`** (прод-приложение, которое само ходит в npm, — это его трафик). Неработающий `ignoreUrls` для npm убран.

### Как тестировали

- 68 юнит-тестов: `isDevNoise` (dev/prod, оба атрибута URL, чужие адреса), `DropSpans` пропускает остальные спаны и вызовы `forceFlush`/`shutdown`, `register()` оборачивает оба адресата. Мутации (4): фильтр и в проде; только `http.url`; `DropSpans` не отбрасывает; `register()` без обёртки — каждый раз падают тесты.
- e2e на копии магазина (`block-3-instrumentation`), свежий `.next`. Естественную гонку не поймали ни curl, ни браузером, ни ранним HMR-клиентом (Next проверяет версию лениво, один раз за процесс), поэтому в `instrumentation.ts` копии после `register()` создаётся спан с теми же scope, именем и атрибутами, что на репетиции, — он идёт через настоящий конвейер экспорта:
  - контроль, опубликованная `next-observe` 0.3.3: `GET /api/products` + `fetch GET https://registry.npmjs.org/…`;
  - tarball 0.3.4: только `GET /api/products` — обычные трейсы проходят, шум отброшен.

### Что узнали

- `@vercel/otel` выключает собственные fetch-спаны Next — пока он не зарегистрирован, Next трассирует сам. Фильтровать «по URL» надёжно только на выходе, а не в инструментации.
- Чтобы спровоцировать проверку версии без браузера: WebSocket на `/_next/hmr` (в Next 16 путь уже не `/_next/webpack-hmr`).

---

## Шаг 47. Тёмная тема UI — свой стиль по мотивам NestJS Observe

**Чтобы** UI обзервера выглядел как современный инструмент наблюдаемости (ориентир — [NestJS Observe](https://www.observe.nestjs.com/)), а на проекторе читались цифры,
**делаем** основу дизайна без новых функций: тему, шрифты, общие компоненты.

Что взяли у NestJS Observe: почти чёрный фон, моноширинные цифры, id и подписи, карточки с заголовком и счётчиком, строки «ключ ······ значение», индикатор LIVE. Что **не** взяли: их логотип и фирменный красный — у нас свой акцент.

- **Палитра (`next-observer` 0.3.9):** тёмная по умолчанию (`<html class="dark">`). Холодный почти чёрный фон, **циан** — «живое/наше» (LIVE, ссылки, полосы v1), **красный только для ошибок и critical**, **янтарный** для warning. Цвета сервисов в waterfall — из токенов `chart-*`, а не из жёстко заданных Tailwind-цветов.
- **Geist Mono** (`@fontsource-variable/geist-mono`) — длительности, id, заголовки таблиц, шаги агентов.
- Компоненты: `PageHeader` (заголовок + счётчик + строка о назначении страницы), `DetailRow` (строка с точками, валидная разметка `dl`), `LiveIndicator` в шапке (`LIVE · N spans` / `OFFLINE`, тот же запрос `/health`, что у баннера), стеклянная липкая шапка.
- Страницы: Traces — таблица в карточке; трейс — waterfall в карточке, детали спана строками с точками; чат — общий заголовок.
- Заодно исправили: длинный mock-отчёт без пробелов вылезал за карточку (`overflow-wrap: anywhere`); аномалия warning была красной, как critical.

### Как тестировали

- 217 юнит-тестов `next-observer` и typecheck UI. Шаг визуальный — мутации тут не про логику, поэтому проверка глазами и замерами в браузере.
- `collector --demo` из сборки → Traces, трейс с ошибкой, трейс checkout, чат с двумя проактивными расследованиями — скриншоты. Нашли и исправили по ходу: карточка waterfall растягивалась по высоте соседней колонки; полосы были слишком яркими и толстыми.
- Замеры в браузере: `scrollWidth ≤ clientWidth` у каждого отчёта, у страницы нет горизонтальной прокрутки, у шагов агентов шрифт `Geist Mono Variable`, у аномалий `data-severity="warning"` → янтарная рамка.
- Tarball `next-observer` через `npx --package=…tgz next-observer collector --demo`: фон `oklch(0.145 0.006 255)`, Geist Mono загружен, `LIVE · 479 spans`; коллектор остановлен → индикатор `OFFLINE` + баннер.

### Дальше по дизайну

Дашборд на `/` → баннер «похоже на регрессию» с кнопкой «Расследовать» → страница операции → собственное и полное время + критический путь в трейсе → ошибки-дефекты → «промпт для coding-агента».

---

## Шаг 48. Дашборд Overview — главная страница обзервера

**Чтобы** с первого взгляда было видно, всё ли в порядке (трафик, задержка, ошибки, какие маршруты медленные), а не листать список трейсов,
**делаем** страницу `/` по образцу NestJS Observe и API под неё.

- **`GET /api/overview?windowMs&service&toMs`** — одна чистая функция `computeOverview()` по спанам окна и окна перед ним:
  - запрос = серверный спан (как у детектора); класс по коду: 5xx (или ошибка без кода) — сбой сервера, 4xx — клиент, остальное — ок;
  - 30 корзин по времени: запросы по классам, AVG и P95 (пустая корзина — разрыв, а не ноль);
  - «since last period» — сравнение с окном той же длины перед текущим; не с чем сравнить → изменения нет (не «0%»);
  - холодные старты считаются в трафик, но **не** в задержку (как у агентов); маршрут, у которого были **только** холодные запросы, помечен `coldOnly` и стоит в «Slowest» после остальных — иначе в dev первым был бы `GET /_not-found` с 834 мс компиляции;
  - топ-5 «Slowest» (по P95) и «Busiest» (по числу вызовов, с долей).
  - Окно от 1 минуты до 24 часов, иначе 400; под `--ui-password` закрыт, как остальное API.
- **UI (`next-observer` 0.3.10):** пункт **Overview** в шапке, `/` больше не перенаправляет на Traces. Карточки Requests (столбики 2/3xx серые, 4xx янтарные, 5xx красные; запросов в секунду), Duration (P95 — площадь, AVG — пунктир), Errors (доля 5xx крупно + столбики), Slowest и Busiest — клик ведёт в Traces с фильтром по операции. Окно 5m / 15m / 1h / 24h и сервис — в URL. Графики свои (div + SVG), без библиотеки.

### Как тестировали

- 10 юнит-тестов `computeOverview` + эндпоинт (окно до `toMs`, холодный старт из хранилища, 400 на окно вне диапазона); `/api/overview` добавлен в тест пароля. Всего 227.
- Мутации (10): ошибка без кода → ок; 4xx → ок; не-серверные спаны считаются запросами; предыдущее окно перекрывает текущее; холодные в задержке; запрос ровно в `nowMs` без последней корзины; пустая корзина = 0; Busiest по P95; без пометки `coldOnly`; без её учёта в сортировке — **каждая** роняет тесты.
- Демо (`collector --demo`): виден скачок задержки v1 → v2 и всплески 5xx; переключение окна → `?window=5m`; клик по маршруту → `/traces?operation=POST /api/checkout`; горизонтальной прокрутки нет.
- **Настоящий Next:** Porto Shop с `next-observe` 0.3.4 → коллектор из ветки, 50 запросов + один 404: 404 попал в 4xx, падения inventory — в 5xx (32%), `/_not-found` внизу «Slowest» с «cold start only».
- Tarball: `/` и `/api/overview` отдаются.

---

## Шаг 49. Баннер «v2 looks like a regression» с кнопкой Investigate

**Чтобы** после деплоя не искать регрессию глазами, а сразу отдать её агентам,
**делаем** баннер на любой странице обзервера: измеренные числа от обзервера + одна кнопка, которая открывает чат с готовым вопросом. У NestJS Observe там «View releases» — у нас расследование.

- **`findRegression()`** (`src/debug/regression.ts`) — простые правила поверх готового `compareVersions`, без модели:
  - задержка: p95 вырос **в 2 раза и больше** *и* **на 100 мс и больше** (2 мс → 9 мс — это ×4.5 и ничья проблема);
  - ошибки: изменение значимо (z-тест из шага 30) *и* не меньше 10 процентных пунктов;
  - по 5+ запросов с каждой стороны, не только холодные старты;
  - называем **маршрут** (`POST /api/checkout`), а не функцию внутри (`chargePayment`) — функция и есть диагноз, это работа агентов; сбои важнее замедлений.
- **`GET /api/regression`** → `{ regression }` или `null`; в ответе готовый вопрос для агентов.
- **UI (`next-observer` 0.3.10, вместе с дашбордом):** карточка справа внизу: «v2 looks like a regression. Since v2 went out, p95 of POST /api/checkout moved from 320ms to 2.51s (×7.8)». **Investigate** → `/chat?ask=…`: чат отправляет вопрос один раз и убирает его из URL (перезагрузка не спросит повторно). **Dismiss** запоминается на вкладку для этой находки — другая регрессия покажется снова.

### Как тестировали

- 10 юнит-тестов (правила, фикстура магазина, эндпоинт) + `/api/regression` в тесте пароля; всего 237. Мутации (9): без порога «+100 мс», без порога «×2», без минимума запросов, холодные старты, без проверки значимости, округлённая разница, без предпочтения маршрута, сбои не важнее, версии перепутаны — каждая роняет тесты.
- **Тест нашёл ошибку:** `compareVersions` округляет разницу долей ошибок до одного знака (для агентов), и 2% → 8% превращалось в «0.1» и проходило порог. `findRegression` считает разницу сам.
- Браузер, демо, mock: баннер на Overview и Traces → Investigate → в чате ровно один вопрос, отчёт и карточки, URL `/chat` без `ask`, баннер скрыт и после перезагрузки; Dismiss скрывает.
- **Настоящая модель** (Kitana, `OBSERVE_AI=real`), вопрос баннера ×3: два раза верный ответ за 57 и 63 с — `chargePayment` в `lib/payment.ts`, 2490 из 2510 мс, v1 → v2; **один раз** шаги те же (compare_versions → search_traces → get_trace), но отчёт не пришёл за 180 с — «investigation took longer than 180s». Контроль (вопрос сценария 1) — 66 с. Разовый зависший вызов модели, не формулировка; в бэклог — повтор при таймауте шага.
- Tarball: `/api/regression` и баннер в сборке.

---

## Шаг 50. Страница операции: распределение задержек и «две скорости»

**Чтобы** про один маршрут или функцию было видно всё сразу — сколько вызовов, как распределена задержка, чем отличаются версии, — а не только p95,
**делаем** страницу `/operation?name=…` и API под неё.

- **`GET /api/operation?operation&service&windowMs`** (`src/collector/operation.ts`):
  - тот же расчёт, что у Overview, но по **точному имени** спана любого вида (`chargePayment` тоже операция);
  - **гистограмма** задержек: 24 равных столбца от 0 до p99 (один выброс в 30 с не сжимает всё остальное в первый столбец), более медленные — в последнем, их число в `overflow`;
  - **«две скорости»**: вызовы делятся на быструю и медленную группу там, где это объясняет больше всего разброса (2-means по логарифму задержки). Сообщаем, только если группы действительно разные: медианы отличаются в 3 раза и больше, в меньшей группе не меньше 10% и не меньше 3 вызовов;
  - таблица по версиям в порядке деплоя; холодные старты не входят в распределение, их число показано отдельно.
- **UI (`next-observer` 0.3.11):** Details (строки с точками + таблица версий), Latency distribution с маркерами median / p95 / p99 и подписью «TWO SPEEDS · 220ms (38%) and 1.62s (62%) · 7× apart», графики Calls и Duration, список трейсов с этой операцией. Сюда ведут: строки Slowest/Busiest на Overview, операция в баннере регрессии, ссылка «all calls of this operation →» в деталях спана. Таблица трейсов и выбор окна вынесены в общие компоненты.
- Дописан план: статус и порядок работ в начале `FEATURES.md` (маршрутизация traces уже есть; стоимость — в варианте «по маршрутам из трейсов»).

### Как тестировали

- 13 тестов (`latencyHistogram`, `findSpeeds`, `computeOperation`, эндпоинт, фикстура магазина) + `/api/operation` в тесте пароля; всего 250.
- Мутации (14): край гистограммы по максимуму вместо p99; overflow не считается; без последнего столбца; порог ×3 → ×2; без минимума доли; без минимума числа; линейная шкала вместо логарифма; поиск имени по подстроке; сервис игнорируется; холодные в гистограмме; версии не по порядку; фильтр операции в обзоре игнорируется; имя не обязательно — все роняют тесты. Две проверки («меньше 6 вызовов», «меньше 2») оказались лишними — тот же результат даёт условие «в меньшей группе ≥ 3» — и удалены. Для логарифма понадобился отдельный тест: 40 вызовов по 20 мс, 40 по 200 мс и пять по 5 с — на линейной шкале «медленной группой» стали бы пять выбросов.
- Браузер, демо: Overview → Slowest → страница `POST /api/checkout`: v1 220 мс / v2 1.62 с, «Two speeds», подписи маркеров не выходят за карточку (у правого края подпись разворачивается влево — сначала `p95` обрезалась); трейс → спан `chargePayment` → «all calls of this operation» → его страница; неизвестное имя → «No calls of this operation in the last 15m».
- Tarball: `/api/operation` и страница отдаются.

### Ревью перед мержем

Проверка в pre-commit на этом коммите не ответила (таймаут), поэтому запустили ревью отдельно — 6 замечаний, все исправлены:

- список трейсов искал операцию по **подстроке**, а числа считались по точному имени (`GET /api/products` тянул и `GET /api/products/[id]`) → `/api/traces?exactOperation=true`;
- окно списка бралось с часов браузера → берём `fromMs` из ответа коллектора;
- гистограмма для спанов в несколько микросекунд: края столбцов округлялись до 0.01 мс и совпадали → края с точностью до наносекунды, ключи по индексу, ось никогда не 0;
- подписи маркеров сравнивались с соседом, а не с последним оставленным (median 90, p95 95, p99 100 теряли и p95, и p99) → `histogramMarkers()` с тестом;
- `Math.max(...calls)` переполняет стек на 110–125 тыс. вызовов → `reduce`;
- без `service` числа смешивали сервисы, а подпись называла первый → `service: null`, если сервисов несколько.

Тест на 130 000 вызовов нашёл ещё и **квадратичную** группировку по версиям (копия массива на каждый вызов): 31 с вместо 0.3 с — на эндпоинте, который страница опрашивает каждые 2 с. Исправлено. Тестов стало 256; 5 мутаций на исправления — все пойманы своими тестами. В браузере: `GET /api/products` — 14 вызовов и 14 строк в списке.

---

## Шаг 51. Трейс: собственное время, критический путь, «этот вызов среди остальных»

**Чтобы** в трейсе было видно не только «что вызывалось», но и **где на самом деле ушло время** и нормален ли этот вызов,
**делаем** три вещи на странице трейса — все считаются в браузере из спанов трейса (`ui/src/lib/trace-analysis.ts`).

- **Собственное время** спана — его длительность минус время, покрытое прямыми детьми. Дети складываются как **интервалы** и обрезаются по родителю: два параллельных вызова не вычитаются дважды (их сумма бывает больше родителя), а дочерний спан, переживший родителя, не уводит его в минус.
- **Критический путь** — спаны, которые определили длительность: от конца спана идём назад и каждый раз берём ребёнка, который закончился последним перед текущей точкой. Ускорение любого другого спана трейс не ускорит. Кнопка **Critical path** приглушает остальные строки и показывает собственное время вместо полного.
- **Where the time went** — таблица по операциям: доля собственного времени, собственное, полное, число вызовов; клик ведёт на страницу операции. N+1 виден сразу: `db.query` — 5 вызовов, 75%.
- **Compared to other calls** — шкала с медианой и p95 этой операции за последний час (`/api/operation`), точка «этот вызов» и вердикт словами: медленнее 95% вызовов / типичный / быстрее половины. Показывается от 5 вызовов.
- В деталях спана — строка «own time».

### Как тестировали

- 14 тестов: параллельные и пересекающиеся дети, ребёнок дольше родителя, спан без родителя, несколько корней, путь «подготовка → два параллельных вызова», фоновая задача после конца родителя, сводка по операциям, вердикт на границах. Всего 270.
- Мутации (11): сумма вместо объединения интервалов; без обрезки по родителю; все дети на пути; курсор не сдвигается; дети по началу, а не по концу; первый корень вместо последнего; сервис не в ключе; сортировка по полному времени — пойманы. Две выжили и показали лишний код: проверку «родитель есть в трейсе» убрали. Вторую — `Math.max(0, …)` — сначала тоже убрали, потом **вернули**: 0.1 + 0.2 − 0.1 ≠ 0.2, собственное время выходило −4e-17 и печаталось бы как «-0µs»; на это теперь отдельный тест.
- Браузер, демо: медленный checkout — `chargePayment` 99% собственного времени, весь путь критический; каталог — `db.query` ×5 = 75%; подписи шкалы не выходят за карточку (p95 у правого края разворачивается влево).
- Проверка типов пакета поймала импорт без расширения в новом файле (сборка UI его прощает, тесты пакета — нет).
- Tarball: все три блока в сборке.

### Ревью перед мержем

Проверка в pre-commit снова не ответила, ревью запустили отдельно — 6 замечаний, все исправлены:

- доля собственного времени считалась от длительности трейса и при параллельных вызовах уходила за 100% (пять параллельных `db.query` по 80 мс в запросе на 100 мс — «400%») → доля **от всего собственного времени**, в сумме 100%;
- холодный старт получал вердикт «медленнее 95% вызовов», хотя холодные в выборку не входят → вместо вердикта пояснение «cold start — включает компиляцию маршрута»;
- «этот вызов» брался по первой строке waterfall, а критический путь — от корня, который заканчивается последним → одна функция `rootSpan()` для обоих;
- дочерний спан **другого сервиса** (браузер → сервер, разные часы), закончившийся на пару мс позже родителя, выбрасывал из пути всё серверное поддерево → для другого сервиса конец обрезается по родителю; внутри одного сервиса правило прежнее;
- окно сравнения было «последний час от сейчас» → **час вокруг самого трейса**, по его же меткам времени;
- трейс без корня (спан сам себе родитель, цикл) ронял страницу → пустой путь.

Тестов стало 273 (в файле 18); 7 мутаций на исправления — все пойманы. **Настоящий Next** (Porto Shop, `next-observe` 0.3.4): холодный `GET /api/products` — пояснение вместо вердикта, 47% собственного времени в `resolve page components` (компиляция); трейс «браузер → сервер» `GET /api/inventory/1` — все 5 спанов на критическом пути, доли в сумме 100%.

### Что узнали

- Агенты считают собственное время проще (минус **сумма** детей) — для параллельных вызовов занижают. В бэклог: тот же расчёт по интервалам в `get_trace`.
- «Типичный вызов» для checkout в 2.51 с — честно, но слабо: за час в выборке и v1, и v2, медиана 1.42 с. Сравнение внутри версии — отдельная идея.

---

## Шаг 52. Страница Errors: ошибки, сгруппированные в дефекты

**Чтобы** вместо сотни упавших запросов видеть «что именно сломано, с какой версии и что из-за этого падает»,
**делаем** страницу `/errors` и API под неё.

- **Дефект = где ошибка возникла + что она говорит** (`src/collector/defects.ts`):
  - упавшая функция помечает ошибкой и все спаны над собой, поэтому считаем **самый глубокий** упавший спан; маршрут, вернувший из-за него 500, идёт в «fails …»;
  - шаги самого Next («executing api route (app) …») дефектом не считаются — только если упали одни они;
  - сообщения группируются по **форме**: числа и длинные hex-id заменяются («Order 4127 not found» и «Order 9 not found» — один дефект), показывается последнее сообщение как есть и тип исключения;
  - история — по всему, что хранится: первое и последнее появление, версии в порядке деплоя; **new** — впервые появился в последней версии (и она не единственная);
  - в списке только то, что случалось в выбранном окне; сначала новые, затем по частоте.
- **`GET /api/defects?windowMs&service`**; под `--ui-password` закрыт.
- **UI (`next-observer` 0.3.13):** пункт **Errors** в шапке; карточка дефекта — пометка «NEW IN V2» или «seen in v1, v2», сообщение, операция и затронутые маршруты (ссылки на страницу операции), число и столбики по времени, первое/последнее появление, примеры трейсов, кнопка **Investigate** → чат с вопросом, в котором уже есть факты со страницы. С Overview — ссылка «view all →» в карточке Errors.

### Как тестировали

- 16 тестов (`computeDefects`, `messageShape`, эндпоинт, вопрос для агентов, фикстура магазина) + `/api/defects` в тесте пароля; всего 290.
- Мутации (21): каждый упавший спан — дефект; шаги Next как кандидаты; только-фреймворк скрыт; без формы сообщения; числа/hex не заменяются; операция или сервис не в ключе; фильтр сервиса; прекратившиеся дефекты в списке; счёт по всей истории; первое сообщение вместо последнего; «new» при единственной версии; «new» по последнему появлению; новые не первыми; версии не по порядку; без последней корзины; источник в «затронутых»; примеры от старых; `statusMessage` игнорируется — пойманы. Одна выжила: поиск родителя без учёта трейса — добавили тест на совпадение id спанов в двух трейсах (и он должен зависеть от порядка — первая версия теста мутацию не ловила).
- Браузер, демо: один дефект `inventory.check` — «seen in v1, v2», fails `GET /api/inventory/[id]`. Через OTLP добавили ошибку только в v2 (`applyCoupon`, `TypeError`) → встала первой с «NEW IN V2». Investigate → в чате один вопрос: «applyCoupon fails with "…". It first appeared in v2. Why does it fail, and is it new?».
- **Настоящая модель** (Kitana), вопрос про inventory: 50 с, `get_errors` → `get_trace` → `compare_versions`; ответ — «**not new**: firstSeenVersion v1, в обеих версиях, доля ровная (30.0% в v1, 29.2% в v2)». Это и есть четвёртый сценарий воркшопа «это новое?» — теперь в один клик.
- Tarball: `/api/defects` и страница отдаются.

### Ревью перед мержем

Проверка в pre-commit не ответила в третий раз подряд на большом коммите; отдельное ревью — 4 замечания, все исправлены:

- **UUID** в сообщении не считался одним id (короткие группы сохраняли буквы: `e29b` → `e<n>b`), каждое сообщение с новым UUID становилось отдельным дефектом → правило для UUID первым;
- «упали только шаги Next» решалось **на всё хранилище**: любая посторонняя ошибка скрывала такой дефект → решается по трейсу;
- **ложное «new»**: память вытесняет старые спаны, и когда v1-ошибки дефекта вытеснены, он выглядел бы новым в v2 — и агентам ушло бы «впервые появился в v2». Теперь у хранилища есть `isHistoryComplete()`; если что-то уже вытеснено, «new» ставится только при свидетельстве: та же операция ещё есть в записях предыдущей версии (и там так не падала);
- у затронутого маршрута терялся **его сервис** (ошибка браузер → сервер) → ссылка ведёт с правильным сервисом.

Тестов стало 295 (в файле 21); 9 мутаций на исправления — все пойманы.

### Что узнали

- В демо-данных нет ошибки, появившейся в v2, — пометку «new» пришлось проверять своим спаном. Для сценария «это новое?» в демо стоит добавить такую ошибку (в бэклог).

---

## Шаг 53. «Copy prompt» — готовый промпт для coding-агента

**Чтобы** от «обзервер нашёл проблему» до «агент в редакторе её чинит» был один клик, а не пересказ руками,
**делаем** кнопку **Copy prompt** в трёх местах: на странице трейса, в карточке дефекта и под отчётом агентов в чате.

- Промпт собирает **код, а не модель** (`ui/src/lib/agent-prompt.ts`) — только измеренное:
  - **трейс:** запрос, версия, id трейса, обычные медиана и p95; куда ушло собственное время (с файлами из `code.filepath`); ошибки там, где они брошены (тип, сообщение, верх стека — 8 строк); повторные вызовы (3+ одной операции под одним родителем — N+1); пометка холодного старта. Шаги самого Next не перечисляются;
  - **дефект:** сообщение, сколько раз, какие запросы из-за него падают, версии; для нового — задача «посмотри, что изменилось в v2»;
  - **отчёт:** сначала измеренные факты из карточек, потом диагноз агентов с пометкой «написано моделью — проверь по коду».
  - В начале каждого: «факты измерены, не додумывай сверх них»; в конце: «если код не объясняет числа — скажи, а не гадай».
- Копирование: `navigator.clipboard` есть только в защищённом контексте (https или localhost). Обзервер на дроплете по IP и http его не имеет — там запасной путь через временное поле.
- `next-observer` 0.3.14.

### Как тестировали

- 11 тестов на трёх трейсах фикстуры магазина (медленный checkout, N+1, ошибка), дефектах и отчёте; всего 306.
- Мутации (18): шаги Next в списке; только-фреймворк → пусто; стек целиком; ошибка повторена у вызывающих; порог N+1; без версии, без «обычно», без пометки холодного старта; задача «почему медленно» для упавшего запроса; файл не указан; деплой виноват всегда; затронутые запросы потеряны; факты не дедуплицированы; диагноз без фактов; отчёт не обрезан; карточка «(no message)» — все пойманы (три — после усиления тестов).
- Браузер, демо: кнопка на трейсе, в карточке дефекта (запасной путь копирования: текст скопирован, временное поле удалено) и под отчётом в чате.
- **По назначению:** промпт из трейса медленного checkout отдали Claude Code (`claude -p`, только чтение) в копии Porto Shop — за 17 с: «`lib/payment.ts:7-11`: в v2 `jitter(1400, 2500)` против `jitter(150, 300)` в v1», с объяснением, откуда медиана 1.42 с и p95 2.51 с. Файлы не тронуты.
- Tarball: кнопка и тексты в сборке.

### Что узнали

- В отчёт попадала карточка маршрута с сообщением «(no message)» — та самая «жертва» из находок репетиции 3. В промпт она больше не идёт; сама карточка в чате остаётся в бэклоге.
- На этом план «дизайн и функции по мотивам NestJS Observe» закрыт: тёмная тема, Overview, баннер регрессии, страница операции, трейс, Errors, промпт (шаги 47–53).

---

## Шаг 54. Зависший вызов модели — свой лимит и повтор

**Чтобы** один вызов модели, который не ответил, не съедал всё расследование (на шаге 49 один из трёх прогонов кончился «took longer than 180s»),
**делаем** лимит на **каждый** вызов модели и один повтор.

- Расследование — это 6–10 вызовов модели по 5–20 с. Лимит был один, на всё: 180 с. Зависал один вызов — пользователь ждал три минуты и получал «try a narrower question», хотя вопрос ни при чём.
- **`ResilientLlm`** (`src/agents/resilient-llm.ts`) — обёртка над любой моделью ADK: ждёт ответ `callTimeoutMs` (по умолчанию **90 с**, `OBSERVE_MODEL_TIMEOUT_MS`), затем бросает вызов и запускает его **ещё раз** (всего 2 попытки). Не ответил и второй — ошибка «the model did not answer within 90s (tried 2 times) — try again».
  - Лимит — на каждый кусок ответа, а не на весь ответ: длинный потоковый ответ не обрывается.
  - Если часть ответа уже ушла, повтора нет — он повторил бы сказанное.
  - Ошибки модели (квота, сеть) не повторяются — только молчание. Повтор при 429 — следующий шаг.
  - В терминале обзервера: `[next-observer] model call: no answer within 90s — trying again (2/2)`.
- Модель, заданная именем (Gemini), теперь превращается в экземпляр через `LLMRegistry` — чтобы лимит был у всех провайдеров одинаковый.
- Брошенному вызову передаётся сигнал отмены. Gemini в ADK его понимает; **Kitana сигнал игнорирует** — зависший CLI доживает в фоне, его поздний ответ отбрасывается. Поправим в Kitana (бэклог).
- `next-observer` 0.3.15.

### Как тестировали

- 10 тестов: обычный ответ (один вызов), зависание → повтор → ответ (сигнал первого вызова отменён), два зависания → ошибка с «tried 2 times», `attempts: 1`, зависание посреди ответа (без повтора), лимит на кусок, ошибка модели без повтора, отмена снаружи доходит до модели; через `createChatHandler` — зависание третьего вызова посреди расследования: отчёт приходит, в лог одна строка; значение из переменной окружения, отказ на «soon» и «0». Всего 316.
- Мутации (13): без повтора; повтор после части ответа; бесконечные повторы; сигнал не отменяется; отмена снаружи не связана; лимит на весь ответ; одна попытка по умолчанию; `onRetry` не вызывается; «tried N» потеряно; имя модели потеряно; модель не обёрнута; переменная окружения игнорируется или не проверяется — все пойманы.
- **Настоящая модель** (Kitana):
  - обычный прогон сценария 1 — 66 с, верный ответ, повторов 0 (обёртка ничего не меняет, когда всё хорошо);
  - с `OBSERVE_MODEL_TIMEOUT_MS=9000` (заведомо мало): 4 вызова перезапущены, расследование шло дальше; когда один вызов не ответил дважды — ошибка на 80-й секунде с понятным текстом, а не через 180 с. Брошенных процессов CLI после прогона не осталось.

### Ревью перед мержем

Проверка в pre-commit не ответила, отдельное ревью — 2 замечания, оба исправлены:

- лимит 60 с был **короче собственного лимита Kitana** на вызов CLI (120 с), а CLI-модель отвечает одним куском: здоровый, но долгий вызов (длинный отчёт, переход claude → codex внутри Kitana) был бы брошен, а рядом запущен дубль. Лимит на вызов теперь **90 с**, общий лимит расследования — **240 с** вместо 180 (чтобы у повтора было время);
- `OBSERVE_MODEL_TIMEOUT_MS` больше 2147483647 проходил проверку, но `setTimeout` молча превращает такую задержку в 1 мс — каждый вызов «не успевал». Теперь отказ при старте.
- Заодно: после отмены вызова снаружи повтора нет — отвечать уже некому.

Тестов стало 317; 4 мутации на исправления — все пойманы.

### Что узнали

- В интерфейсе чата повтор не виден — только в терминале. Если на репетиции это будет мешать, добавим строку в шаги расследования.

---

## Шаг 55. Gemini: первый настоящий прогон — и он не работал вовсе

**Чтобы** прод-демо на Gemini не упало на сцене (ошибка 429 на бесплатном тарифе, план шага — «повтор и понятное сообщение»),
**делаем** первый в проекте прогон с настоящим ключом Gemini. Он нашёл больше, чем искали.

### Что нашли

1. **Gemini с нашими инструментами не работал никогда.** Параметр `sinceMinutes` был описан как `z.number().positive()` — в схеме инструмента это поле `exclusiveMinimum`, которого API Gemini не знает: **400 на каждый запрос каждого специалиста**. ADK проглатывает ошибку внутри специалиста (агент как инструмент), оркестратор получает `{"result":""}` и уверенно пишет «специалисты не вернули данных». Kitana схему в API не отправляет (инструменты идут текстовым протоколом) — поэтому за 54 шага этого никто не видел.
2. **Ключ без кредитов** отвечает не 429, а **402** `RESOURCE_EXHAUSTED` («prepayment credits are depleted») — повторять бесполезно.
3. **Настоящий 429** на бесплатном тарифе: «limit: 5» запросов в минуту на `gemini-flash-latest`, «retry in 52s»; расследование делает 7–12 вызовов.
4. Настоящие **503** («overloaded») тоже случаются.

### Что сделали (`next-observer` 0.3.16)

- Схема: убрали `.positive()`; ноль и отрицательное `sinceMinutes` от модели запрос трактует как «не задано». **Тест-сторож**: у всех инструментов всех агентов — только поля, которые есть в `Schema` API Gemini.
- **Проглоченная ошибка специалистов больше не выглядит как «данных нет»:** если все специалисты вернули пусто — в чат уходит ошибка, а настоящая причина печатается в терминале обзервера (`[next-observer] model error: …`).
- `ResilientLlm` (шаг 54) теперь понимает ошибки провайдера (`src/agents/model-errors.ts`):
  - **429 и 5xx — подождать и повторить** (до 3 вызовов). Ждём столько, сколько просит провайдер (`RetryInfo` или «retry in N s» в тексте), иначе 2 с и 6 с; ждать больше 60 с (суточная квота — часы) бессмысленно — ошибка сразу;
  - **402, 401/403, 404, 400 — не повторять, объяснить**: «на счёте нет кредитов — пополните или возьмите другой ключ», «проверьте GEMINI_API_KEY», «проверьте GEMINI_MODEL», «это ошибка в next-observer или своём специалисте»; затем дословно текст провайдера;
  - зависания и ошибки провайдера считаются отдельно; после начатого ответа повтора нет.

### Как тестировали

- 22 новых теста (`model-errors`, `gemini-compat`); всего 338. В их числе **настоящий клиент ADK Gemini против локальной имитации API** (`GOOGLE_GEMINI_BASE_URL`): 429, 429, 200 → ответ получен, ждали 1 с и 1 с; 402 → объяснение, один запрос.
- Мутации (29): нет повтора; повтор всего подряд; без предела попыток и ожидания; задержка провайдера игнорируется; без паузы; повтор «съедает» попытку на зависание; ошибка без статуса обёрнута; сырой текст вместо объяснения; повтор после части ответа; 402 как временная; `RetryInfo` и текстовая подсказка; `.positive()` возвращён; пустые специалисты не замечены / любой пустой — фатален; неположительное `sinceMinutes`; ошибки не в терминале; 400 без объяснения — все пойманы (две — после добавления тестов).
- **Настоящий Gemini, `gemini-flash-lite-latest`, демо-данные — все четыре сценария верно:**
  - checkout — 10 с: регрессия v1 → v2 (p95 320 мс → 2510 мс), `chargePayment` в `lib/payment.ts`;
  - 500 на товарах — 5 с: `inventory.check`, «Inventory service timeout», не новая;
  - каталог — 6 с: N+1, `db.query` ×5, 90 из 120 мс;
  - «это новое?» — 71 с, из них **65 с ожидания настоящих 429** (обзервер ждал 6 с и 59 с, как просил Gemini) — и довёл до верного отчёта.
- Ключ без кредитов → в чате: «the account has no credits left. Top up the account or use another API key…».
- Обзервер + имитация API: в терминале две строки «rate limit reached (429), waiting 2s», запросы в :39, :41, :43, отчёт пришёл.

### Что узнали

- **Проверять надо на том провайдере, на котором будет демо.** Mock и Kitana прошли 54 шага; Gemini упал на первом запросе.
- Gemini быстрее Kitana через CLI примерно в 6–10 раз (5–10 с против минуты), но бесплатный тариф ограничивает запросы в минуту — для сцены нужен ключ с оплатой (записано в `PROD_DEMO.md`).
- Ожидание лимита в интерфейсе чата не видно (только в терминале) — при 59 с паузы это уже заметно. В бэклог.

---

## Шаг 56. Воркшоп без Wi-Fi

**Чтобы** плохой Wi-Fi на площадке не остановил блок 2 и догоняющих,
**делаем** так, чтобы после домашней подготовки (`npm install` + `npm run doctor`) сеть была не нужна вовсе, — и проверяем это с отключённой сетью.

### Что выяснили (npm отрезан от сети мёртвым прокси, отдельный чистый кэш)

- `npx next-observer …` — работает: обзервер в кэше после doctor. Когда сети нет, npm сам берёт устаревший кэш.
- **`npx next-observer init` — создаёт файлы, но `next-observe` не ставит** (и выходит с кодом 0): приложение потом не запустится. Причина: `npm install next-observe` без записи в lock-файле должен узнать у реестра, какие версии есть у пакета и его зависимостей, — этих сведений в кэше не было.
- **Догон** (`git checkout -B workshop block-4-agents && npm install`) — падает: файлов пакетов, которые добавляют блоки, в кэше нет.

### Что сделали

- **Porto Shop, `npm run doctor`** — новая проверка «the blocks work without Wi-Fi»: во временной папке (удаляется) делает то же, что `init` (`npm install` добавляемых пакетов от стартового состояния — кэшируются сведения о версиях), и ставит точное дерево последнего блока (`npm ci` по его lock-файлу — кэшируются все файлы пакетов). +40 с к doctor. Любая неожиданность (нет временной папки, повреждён тег) — строка отчёта, а не падение.
- **`next-observer` 0.3.17:** `init` ставит `next-observe` с `--prefer-offline` (npm, pnpm, bun; не yarn — berry на флаге падает), а если не вышло — **один раз повторяет без флага**. Скрипт `observe`, который пишет `init`, и скрипт `observer` магазина запускают обзервер из кэша.
- README магазина: подготовка — две команды, `npm install` и `npm run doctor`.

### Флаг `--prefer-offline` — не бесплатный

Во время работы вышел `next-observer` 0.3.16, и `npx --yes --prefer-offline next-observer@^0.3` упал: «No matching version found for next-observer@0.3.16» — в кэше оказались сведения о пакете разной свежести. Без флага та же команда прошла. Поэтому:

- **doctor ходит в сеть без флага** — он запускается дома и должен забрать свежую версию обзервера (иначе участники не получат исправление последней минуты);
- `init` не должен падать из-за самого флага — отсюда повтор без него;
- флаг остался только там, где сеть — риск: в скриптах запуска на площадке.

### Как тестировали

- `next-observer`: 343 теста; новые — `installArgs` по менеджерам пакетов, повтор установки (успех со второй попытки; обе неудачны — ручной шаг и не больше двух попыток; у yarn повтора нет). Мутации (7): флаг и для yarn; флага нет; скрипт без флага; CLI не использует `installArgs`; нет повтора; повтор при одинаковой команде; повтор с тем же флагом — все пойманы.
- **Офлайн-сценарий целиком** (чистый кэш → «дома»: `npm install`, `npm run doctor` → «площадка»: npm за мёртвым прокси):
  - `npx next-observer init` (опубликованный) и `init` из ветки — `next-observe` 0.3.4 установлен, `next build` проходит;
  - догон до `block-4-agents` + `npm install` — проходит;
  - запуск обзервера — проходит;
  - **контроль:** без doctor (пустой кэш) `init` пакет не ставит — проверка различает.
- Проверка проверки: незакэшированный пакет под той же имитацией падает с `ECONNREFUSED`. Первая попытка имитировать «устаревший кэш» через `prefer-online` оказалась нечестной (перебивала флаг в командах) — заменена настоящим ожиданием 6 минут; оно показало, что при отсутствии сети npm отдаёт устаревшее сам.
- pre-commit ревью магазина заблокировало первый вариант doctor (исключение без отчёта при недоступной временной папке) — исправлено, проверено с `TMPDIR` на несуществующую папку.

### Что узнали

- «Положить в кэш» — это две разные вещи: файлы пакетов и сведения о версиях. `npm ci` даёт только первое.
- `init` выходит с кодом 0, даже когда установка не удалась (пишет «manual»). Для воркшопа это ловушка — в бэклог.

---

## Шаг 57. В демо-данных — ошибка, появившаяся в v2; собственное время у агентов как в UI

**Чтобы** в `--demo` были видны пометка «NEW IN V2» на странице Errors и сценарий «это новое?» с ответом «да»,
**делаем** в демо-магазине новый баг версии v2.

- **Сценарий:** v2 добавила отправку чека после оплаты — `sendReceiptEmail` (`lib/email.ts`), без ожидания результата: стартует до ответа, заканчивается после него. Для гостевого заказа (каждый шестой) падает с `TypeError: Cannot read properties of undefined (reading 'email')`. Запрос при этом отвечает 200.
- **Почему так, а не отдельный падающий маршрут:** лишние 5xx подняли бы общую долю ошибок до порога детектора (20% за 10 с) — в демо появилась бы третья тревога, а отрепетированные три сценария поплыли бы. Фоновая функция запросы не роняет: детектор, Overview и баннер регрессии не меняются, дефект виден только как дефект.
- **Собственное время у агентов** (`get_trace`) считалось как «минус сумма детей»: фоновый ребёнок, переживший родителя, обнулял его время. Теперь — по интервалам с обрезкой по родителю, как на странице трейса (пункт бэклога с шага 51).
- `next-observer` 0.3.18.

### Как тестировали

- Сценарий изменился — 5 из 347 тестов это заметили; каждое ожидание пересмотрено отдельно: два теста про «первую упавшую трассу» уточнены до inventory, списки ошибок и трейс checkout дополнены новой функцией, тест дефектов магазина теперь ждёт два дефекта (новый — первым). Всего 346.
- Новые тесты: письмо есть только в v2, падают 5 из 30, запрос при этом 200, письмо начинается до ответа и кончается после; в живом трафике падает каждый 6-й тик, упавших запросов кроме inventory нет; собственное время при параллельных и «переживших» детях.
- Мутации (8): письмо и в v1; никогда не падает; роняет и запрос; в живом трафике не падает; письмо ждут (кончается до ответа); сумма вместо интервалов; без обрезки по родителю — все пойманы (одна — после добавления теста).
- Демо 45 с: дефекты — `sendReceiptEmail` (new, v2) и `inventory.check` (old, v1+v2); баннер по-прежнему `POST /api/checkout` ×7.8; доля ошибок запросов 13%, как раньше; тревоги детектора те же две (медленные запросы, ошибки inventory).
- Браузер: в трейсе checkout письмо видно, приглушено при «Critical path» (на длительность не влияет); собственное время шага Next — 7 мс и в UI, и у агентов.
- **Настоящая модель** (Kitana): «500 на товарах» — по-прежнему inventory, «pre-existing, v1» (59 с; в карточках добавилась `sendReceiptEmail`); вопрос про новый дефект — «**new**, exclusively in v2, `lib/email.ts`» (60 с).

---

## Шаг 58. Два пакета и два «агента» — явно, со скриншотами

**Чтобы** по странице пакета на npm было понятно, что это и зачем (автор сам запутался: «`next-observer` — это только агент? а почему тогда он стартует сервер?»),
**делаем** первый экран обоих README про разницу пакетов и вводим два термина.

- **Термины** (записаны и в `CLAUDE.md`, раздел «Words»):
  - **APM-агент** = `next-observe`: библиотека в приложении, собирает телеметрию и отправляет. AI в ней нет.
  - **AI-агенты** = ADK-агенты внутри `next-observer`: модели с инструментами, которые расследуют. В приложении не работают.
  - **наблюдатель (observer)** = `next-observer` целиком: сервер (коллектор), UI, детектор и AI-агенты.
  - Голое слово «агент» там, где его можно понять двояко, не пишем.
- **Оба README** начинаются одинаковым блоком «Two packages, one letter apart»: таблица (что это, где работает, что делает, есть ли AI), схема «приложение → трейсы → наблюдатель», абзац про два значения слова «agent».
- **`next-observer`:** раздел «What you get» со скриншотами — Overview с баннером регрессии, расследование в чате, Errors с «NEW IN V2», трейс с критическим путём, страница операции с «two speeds»; Copy prompt. README отставал на 11 шагов (47–57). Объяснено, что `collector` — это и есть сервер, а `dev` лишь запускает рядом `next dev` приложения. Раздел моделей: 7–12 вызовов на расследование, повторы, лимиты бесплатного тарифа; `OBSERVE_MODEL_TIMEOUT_MS` в таблице.
- **`next-observe`:** «The APM agent for Next.js», что именно собирает, и что AI-агентов в нём нет.
- Описания (`description`) и ключевые слова обоих пакетов — те же термины. Версии: `next-observer` 0.3.19, `next-observe` 0.3.5 (страница npm обновляется только с публикацией).
- Скриншоты — в `docs/screenshots`, в README по прямым ссылкам GitHub (репозиторий публичный): видны и на npm, и на GitHub, в пакеты не входят.

### Как тестировали

- Скриншоты сняты с `collector --demo` из текущей сборки, **с настоящей моделью** (Kitana): в чате — настоящее расследование, начатое детектором (регрессия v1 → v2, `chargePayment`, `lib/payment.ts`), а не заглушка `[mock]`.
- Оба README отрисованы через GitHub Markdown API: 4 таблицы в каждом, 5 и 1 картинка, ни одной «рассыпавшейся» таблицы.
- Утверждения сверены с кодом: 90 с на вызов модели, ожидание лимита до 60 с, четыре находки в `--demo`.
- `npm pack --dry-run`: README входит в оба пакета; размер пакетов не вырос (картинки снаружи). Тесты без изменений: 346 и 68.

### Что узнали

- Имена, различающиеся одной буквой, требуют объяснения в первой строке — и одного и того же в обоих местах.
- Картинки появятся на npm только после мержа в `master` (ссылки ведут на него) и публикации.

---

## Шаг 59. APM-агент ловит ошибки браузера, консоль и всю сеть

**Чтобы** воркшоп можно было начать с простых случаев — «кнопка ничего не делает», «в консоли красное», «API ответил не тем» — а не сразу с регрессий между деплоями,
**делаем** перехват в браузере всего, что раньше не доходило до обзервера. До этого шага APM-агент собирал в браузере только загрузку страницы, `fetch` и счётчики рендеров.

- **`next-observe` 0.3.6**, `src/browser-errors.ts` — каждая ошибка становится упавшим спаном (обзервер показывает его как дефект):
  - `uncaught error` — исключение без обработчика (тип, сообщение, стек, файл и строка);
  - `unhandled rejection` — отклонённый промис без обработчика;
  - `console.error` — всё, что приложение или React пишут в консоль как ошибку. Сюда попадает ошибка рендера, пойманная `error.tsx`: React печатает её по шаблону `%o\n\n%s`, шаблон подставляется, как это делает сама консоль, — в сообщении остаётся «…The above error occurred in the `<Price>` component»;
  - `resource error` — картинка, скрипт или стиль не загрузились (событие не всплывает, слушаем в фазе перехвата);
  - `invalid JSON response` — приложение вызвало `res.json()`, а тело не JSON (см. находку ниже);
  - запрос, который **не получил ответа** (отказ в соединении, DNS, CORS), помечается ошибкой «Network request failed: …»; отменённый самим приложением — нет.
- Запросы через **`XMLHttpRequest`** теперь тоже трассируются (так по умолчанию работает axios).
- Защита страницы: не больше 50 ошибок за загрузку; одна и та же ошибка — не чаще раза в секунду; сообщение и стек обрезаются; запись спана не может вызвать запись ещё одного; сломанный трассировщик не ломает `console.error`. Отключается: `registerClient({ errors: false })`.
- Служебные запросы оверлея `next dev` (`/__nextjs_…`) в трейсы не попадают.

### Находка: Chromium не сообщает о самом частом случае

`fetch(url).then((res) => res.json())` на HTML-странице ошибки (502 от прокси) — классическая ошибка фронтенда. Событие `unhandledrejection` для неё **не приходит**: проверено настоящим кликом мыши, с инструментацией и на странице без неё; тот же разбор через `res.text()` + `JSON.parse` событие даёт. Поэтому `Response.json()` обёрнут отдельно. Обёртка возвращает производный промис с той же причиной, поэтому для приложения ничего не меняется: необработанное остаётся необработанным. Записывается и случай, когда приложение ошибку поймало, — это факт «сервер ответил не JSON», а не утверждение «никто не обработал»; поэтому вид назван `invalid JSON response`, а не «rejection».

### Как тестировали

- 26 новых тестов; всего 94. Мутации (39): без защиты от повторов и «повтор навсегда»; без лимита; без защиты от рекурсии; исключение трассировщика наружу; `console.error` не печатает; статус и завершение спана; обрезка; ресурс без URL; ресурс как обычная ошибка; сообщение события без объекта ошибки; страница и место ошибки; остановка (запись, слушатели, чужая обёртка консоли, возврат `json`); причина из `json()` проглочена; обработчик на исходном промисе (помечал бы его обработанным); валидный JSON записан; отменённый запрос как сбой; ответ 500 как сетевой сбой; подстановки шаблона консоли — все пойманы (три — после добавления тестов).
- **Настоящий браузер, настоящий Next 16** (копия магазина с tarball, страница-полигон с кнопкой на каждый случай, обзервер из `master`): на странице Errors восемь дефектов — по одному на каждый вид, с типом и текстом; отменённый запрос ошибкой не стал; ошибка рендера с `error.tsx` показывает компонент.
- Первый прогон в браузере нашёл три вещи, которых не было в тестах: `unhandledrejection` для `json()` не приходит; сетевой сбой заканчивался спаном без ошибки (статус 0); в трейсы попадали запросы оверлея Next. Все три исправлены и проверены вторым прогоном.

### Что узнали

- Дефекты браузера в списке называются по виду («in uncaught error», «in GET») — без страницы и без маршрута запроса. Следующий шаг: показывать страницу, имя запроса вместо голого «GET», пометку «browser».
- Серверную сторону «ловить всё» (хук Next `onRequestError`, ошибки рендера серверных компонентов) этот шаг не трогал.

---

## Шаг 60. Дефекты браузера с понятными подписями

**Чтобы** карточка дефекта отвечала на «где это случилось» — в браузере или на сервере, на какой странице, какой запрос, — а не называлась «in uncaught error» и «in GET»,
**делаем** подписи в `/api/defects` и на странице Errors.

- **Запрос вместо «GET».** OTel называет исходящий запрос только методом, поэтому все упавшие GET были одним дефектом. `spanOperation()` даёт метод и путь с заменой сегментов-идентификаторов (число, UUID, длинный hex, длинный токен): `/api/inventory/1` и `/api/inventory/2` — одна операция `GET /api/inventory/:id`. Маршрут-шаблон знает только сервер; браузер видит лишь адрес. Имя спана не меняется (`spanName` в ответе — для страницы операции и поиска).
- **Источник:** `source: browser | server` — по SDK в ресурсе (`telemetry.sdk.language: webjs`) или по имени сервиса `…-browser`.
- **Категория:** `browser-error` (то, что поймал APM-агент: неперехваченная ошибка, `console.error`, ресурс…), `request` (исходящий запрос), `code` (остальное). У первых двух «операция» — не код со своей страницей, ссылки на страницу операции нет.
- **Страницы:** для ошибок браузера — на каких страницах это было (до трёх, по частоте). Одна ошибка на разных страницах остаётся одним дефектом.
- **Сообщение:** если текста нет, но есть HTTP-статус 4xx/5xx — «HTTP 404» вместо «(no message)».
- UI: метка BROWSER / SERVER на карточке; «uncaught error · on /lab»; повтор «in GET /api/x · fails GET /api/x» (запрос браузера к упавшему маршруту) убран.
- `init` в конце пишет «the AI agents' chat» (было голое «agents»).
- `next-observer` 0.3.21.

### Как тестировали

- Новые тесты: `spanOperation` (идентификаторы, обычные слова, не-запросы), дефекты браузера (страницы по частоте, запросы по пути, «затронутый» запрос, распознавание источника), сообщение по статусу. Всего 359.
- Мутации (19): идентификаторы не заменяются / заменяется всё / только числа / короткие слова как id; метод потерян; группировка и показ по сырому имени; `spanName` как подпись; источник всегда server; каждый из двух признаков браузера; категории; страницы потеряны или не по частоте; нет сообщения по статусу; «HTTP 200»; статус важнее настоящего сообщения — все пойманы (одна — после того, как тест стал зависеть от порядка).
- Настоящий браузер, полигон из шага 59: семь карточек — `SERVER · HTTP 500 · in GET /api/lab`; `BROWSER · HTTP 404 · GET /api/coupons/:id`; `BROWSER · Network request failed · GET /nothing-here`; ошибки APM-агента с «on /lab».
- Tarball на `--demo`: оба демо-дефекта — `server`, `code`, затронутый маршрут на месте.

### Ревью перед мержем

Проверка в pre-commit не ответила, отдельное ревью — 10 замечаний, все исправлены:

- длинное имя маршрута через дефис (`/api/recently-viewed-products`, 20+ символов) принималось за идентификатор, и разные адреса сливались в `GET /api/:id` → длинный сегмент — идентификатор, только если в нём есть цифра;
- ответы **404 и 500** одного адреса сливались в один дефект («HTTP <n>» после замены цифр) → голый статус сравнивается точно, текст исключения — по форме, как раньше;
- «new» для запроса проверялось по голому «GET» («какой-то GET в v1 был») → для запросов такого свидетельства нет, «new» только при полной истории;
- у **серверного** дефекта появлялись «страницы»: `url.path` на серверном спане — стандартный атрибут пути запроса → страницы только у ошибок браузера от APM-агента;
- промпт и вопрос AI-агентам говорили «найди, где реализован `uncaught error`» → три формулировки: ошибка браузера (страница, вид), запрос (кто зовёт и какой маршрут отвечает), код;
- повтор «in X · fails X» убирался только при точном совпадении строк, а сервер пишет `[id]`, браузер — `:id` → сравнение маршрутов с учётом обоих написаний;
- запрос `GET` к `/api/x` и спан с буквальным именем «GET /api/x» попадали в одну группу → имя спана входит в ключ;
- Node-сервис с именем вроде `headless-browser` считался браузером → SDK в ресурсе важнее имени;
- путь запроса получался разрезанием готовой подписи и считался несколько раз на спан при каждом опросе → общий разбор `requestParts()`, один раз на спан;
- лимит страниц был привязан к лимиту «затронутых» → своя константа.

Тестов стало 371; 18 мутаций на исправления — все пойманы. Tarball: `GET /api/recently-viewed-products/:id` с 404 (2) и 500 (1) — два дефекта.

Второй проход ревью по исправлениям — ещё 9 замечаний, 7 исправлены:

- «запрос браузера» в промпте и вопросе для запроса, который сделал **сервер** → «The outgoing request»;
- «new» для ошибок браузера проверялось по названию вида («какой-то `console.error` в v1 был») → свидетельство по имени есть только у кода; для запросов и ошибок браузера при неполной истории «new» не ставим: пропущенная метка дешевле ложного «впервые в v2»;
- слова из hex-букв (`deadbeef`) и длинные названия с цифрой (`oauth2-authorization-callback`) считались идентификаторами → hex-идентификатор обязан содержать цифру; длинный токен — это смешанный регистр или отсутствие разделителей;
- статус **внутри текста** («Request failed with status code 404») снова сливал 404 и 500 → код после слов HTTP / status / status code сохраняется;
- строки «затронутых» сливались без учёта имени спана; категория и источник брались по самому старому спану группы → по самому свежему, как и сообщение;
- строка «тот же маршрут с другой стороны» убиралась только на карточке → и в вопросе, и в промпте;
- `statusCode` переехал к остальным помощникам по спанам (`span-label.ts`).

Не исправлено, известное ограничение: идентификатор-слово (`/api/products/blue-shirt` для `/api/products/[slug]`) из браузера не отличить от названия маршрута — такие запросы остаются по одной операции на адрес. Шаблон знает только сервер.

Тестов 375; 14 мутаций на второй проход: 12 пойманы, две выжившие показали лишнюю проверку границы сегмента — она убрана.

Третий проход (хук на втором коммите с исправлениями опять не ответил) — 6 замечаний, все исправлены:

- строка «тот же маршрут» убиралась и тогда, когда это маршрут **другого сервиса** с тем же именем (BFF, который проксирует вызов) — а это настоящий упавший запрос → убирается только запрос (подпись отличается от имени спана);
- вопрос AI-агентам называл запрос по пути, а их инструменты ищут спан по имени → в вопросе указано и имя спана: «GET /api/coupons/:id (a span named "GET")». Сама группировка у агентов — по-прежнему отдельный шаг;
- правило «статус в тексте» было слишком широким: «Order status 417», «exited with status 137» перестали сливаться → только после «HTTP» и «status code», только 100–599;
- «GET» без адреса или с относительным адресом считался кодом (со ссылкой на страницу операции и проверкой «new» по имени) → запрос определяется по виду спана, а не по тому, разобрался ли адрес;
- в одну группу могли попасть ошибка APM-агента и свой спан с тем же именем → категория входит в ключ;
- ключ React у «затронутых» мог повторяться.

Тестов 377; 7 мутаций на третий проход — все пойманы. На этом цикл ревью остановлен: три прохода, 25 замечаний, 23 исправлены, одно — известное ограничение (идентификаторы-слова), одно — отдельный шаг (группировка у AI-агентов).

### Что узнали

- У упавшего **запроса** из браузера страницы нет: APM-агент ставит `url.path` только на свои спаны ошибок. Чтобы видеть «какая страница зовёт упавший API», страницу нужно ставить на все спаны браузера — в `next-observe`, вместе с работой над магазином.
- У AI-агентов (`get_errors`) браузерные запросы по-прежнему группируются по сырому имени «GET» — старая находка репетиции, отдельный шаг.

---

## Шаг 61. Расхождение гидратации — отдельный вид дефекта

**Чтобы** показать на воркшопе самую «некстовую» из простых ошибок — сервер отрисовал одно, клиент другое — и чтобы карточка сразу говорила, где и что разошлось,
**делаем** распознавание таких сообщений React в APM-агенте.

- **Ловилось ли раньше.** Да, перехватом шага 59 — но как «uncaught error»: в `next dev` со стеной текста React (предложение, список общих причин и дерево компонентов на 1800 символов), в продакшен-сборке — как «Minified React error #418; visit https://react.dev/errors/418…».
- **`next-observe` 0.3.7**, `describeHydrationMismatch()`:
  - свой вид — `hydration mismatch`; распознаётся в том, что React сообщает как ошибку и через `console.error` (отклонённый промис с таким текстом остаётся отклонённым промисом);
  - **в dev** из сообщения остаётся первое предложение и конец дерева — от ближайшего компонента приложения до элемента и двух значений (`+` клиент, `-` сервер); обёртки Next и пометки `...` убираются, не больше 8 строк;
  - **в продакшене** код расшифровывается по списку кодов React (418, 421, 422, 423, 425 — сверено с их `codes.json`), с пометкой, что элемент покажет только `next dev`. Другие коды React (например #31) гидратацией не считаются.
- **`next-observer` 0.3.22:** сообщение дефекта сохраняет переносы строк — дерево читается как дерево.

### Как тестировали

- Тесты на **настоящих** сообщениях React 19, снятых в браузере с Next 16 (dev) и из `next build`: разбор в dev, расшифровка кодов, «не гидратация», другие формулировки, расхождение атрибутов, глубокая вложенность. `next-observe`: 102 теста.
- Мутации (16): вид не меняется; сообщение не сокращается; промис тоже переклассифицируется; `console.error` не проверяется; любая сокращённая ошибка — гидратация; аргументы кода; поиск в середине текста; формулировка про атрибуты; обёртки Next; лимит строк; пометки `...`; отступы; маркеры `+`/`-`; первый абзац целиком; нет дерева; нет пометки про dev — все пойманы (две — после теста на глубокую вложенность).
- **Настоящий браузер**, страница с веткой по `typeof window`:
  - `next dev`: карточка «hydration mismatch · on /lab/hydration» — `<Page>` → `<p id="where">`, «+ Your cart is empty / − Loading your cart…»;
  - `next build` + `next start`: «Hydration failed because the server rendered text didn't match the client. (React error #418; …open the page in next dev to see it.)».
- Обычная ошибка и `console.error` на той же странице остались своими видами.

### Что узнали

- В продакшене React не сообщает, какой элемент разошёлся, а серверной версии в браузере к этому моменту уже нет. Обзервер знает страницу и факт; конкретику даёт только dev.
- Заодно — уборка по просьбе: в стенде `vercel-otel-test` исходники (страницы для edge и SSG, прототип `observe-poc`) никогда не коммитились — закоммичены локально, результаты прогонов ушли в `.gitignore`; два старых tarball из `packages/` удалены.

---

## Шаг 62. Магазин: простые баги для первых уровней

**Чтобы** воркшоп начинался с понятного любому фронтендеру — ошибки JavaScript, API, состояние, — а не сразу с «девопсовских» проблем (N+1, медленный платёж, отказы склада).

### Делаем

В Porto Shop (ветка `ladder-bugs`) шесть маленьких фич, в каждой — один бытовой баг. Подсказок в коде нет: комментарии описывают фичу, не ошибку.

| Уровень | Где | Баг | Что видит пользователь | Что показывает обзервер |
|---|---|---|---|---|
| 1. JavaScript | страница товара, «N people are looking» | `Math.random()` в рендере | ничего | Errors: `hydration mismatch` — `<Viewers>` → `<p>`, `+ 30 / − 5`, страницы |
| 1 | «♡ Save for later» | `JSON.parse(localStorage.getItem(…))` → `null.push` | кнопка не работает | `uncaught error`: Cannot read properties of null (reading 'push'), страница |
| 1 | «Show details», товар 4 | в `SPECS` нет записи | «Something went wrong» (`error.tsx`) | `console.error`: …reading 'material' — «occurred in the `<Details>` component» |
| 1 | отзывы, товар 2 | API отвечает 204, клиент читает `res.json()` | вечное «Loading reviews…» | `invalid JSON response`: Response (204) is not JSON; сервер при этом «здоров» |
| 2. API | количество 20 | форма предлагает 20, API принимает до 10 | «Payment failed» без причины | Errors: запрос браузера `POST /api/checkout` — HTTP 400 |
| 3. Состояние | поиск в каталоге | объект в зависимостях эффекта → эффект → `setState` → эффект | ничего, поиск «работает» | Overview: `GET /api/products` — 65% всех запросов (42 за 5 с) |

Запросы «последовательно вместо параллельно» отдельным багом не добавлены: это уже есть в каталоге (N+1 в `lib/catalog.ts`), а без `'use observe'` в `lib/` такой баг в трейсе не виден.

### Как тестировали

- Копия магазина + настоящий `npx next-observer init` (`next-observe` 0.3.7) + `next-observer dev` (0.3.22), `next build` проходит.
- **Настоящий браузер** (Playwright): каждый баг вызван кликами; на «здоровых» товарах те же фичи работают (детали товара 1, отзывы товара 1, покупка 1 шт. — «Paid in 1940 ms»). Поиск: 42 запроса за 5 с при тексте в поле, 0 — после очистки.
- `/api/defects` и `/api/overview` обзервера: все шесть на месте, с подписями из таблицы. `npm run load` работает как раньше.
- Первый прогон поймал **мой** баг: `<p>` внутри `<p>` (две лишние карточки `console.error`) — исправлено, повторный прогон чист.

### Что узнали

- **AI-ревью в pre-commit нашло пять багов из шести** и заблокировало коммит: цикл запросов, `null.push`, нет записи в `SPECS`, 204 как JSON, 20 против лимита 10. **Расхождение гидратации не нашло** — оно видно только при исполнении. Хороший слайд: ревью кода и наблюдаемость ловят разное. Коммит с намеренными багами требует решения автора (`--no-verify` сам не делаю).
- Один баг с отзывами даёт **две карточки**: `invalid JSON response` и `unhandled rejection` с тем же текстом. В бэклог.
- 400 от API на сервере ошибкой не считается (доля ошибок `POST /api/checkout` — 0): его видно только как упавший запрос браузера. Причина («quantity must be an integer from 1 to 10») остаётся в теле ответа — в блоке 3 её можно положить в спан.

---

## Шаг 63. Проверки по расписанию: файл `observe.checks.ts` и раннер

**Чтобы** обзервер сам спрашивал приложение, когда пользователей нет: живо ли, укладывается ли во время, отказывает ли там, где обязано отказывать. Это «последний рубеж» из обсуждения: для производительности и доступности — точно нужно, для инвариантов безопасности («гость → 401») — дёшево и полезно; сканер уязвимостей и нагрузку в проде сюда не тянем.

### Делаем

- **Файл `observe.checks.ts`** в корне приложения — простые данные, без импортов (обзервер читает его так же, как `observe.agents.ts`). Раз импортов нет, релиз `next-observe` и пересборка тегов не нужны:

  ```ts
  export default [
    { name: 'catalog answers fast', url: '/api/products', expect: { status: 200, maxMs: 300 } },
    { name: 'checkout refuses a bad quantity', url: '/api/checkout', method: 'POST', body: { quantity: 99 }, expect: { status: 400 } },
  ]
  ```

- **Поля:** `name`, `url` (путь или полный адрес), `method`, `headers`, `body`, `everySeconds` (60, минимум 5), `timeoutMs` (10 000), `expect.status` (по умолчанию любой 2xx; одно значение или список), `expect.maxMs`, `expect.bodyIncludes`.
- **Проверка файла при старте:** опечатка в поле (`expects`, `maxMS`) — ошибка с именем проверки, а не проверка, которая вечно проходит.
- **Раннер** (`src/checks/runner.ts`):
  - редиректы не следует — 302 это ответ («гостя отправили на логин»);
  - у каждого запроса свой `traceparent` и заголовок `x-observe-check: <имя>` — результат ведёт на трейс сервера именно этого запроса;
  - таймаут, отказ соединения, статус, время, текст — причина словами (`expected status 2xx, got 500`, `took 414 ms, limit 300 ms`);
  - проверка, чей ответ ещё не пришёл, не запускается второй раз; первый запуск — через 3 с после старта;
  - хранит 50 последних результатов на проверку и число отказов подряд.
- **Куда идут пути:** `OBSERVE_APP_URL`, иначе порт, с которым запущен `next dev` (`-p`, `--port`, `PORT`), иначе 3000.
- **`GET /api/checks`**, строка в баннере: `checks  observe.checks.ts: 4 checks against http://localhost:3063`.
- `next-observer` 0.3.23. Реакции (аномалия, расследование) и панели в UI пока нет — это шаг 64.

### Как тестировали

- 67 новых тестов (всего 444, после двух кругов ревью — 489): проверка файла (24 вида ошибок), раннер против **настоящего HTTP-сервера** (статусы, редирект, тело, таймаут, отказ соединения, заголовки), таймеры на поддельных часах, CLI (баннер, порт из аргументов `next dev`, запуск и остановка вместе с обзервером), API, пароль UI.
- **Мутации: 42, все пойманы** — следование редиректам, граница 2xx, список статусов, порядок заголовков, таймаут, обрезка истории, наложение запусков, повторный `start`, счёт отказов подряд, проверки опечаток, порт из `--port=`, ленивая проверка `OBSERVE_APP_URL` и другие.
- **Настоящий магазин** (с багами шага 62) + tarball: 4 проверки каждые 5 с. За 30 с: главная и «отказ на плохое количество» (400) — 6 из 6; склад — 3 из 6 (`expected status 2xx, got 500`, те самые 30% отказов); каталог — 5 из 6.
- По `traceId` каждого результата обзервер отдаёт трейс сервера (`GET /api/inventory/[id]`, error, 20 ms); страница трейса в UI открывается.

### Ревью (хук не успел — запущено отдельно на PR №61)

Десять замечаний, все исправлены в этой же ветке:

- **Запросы проверок шли в детектор как настоящий трафик**: правило «тишина 120 с» не сработало бы никогда, а ожидаемые отказы (400) попадали в долю ошибок. Раннер помнит свои `traceId`, коллектор не показывает такие спаны детектору (в хранилище они остаются).
- **В `dev` первый запуск приходил раньше старта Next** → ложный `ECONNREFUSED`. Пока приложение ни разу не ответило, отказ соединения в первую минуту результатом не считается; таймаут — считается.
- **`stop()` не обрывал запросы в полёте**: результат и `onResult` приходили после остановки. Теперь запросы отменяются, а «опоздавшие» ответы отбрасываются; повторный `start()` не ждёт старых запусков.
- **Тело читалось целиком**: теперь не больше 1 МБ, поток событий (SSE) не читается вовсе.
- `bodyIncludes` с `HEAD` или только со статусами 204/304 — ошибка при старте (такая проверка падала бы вечно).
- Тело, которое нельзя отправить как JSON (функция, BigInt), — ошибка с именем проверки.
- `OBSERVE_APP_URL` проверяется, только если есть проверка с путём; адрес с `?` или `#` отклоняется.
- Порт: понимаем `-p3100` и `-H <хост>`; в README честно сказано, что это догадка (Next уходит на соседний порт, если занят).
- Заголовок `x-observe-check` несёт имя в URL-кодировке — исправлено описание.
- Число отказов подряд считается отдельно, а не по истории из 50 записей; длительность — по монотонным часам.

Ещё 27 тестов (всего 471) и 29 мутаций на правки: три выжили — одна проверка оказалась мёртвым кодом (удалена), на две дописаны тесты (тело без конца после лимита; запрос, который нельзя отменить).

Повторный прогон на магазине, минута только трафика проверок: 12 запусков каждой, спаны сохранены (236), детектор молчит — хотя склад отказывал в 4 из 12 (раньше это дало бы аномалию «33% ошибок»).

### Второй круг ревью (на сами исправления)

Ещё десять замечаний; девять исправлены, одно — осознанно оставлено на шаг 64:

- **Льгота на старт глушила слишком много**: любую ошибку, а не только отказ соединения, и для чужих адресов тоже. Теперь — только `ECONNREFUSED`, только проверки с путём (своё приложение); опечатка в хосте или просроченный сертификат видны сразу.
- **Пропущенный запуск не повторялся**: проверка «раз в час» ждала бы час. Теперь повтор через 5 с, по одному за раз.
- Ответ чужого сайта больше не снимает льготу для приложения; повторный `start()` даёт её заново; отсчёт — по монотонным часам.
- **Тело читается, только если о нём спросили** (`maxMs` или `bodyIncludes`) — статус потоковых маршрутов (NDJSON чата и т. п.) теперь проверяется. Если тело не закончилось до таймаута, статус сохраняется: `the body did not finish within N ms`.
- Причина говорит, почему текст не найден: `in its first megabyte (the rest is not read)`, `(an event stream is not read)`.
- `OBSERVE_APP_URL`: `http://host?`, `…#`, адрес с логином и паролем — отклоняются; возвращается разобранный адрес.
- `-H --turbo`, `-p --turbo`: следующий флаг больше не принимается за значение.
- Статус 205 — тоже «без тела».
- **Оставлено:** если единственный трафик — проверки, а они падают, детектор теперь молчит (их спаны скрыты от него), и до шага 64 на отказ проверки никто не реагирует. Это и есть предмет шага 64.

Тестов стало 489; 20 мутаций на правки — все пойманы (на одну дописан тест: лимит времени включает тело).

### Что узнали

- **Первый запуск каталога не уложился: 414 мс при лимите 300** — холодный старт `next dev`. Это довод за правило шага 64: аномалия только после двух отказов подряд.
- Проверка «склад известен» падает в 30% случаев и при этом ни разу — дважды подряд за короткий прогон: порог «два подряд» для неё будет срабатывать редко. В шаге 64 посмотреть на долю отказов в истории, не только на серию.
- Запросы проверок попадают в общую статистику (Overview, детектор) — их надо помечать как синтетические. Заголовок сервер в спан не кладёт, зато обзервер знает их `traceId` — пометить можно на своей стороне (шаг 64).

---

## Шаг 64. Упавшая проверка — аномалия, и AI-агенты расследуют сами

**Чтобы** проверка по расписанию была не строчкой в API, а «последним рубежом»: сломалось ночью, без пользователей — обзервер заметил и уже разобрался.

### Делаем

- **Правило** (`src/checks/watch.ts`, чистая функция от результатов раннера):
  - **два отказа подряд** → `critical` («лежит сейчас»);
  - **три отказа из десяти последних запусков** → `warning` («ненадёжно») — проверка, падающая каждый третий раз, дважды подряд может не упасть никогда;
  - один отказ — не аномалия (холодный старт, сетевой сбой);
  - одна проверка — не чаще раза в 5 минут; проходящий запуск ничего не поднимает.
- **Новый тип аномалии `check_failed`** с полем `check`: имя, метод, адрес, правило, причина, статус, `traceId` упавшего запроса.
- **Вопрос агентам** несёт всё это: «…the scheduled check "stock is known" (GET …/api/inventory/1) failed 2 times in a row. Last failure: expected status 2xx, got 500. The app recorded the last failing request as trace …: open it…». Если ответа не было вовсе — про трейс не говорим («No answer came back, so there is no trace…»).
- **Коллектор** забирает такие аномалии тем же таймером, что и детектор: событие в `/api/chat/events`, затем расследование в очереди. Работает и без детектора в опциях; в CLI `OBSERVE_DETECTOR=off` отключает и эту реакцию.
- **Чат:** карточка «Check failing · "stock is known" failed 2 times in a row» с адресом и причиной.
- Баннер: `checks  observe.checks.ts: 4 checks against http://localhost:3066 → agents investigate one that fails 2 times in a row`.
- `next-observer` 0.3.24.

### Как тестировали

- 12 новых тестов (всего 501): правило (серии запусков вида `..x.xx`), пороги, окно доли, пауза между сообщениями, разные проверки не мешают друг другу; текст вопроса в трёх случаях; коллектор — событие и расследование, с детектором и без; CLI сквозной — настоящий HTTP-сервер отвечает 503, через ~13 с в потоке событий аномалия и отчёт, а с `OBSERVE_DETECTOR=off` — нет.
- **Мутации: 28, все пойманы.**
- **Настоящий магазин**, tarball, 75 с: склад `xxx.xx.....x.xx` → аномалия `critical` «2 подряд» с `traceId`; mock-агенты прошли все три специалиста. Каталог (один медленный первый запуск), главная и «отказ на плохое количество» — без аномалий. Карточка в чате проверена в браузере.

### Что узнали

- Одна аномалия за 75 с при пяти сериях отказов — пауза 5 минут работает; без неё чат был бы завален.
- На воркшопе проверка склада сработает сама за первые секунды (30% отказов → «два подряд» случается быстро) — хороший мост от «проверок» к «AI-агентам» без ручного запуска нагрузки.
- Панели Checks в UI всё ещё нет: историю видно только в `/api/checks`. Запросы проверок по-прежнему считаются в Overview.

---

## Шаг 65. Страница Checks

**Чтобы** проверки было видно глазами: что проверяется, что ответило, как давно падает — и куда нажать, чтобы разобраться.

### Делаем

- **Пункт меню Checks** (между Errors и Traces), страница `/checks`, обновляется раз в 2 с.
- **Карточка на проверку**, худшие сверху:
  - состояние: `failing` (красный, два отказа подряд), `unreliable` (янтарный, три из десяти последних), `passing`, `waiting` — **те же пороги, что у правила, отправляющего AI-агентов** (тест сверяет их с `CheckWatch`);
  - метод и адрес, ожидание словами («status 200 · within 300 ms», «any 2xx · contains "Porto Shop"»), период;
  - последний ответ («200 · 121 ms · 1s ago») или причина отказа красным;
  - **полоска: столбик на запуск** — высота = время, красный = отказ; «16 of 21 runs passed», «N in a row»;
  - ссылка на **трейс последнего упавшего запроса** (если ответ был) и кнопка **Investigate** — вопрос AI-агентам с именем проверки, причиной и трейсом.
- Пустое состояние объясняет, что положить в `observe.checks.ts`, с примером.
- Типы результата вынесены в `src/checks/types.ts` — UI импортирует их без кода Node.
- `next-observer` 0.3.25; скриншот `docs/screenshots/checks.png` в README.

### Как тестировали

- 23 теста на слова и состояния страницы (всего 524, после трёх кругов ревью — 546): состояния по сериям запусков, согласие с правилом аномалий, сортировка, ожидание и период словами, выбор трейса, вопрос для Investigate (подряд / доля / нет ответа / всё хорошо).
- Мутации: 20, одна выжила — добавочная сортировка по номеру оказалась лишней (`sort` стабилен), убрана.
- **Настоящий магазин**, tarball, браузер: 4 карточки; склад — `unreliable`, «16 of 21 runs passed», причина красным; ссылка открывает трейс `GET /api/products` (cold start, 382 ms) — тот самый медленный первый запуск каталога; Investigate уводит в чат и задаёт вопрос.

### Ревью (хук не успел — запущено отдельно на PR №63)

Десять замечаний, все исправлены:

- **«N s ago» замирало** между запусками (страница не перерисовывалась, пока данные те же) и зависело от часов браузера. Теперь возраст тикает каждую секунду и считается от часов обзервера (`nowMs` в ответе API).
- **«All passing» при проверках, которые ещё не запускались** или только что упали один раз. Теперь строка честная: «4 waiting for their first run — of 4», «1 failed its last run — of 2», «1 failing · 1 unreliable — of 4. The AI agents look into…».
- **Таймаут считался «трейса нет»** — а запрос до приложения дошёл, и именно его трейс нужнее всего. В результате появился признак `unreachable` (соединение не состоялось); только тогда трейса нет.
- Ссылка на трейс и вопрос для Investigate брали разные запуски — теперь оба говорят о последнем отказе в окне правила; старый отказ вместо текущего не подсовывается.
- Вопрос считал отказы по всей истории (50), а значок — по десяти последним; теперь одинаково.
- Страница обещала расследование всегда. Теперь `GET /api/checks` отдаёт `investigates` и `rule`; без детектора или чата написано, что никого не отправят.
- Пороги были скопированы в UI — теперь одна константа `CHECK_RULE` для правила и для страницы.
- Типы и **текст вопроса** больше не дублируются: `src/checks/words.ts` — один текст и для аномалии, и для кнопки (тест сравнивает их на четырёх сериях).
- Округления: «every 60 min» → «every 1 h», «2 min ago» для 90 с → «1 min ago», появились дни.

Тестов стало 538; 32 мутации на правки — три выжили, на две дописаны тесты, третья неотличима при значениях по умолчанию (передача порогов из CLI; сам проброс покрыт тестом коллектора). В браузере: до первого запуска «4 waiting for their first run», возраст идёт «3s → 4s → 5s → 1s».

### Второй круг ревью (на сами исправления)

Ещё десять замечаний, все исправлены:

- **Про трейс нельзя утверждать то, чего не знаем.** Теперь три случая: пришёл статус — трейс есть; соединение не состоялось (`ECONNREFUSED`, `ENOTFOUND`, нет маршрута…) — трейса быть не может; **ответа нет** (таймаут, обрыв) — неизвестно: «If the request arrived, it is trace X: try to open it… If there is no such trace, the request never arrived or the app is stuck».
- Зелёная карточка после одного сбоя соединения оставалась без ссылки на девять запусков — теперь показывает трейс последнего запуска.
- Investigate на зелёной проверке со старым сбоем спрашивал про «сервис не получает трафик» — теперь «is passing now, but failed 1 of its last 5 runs (last: …)».
- Возраст считается от момента ответа, а не отправки (таймаут 10 с не появляется сразу как «10s ago»).
- Тикающий возраст вынесен в маленький компонент — раз в секунду перерисовывается текст, а не вся страница.
- «every 59.96 s» → «every 1 min»; дробные секунды не округляются до целых.
- Первая буква вопроса делается заглавной без привязки к слову «the».
- `CheckWatchOptions` расширяет `CheckRule`, у `CheckWatch` есть `rule` — пороги не перечисляются трижды.

Тестов стало 544; 19 мутаций — одна выжила и оказалась лишним условием (убрано).

**Третий круг** (хук опять не успел): шесть замечаний, все исправлены. Ошибки TLS и `ETIMEDOUT` — тоже «запрос не отправлен»; обрыв соединения посреди тела сохраняет статус (`the body broke off: …`); зелёная проверка со старым отказом, у которого есть трейс, по-прежнему отправляет агентов к этому трейсу; янтарной карточке с отказами соединения не подставляется трейс здорового запроса. Тестов 546, 9 мутаций пойманы.

**«Приложение упало» в браузере:** обзервер и магазин запущены отдельно, магазин остановлен. Через три запуска все четыре карточки `failing`, «request failed: ECONNREFUSED», ссылки на трейс нет («no trace — the request reached nobody»), строка «4 failing — of 4. The AI agents look into…». В чат ушли **четыре** аномалии — по одной на проверку.

### Что узнали

- Упавший запуск часто самый быстрый (мгновенный 500) — на полоске он был точкой. У отказов минимальная высота больше.
- Карточка может быть `passing` при «11 of 14 runs passed»: три отказа уже вышли из окна десяти последних. Это честно повторяет правило, но на воркшопе стоит проговорить.

---

## Шаг 66. Приложение упало — одна аномалия, а не по одной на проверку

**Чтобы** падение приложения не ставило в очередь четыре одинаковых расследования (замечено в шаге 65).

### Делаем

- `CheckWatch` помнит, какие проверки в последнем запуске **не получили соединения** и с каким адресом.
- Первая такая проверка, дошедшая до правила, даёт аномалию; **остальные с тем же адресом молчат** на время паузы (5 минут) — в том числе проверки с другим периодом, которые дойдут до правила позже.
- В аномалии — список остальных: `alsoUnreachable` и `origin`. Вопрос агентам дополняется: «3 other checks get no connection either (…): http://localhost:3070 looks down as a whole, not one route». Карточка в чате: «App unreachable · 4 checks get no connection to …».
- Отказы **с ответом** (500, медленно) по-прежнему каждый сам по себе — это разные проблемы. Другой адрес — отдельная история.
- `next-observer` 0.3.26.

### Как тестировали

- 8 новых тестов (всего 554, после трёх кругов ревью — 564): одна аномалия и список остальных; пауза и повтор после неё; отказы с ответом не склеиваются; другой адрес отдельно; одиночная проверка — как раньше; вернувшаяся проверка выпадает из списка; проверка с ответом не получает чужой список.
- **Тест нашёл ошибку в первом варианте:** «молчащая» проверка всё равно ставила себе личную паузу — и когда приложение поднималось, а она начинала отдавать 500, об этом пять минут никто бы не узнал. Исправлено: личная пауза ставится только когда аномалия действительно ушла.
- Мутации: 13 + 1, одна равнозначная (пустой список не передаётся), остальные пойманы.
- **Настоящий магазин**, обзервер и магазин отдельно, магазин остановлен: через 22 с в потоке событий **одна** аномалия (было четыре) с тремя соседями в списке; у всех четырёх проверок по 5 отказов подряд.

### Ревью (хук не успел — два круга отдельно на PR №64) и чем кончилось

Первый круг — семь замечаний; я начал закрывать их заплатками (серии отказов по видам, раздельные паузы, снятие паузы по ответу), повторный прогон на магазине добавил ещё два случая. **Второй круг нашёл восемь новых краевых случаев в самих заплатках** — признак, что правило стало слишком сложным. Вернулся к простому:

- **один счётчик отказов подряд** — тот же, что у раннера и на странице Checks (любой отказ — отказ);
- **одна пауза на проверку и одна на адрес**, 5 минут, что бы ни происходило: после аномалии проверка молчит, а если соединения не было — молчит и адрес;
- проверки, промолчавшие из-за паузы адреса, тоже получают свою паузу: они часть уже названного падения, и первый медленный ответ после рестарта («5 отказов подряд») не становится отдельной аномалией;
- подпись «App unreachable» и список соседей — только когда сама проверка без соединения **дважды подряд**; соседи — проверки, чей последний запуск не получил соединения;
- Investigate называет соседей так же, как аномалия (тест сравнивает тексты).

Что это значит на практике (и записано в README): **второе падение в течение 5 минут после первого отдельно не объявляется** — в чате уже есть аномалия об этом адресе; новая проблема той же проверки после подъёма (например, 500) будет названа через 5 минут. Проще объяснить, чем правило с шестью исключениями.

**Прогон на магазине (упал → поднялся → упал за 85 с):** одна аномалия на всё — первое падение с тремя соседями; подъём и второе падение в пределах паузы молчат. Тестов 562, 17 мутаций пойманы.

**Третий круг** (на упрощённый вариант): восемь замечаний, шесть исправлены. Главное — предупреждение «3 из 10», в которое попал один отказ соединения, ставило паузу на адрес и могло заглушить само падение: пауза адреса теперь ставится только аномалией о падении. Ещё: имена соседей по алфавиту (совпадают с кнопкой Investigate при любом порядке), скачок часов назад не продлевает паузу, `URL.canParse` заменён (в старых браузерах его нет), паузы адресов в отдельной карте, адрес запроса — обязательный аргумент. Тестов 564, 7 мутаций пойманы.

**Ограничение:** проверка с длинным периодом, ещё не успевшая упасть к моменту сообщения, в список соседей не попадёт и об этом падении промолчит. Правило соседства написано в двух местах (правило и кнопка) — сведено тестом на одинаковый текст, не общим кодом.

### Что узнали

- **Когда ревью находит ошибки в исправлениях ошибок — упрощать, а не латать.** Два круга заплаток дали восемь новых случаев; простое правило — ноль.
- Склейка по адресу, а не по времени, проще и надёжнее: проверки с разными периодами доходят до правила в разные моменты.

---

## Шаг 67. Магазин: проверки по расписанию в блоке 4

**Чтобы** участники в блоке 4 увидели «последний рубеж» на своём приложении: регрессию ловит проверка, без трафика и без вопроса в чате.

### Делаем

- **`observe.checks.ts` в теге `block-4-agents`** (новый коммит поверх решения с агентом), пять проверок каждые 10 с:
  - `home page shows the shop` — в ответе есть «Porto Shop»;
  - `catalog answers` — 200 за секунду;
  - `checkout takes under a second` — **та самая регрессия v2**;
  - `checkout refuses 99 items` — инвариант: API обязан ответить 400;
  - `stock is known` — склад (30% отказов).
- **PR магазина №10** (master): README — «APM-агент / AI-агенты», строка блока 4 и абзац про проверки; скрипт `observer` и `doctor` требуют `next-observer@^0.3.26`.

### Как тестировали

- Чистый клон на теге, опубликованный `next-observer` 0.3.26, магазин отдельно (`dev.mjs v1`, затем `v2`):
  - **v1:** все пять проходят (склад — один отказ из четырёх), аномалий нет;
  - **v2:** `checkout takes under a second` — `xxxx`, «took 2545 ms, limit 1000 ms» → аномалия `critical`; вторая — про склад (два отказа подряд).
- `npm run doctor` с новым диапазоном — «All set».

### Что узнали

- Диапазон `@^0.3` вместе с `--prefer-offline` — ловушка: у участника, скачавшего обзервер до выхода проверок, `npx` возьмёт старую копию из кэша и молча проигнорирует `observe.checks.ts`. Диапазон с номером патча (`^0.3.26`) заставляет взять новую.
- То же касается скрипта `observe`, который пишет `init`: он ставит `^0.3` (по версии самого обзервера). В бэклог.
- Первая попытка взять 0.3.26 упала с «No matching version» — пакет появился в реестре через 30 с после команды. Не ошибка, а гонка с публикацией.

---

## Шаг 68. План воркшопа переписан под лесенку

**Чтобы** план соответствовал тому, что решили: начинать с простого (ошибки JavaScript, API, состояние), потом «девопсовские» баги, в конце — проверки по расписанию и AI-агенты.

### Делаем

- `WORKSHOP_PLAN.md`, верх переписан:
  - **слова** в шапке: APM-агент, AI-агенты, обзервер;
  - **тайминг** с новым блоком 2a «баги фронтенда» (30 мин); теория 30 → 25, инструментация 35 → 20. Сумма — 210 минут (прежняя таблица давала 200);
  - **таблица «Лесенка»** — 11 ступеней от «не работает кнопка» до «данные врут»: что ломается, где в магазине, что видит пользователь, что показывает обзервер, в каком блоке;
  - **как вести блок 2a** по минутам; слайд «ревью нашло пять багов из шести»; мостик к проверкам («кто сообщит в три часа ночи?»); границы проверок;
  - **история блоков 0–2:** открываем простой болью (кнопка в чужом браузере), инцидент F — на финал.
- Раздел про репозиторий — актуальные теги, две «выкатки», `doctor`. У исторических разделов — пометка, что статус в журнале.

### Что узнали

- **Живого демо инцидента F нет**: в `PROD_DEMO.md` и в демо-данных его нет, есть только аномалия `data_integrity` в детекторе. В плане он помечен как рассказ на слайдах.
- Блок 2a опирается на «Copy prompt» → Claude Code / Codex у участников. У кого CLI нет — чинят руками; три рекомендованных бага — по одной-две строки.

---

## Шаг 69. Диапазон версии в скрипте `observe` — решили не менять

**Чтобы** закрыть ловушку из шага 67: `npx --prefer-offline next-observer@^0.3` устраивает любая 0.3.x из кэша npm, в том числе старая, без проверок по расписанию.

### Что пробовали

`init` писал в скрипт `^<версия обзервера, выполнившего init>` (например `^0.3.27`). Тест, мутация и прогон tarball на чистом клоне магазина прошли.

### Почему отменили

AI-ревью в pre-commit заблокировало коммит, и по делу. С `--prefer-offline` npm не обновляет устаревшие метаданные пакета: если в кэше участника они старше 0.3.27, команда не возьмёт старую версию, а **упадёт** с «No matching version found» (это уже случалось — шаг 56). Было «молча старый обзервер, не хватает одной возможности», стало бы «`npm run observe` не запускается, и без сети это не починить». На воркшопе с плохим Wi-Fi второе хуже первого. У установки в `init` есть повтор без флага, у скрипта в `package.json` — нет.

Код откачен, версия осталась 0.3.26, публиковать нечего.

### Что вместо этого

- Защита — `npm run doctor` в магазине: он идёт в сеть за `next-observer@^0.3.26`, обновляя метаданные в кэше; после него `^0.3` из скрипта `observe` разрешается в свежую версию.
- Риск остаётся у тех, кто запускал `doctor` давно, до очередного релиза: получат старый обзервер, но работающий. В письме участникам — «запустите `npm run doctor` накануне».

### Заодно

PR магазина №10 смержен, **теги блоков пересобраны на новом master** (`block-2-start` 7cd36a5, `block-2-init` b78b00a, `block-3-instrumentation` cb3575f, `block-4-agents` 5a4906d). От прежних отличаются только README, `package.json` и `doctor.mjs`; состояние блока 4 собирается (`next build`).

### Что узнали

- «Точная минимальная версия» и «работать без сети» тянут в разные стороны; выбирать надо по тому, какой отказ хуже для зала.
- Второй раз за два дня ревью в хуке остановило правку, которая выглядела очевидной.

---

## Шаг 70. Инцидент F вживую: «быстро, без ошибок — и чужие данные»

**Чтобы** финальную ступень лесенки можно было показать, а не пересказать: случай, где статус и время ответа молчат.

### Делаем

**Магазин, новый тег `block-5-incident-f`** (поверх блока 4), «выкатка» v3:

- `lib/pool.ts` — «соединение» с базой: запросы пишутся подряд, ответ отдаётся самому старому ожидающему. Напрямую ответы приходят по порядку — всё верно. В v3 между магазином и базой «пулер в transaction-режиме»: ответы приходят по мере готовности, и при одновременных запросах запрос получает чужую строку. Тридцать строк, та же механика, что в настоящем инциденте.
- `lib/db.ts` — `getProductById` после ответа записывает событие `integrity_check` (`ok`, `expected`, `actual`): «я получил тот id, что просил?».
- `npm run dev:v3`; платёж в v3 снова быстрый («починили v2»); нагрузка дополнительно запрашивает отдельные товары, чтобы пересекались разные запросы.
- В `observe.checks.ts` — «product 1 is the mug».

**Обзервер 0.3.27, страница трейса:**

- плашка «Wrong data · fast and without an error, so neither the status nor the duration shows it» со списком: спан, что просили, что пришло;
- метка `wrong data` на строке waterfall; такой спан открыт по умолчанию;
- у события спана теперь видны атрибуты (раньше — только имя; у исключения по-прежнему сообщение).

**План воркшопа:** ступень 7 — живое демо, сценарий финала блока 5 по шагам.

### Как тестировали

- Тег, опубликованный обзервер 0.3.26, нагрузка 30 с:
  - **v1** — аномалий `data_integrity` нет;
  - **v3** — Overview зелёный (ошибки только у склада, checkout p95 450 мс), аномалия `data_integrity`, critical: «asked for "1", got back "5"» с трейсом.
- Tarball 0.3.27, браузер: на трейсе плашка с двумя строками, две метки, выбран `getProductById`, в событии `ok: false · expected: 1 · actual: 3`. Карточка в чате — «Wrong data · 3 responses to 3 requests came back wrong in 10s».
- Тесты: `wrongData()` — 2 новых (всего 566), согласие с детектором в том, что считать проваленной проверкой; мутации пойманы. Состояние тега собирается (`next build`).
- AI-ревью в хуке пропустило коммит с намеренной ошибкой: она за флагом версии и честно описана в комментарии как воссозданный инцидент.

### Что узнали

- **Проверка снаружи этого не ловит**: «product 1 is the mug» за прогон не упала ни разу — одиночный запрос не попадает в путаницу. Ловит только проверка изнутри, на каждом запросе. Это часть рассказа.
- **И руками тоже**: я написал в сценарии «откройте `/product/1` — иногда это не кружка» и только потом проверил. За 40 открытий под обычной нагрузкой (3 запроса/с) — ни разу; под `RPS=12` — ни разу; под `RPS=30` — 2 из 40. Шаг из сценария убран: показывать в браузере не обещаем, а редкость сама становится аргументом.
- До правки страница трейса показывала такой трейс как совершенно обычный — событие было видно только именем, после клика по нужному спану. Данные были, показать их было нечем: тот же урок, что в `APM_FINDINGS.md` про детектор.
- С mock-моделью расследование аномалии проходит; с настоящей моделью на этом сценарии не проверял.

---

## Шаг 71. Слайды воркшопа — первая версия

**Чтобы** у воркшопа была колода по новому плану, на движке, который дал автор.

### Делаем

- Движок — графовая презентация из `PORTO_HUB_2026/presentation` (карточки на одном холсте, «камера», развилки, заметки ведущего, передача зала живому приложению). В той папке лежит другая колода и нет git, поэтому она **не тронута**: движок скопирован в `observer/workshop-slides`.
- Вся колода — `src/deck/deck.ts`: **38 шагов, четыре ряда** по частям воркшопа:
  1. вступление и теория: боль «кнопка в чужом браузере» → спан → OTel → два пакета → паттерн self-debug → подключение;
  2. лесенка: «попользуйтесь магазином» → Errors → **развилка на шесть багов** (клавиши 1–6) → «почините два-три» → «ревью нашло пять из шести» → мостик к инструментации;
  3. `'use observe'`, N+1, AI-агенты, свой агент, выкатка v2, два кейса из подготовки, проверки по расписанию;
  4. демо, шесть починок инцидента F, «быстро, без ошибки, чужие данные», одна строка проверки, выводы, ссылки. Последний шаг передаёт зал живому обзерверу.
- Слайды на английском, заметки ведущего (клавиша N) на русском, каждая начинается с минут на карточку.
- Скриншоты обрезаны широкой полосой — целиком внутри карточки они нечитаемы.

### Как тестировали

- В браузере: проход стрелкой через все 38 шагов и шесть веток до последнего; обзор (O) вмещает все четыре ряда; слайды с кодом и скриншотами просмотрены.
- `npm run pack` → `dist-deck/`, открывается с простого файлового сервера, картинки грузятся. Двойным кликом (file://) не проверял.
- `tsc`, тест движка, линт колоды — чисто. Линт остального движка выдаёт 736 ошибок форматирования — они были до меня.

### Что узнали

- Переход по `#step=` в dev-режиме движка не работает (шаг сбрасывается на первый) — к слайду прыгаем через обзор.
- Конфиг движка требует порт 3000 — на воркшопе его занимает магазин; колоду запускать на другом порту или из `dist-deck/`.
- В папке слайдов нет git: история правок не хранится, пока его не завести.

---

## Шаг 72. Расследование можно остановить

**Чтобы** расследование, которое идёт не туда или просто надоело ждать (минута через CLI-модель), можно было прервать. Замечание автора с первого живого прогона: «тормознуть нельзя».

### Делаем

- **Сигнал остановки проходит весь путь:** HTTP → обработчик чата → `runner.runAsync({ abortSignal })` в ADK → вызов модели. Модель за API бросает вызов на лету; CLI-модель (Kitana) сигнал не слышит — доделывает текущий вызов и останавливается на следующем шаге.
- **Ход заканчивается сразу**, не дожидаясь модели: событие `stopped`, найденное к этому моменту остаётся на странице, поздние шаги в законченный ход не попадают.
- **Свой вопрос** останавливается закрытием запроса (кнопка Stop или закрытая вкладка — отвечать некому). **Расследование, которое обзервер начал сам**, — `POST /api/chat/stop { turnId }`; стоящее в очереди не начнётся вовсе.
- Пока неотменяемый вызов не вернулся, разговор считается занятым (как после таймаута); интерфейс после остановки начинает следующий вопрос в новом разговоре.
- В чате кнопка **Stop** рядом с «working…», строка «stopped — what was found until then is above».
- `next-observer` 0.3.28.

### Как тестировали

- 9 новых тестов (всего 575, после трёх кругов ревью — 581): ход кончается за <200 мс событием `stopped` и после него ничего не приходит; запуск действительно сворачивается (считаем вызовы модели); уже отменённый сигнал не делает ни одного вызова; «глухая» модель держит разговор занятым; после остановки разговор освобождается; ушедший клиент отменяет расследование; `/api/chat/stop` — 404 на чужое, остановка идущего и стоящего в очереди (третье в очереди доходит до отчёта).
- Мутации: 10 + 2; одна выжившая оказалась лишней проверкой (ADK сам не делает вызов при отменённом сигнале) — убрана, на вторую дописан тест.
- **Настоящая модель** (Kitana → Claude CLI), tarball, демо-данные, браузер: свой вопрос остановлен на втором шаге за 48 мс, за следующие 6 с шагов не прибавилось, отчёта нет, поле ввода свободно; расследование по аномалии остановлено за 56 мс.

### Ревью (хук не успел — запущено отдельно на PR №69)

Восемь замечаний, семь исправлены, одно оставлено:

- **Остановка во время ожидания лимита модели терялась**: после паузы на 429 уходил новый, уже никому не нужный вызов. Обёртка модели проверяет сигнал перед каждой попыткой.
- **Остановка расследования из очереди была не видна** до его очереди (до 4 минут): теперь `stopped` рассылается сразу, один раз. Если останавливать нечего (ход кончился, обзервер перезапущен) — интерфейс сам помечает ход остановленным.
- **Таймаут теперь тоже отменяет запуск**, а не только сообщает о нём: один механизм отмены вместо двух.
- **Оборванный разговор не продолжается.** Его история может кончаться вызовом инструмента без результата — провайдер отверг бы следующий запрос. Обзервер отвечает «this conversation was cut short — ask again in a new chat»; интерфейс после остановки начинает новый разговор. Это изменило прежнее поведение после таймаута (раньше разговор освобождался, когда запуск доработает).
- Остановка больше не печатается в терминале как «model error».
- Комментарии к API.
- **Оставлено:** после остановки идущего расследования очередь сразу берёт следующее, хотя неотменяемая модель (CLI) ещё доделывает свой вызов — короткое время идут два вызова разом.

**Второй круг** (на правки): семь замечаний, все исправлены. Интерфейс начинает новый разговор после любого хода без отчёта (таймаут и обрыв связи тоже обрывают разговор на сервере); неудавшийся запрос остановки больше не помечает ход остановленным — только ответ «такого нет»; ожидание «retry in 50 s» прерывается остановкой сразу; список оборванных разговоров ограничен; после остановки не приходит запоздалая ошибка; убраны лишнее условие и отложенное освобождение разговора.

**Третий круг:** снова семь замечаний на маленький коммит — клиент *угадывал*, закрыт ли разговор. Переделано проще: **сервер сам помечает событие `closed`** (остановка, таймаут, «разговор оборван»), интерфейс только слушается; обычная ошибка модели разговор не закрывает. Ожидание лимита стало по-настоящему отменяемым (слушатель снимается, таймер не держит процесс); забытые оборванные разговоры удаляются вместе с историей; неудавшийся запрос остановки заканчивает ход с честным текстом «could not reach the observer…». Оставлено: после остановки следующий вопрос может стартовать, пока CLI-модель доделывает прежний вызов.

Тестов стало 581; 9 мутаций на правки пойманы. Повтор с настоящей моделью: остановка за 47 мс, следующий вопрос сразу отвечен в новом разговоре («inventory.check… 30.4% error rate»), расследование по аномалии остановлено.

### Что узнали

- Старый тест «объясняет занятый порт» один раз упал по таймауту, пока на машине одновременно работали обзервер автора, магазин и Claude CLI; в одиночку и при повторе проходит. Тесты с настоящими портами чувствительны к нагрузке.
- В чате по-прежнему нет списка расследований — следующий шаг.

---

## Шаг 73. Чат: список расследований

**Чтобы** к расследованию можно было вернуться. Замечание автора с первого живого прогона: «разные разговоры могут быть, но нет интерфейса, чтобы вернуться к списку».

### Делаем

- **Слева — список «Investigations»**, новые сверху: заголовок (вопрос или аномалия), вид (`question` / `warning` / `critical`), состояние (`investigating`, `report`, `stopped`, `failed`, `noted`), время. Справа — одно выбранное расследование целиком; раньше все шли одной длинной лентой.
- По умолчанию показано последнее; свой новый вопрос выбирается сам; аномалия, пришедшая сама, выбор не перехватывает — появляется в списке.
- **Состояние чата вынесено из страницы** (`lib/chat-store.ts`): уход на трейс и возврат больше не теряет заданные вопросы, поток событий обзервера открыт один раз на всё приложение.
- **«New chat» больше не стирает ленту**: следующий вопрос начнёт новый разговор, расследования остаются в списке.
- Логика ходов — чистые функции (`lib/chat-turns.ts`).
- `next-observer` 0.3.29.

### Как тестировали

- 18 тестов на логику (всего 599): аномалия начинает ход, события дополняют его, отчёт/ошибка/остановка заканчивают, законченный ход не оживает; состояния для списка; порядок; какой ход показан. Мутации: 9, семь пойманы, на восьмую дописан случай, девятая неотличима на практике (ход с отчётом не бывает «идущим»).
- Tarball, демо-данные, браузер: две аномалии и два вопроса — в списке четыре пункта; показан последний вопрос; клик по первому вопросу и по аномалии открывает их; переход на Traces и обратно — все четыре на месте; «New chat» список не трогает.

### Что узнали

- Вопросы живут в памяти вкладки: перезагрузка страницы их всё ещё стирает (аномалии обзервер присылает заново). Хранить их на стороне обзервера — отдельный шаг.

---

## Шаг 74. Публикация не должна зависеть от свободной машины

**Чтобы** `npm publish` не падал на тестах. Автор получил при публикации 0.3.29 два таймаута: «real without a Gemini key → Kitana» и «explains a busy port», оба «Test timed out in 5000ms».

### Причина

Не ошибка в коде. Оба теста первыми в своём процессе загружают тяжёлые модули (ADK и адаптеры моделей); в одиночку это 1–2 с, а на машине с нагрузкой 13 (обзервер с Claude CLI, магазин, два dev-сервера и 36 файлов тестов параллельно) — больше стандартных 5 с. Те же два теста по разу падали у меня в шаге 72 при такой же нагрузке; тогда я записал это как наблюдение и не починил.

### Делаем

- `vitest.config.ts` у `next-observer`: общий `testTimeout` 20 с. Тест, которому нужно больше, по-прежнему задаёт своё значение.
- В пакет файл не попадает (`npm pack --dry-run`). Версия не меняется: публикуется та же 0.3.29.

### Как тестировали

- 599 тестов проходят. Самые долгие без своего таймаута — 2,3 с при умеренной нагрузке.

### Что узнали

- Нестабильный тест, замеченный один раз, надо чинить сразу, а не записывать: в следующий раз он сорвал публикацию.

---

## Шаг 75. Инцидент F с настоящей моделью — и что пришлось доделать

**Чтобы** знать, что финал демо работает не только на заглушке: аномалия «неверные данные», расследование Claude через Kitana.

### Первая проверка — и две находки

**1. Демо могло не сработать.** На свободной машине за минуту нагрузки v3 — 233 проверки и **ни одного** чужого ответа (утром, при нагрузке на машину 13, их было 3–4 за 30 с). Запросы почти не пересекались, все шли 15–21 мс, и ни один не обгонял другой. В теге `block-5-incident-f` «за пулером» ответ теперь занимает 4–34 мс (в среднем столько же) — три прогона подряд дали 4, 6 и 6 чужих ответов за 20 с. Тег перемещён.

**2. Отчёт настоящей модели был честным, но слепым в двух местах.** Агент открыл трейс, увидел «asked for 2, got back 5», назвал `getProductById` в `lib/db.ts`, объяснил, почему метрики ошибок молчат. Но написал: «не регрессия выкатки — виден только v3», «неясно, продолжается ли: ни один инструмент не говорит, идёт ли проверка на каждом запросе», и вывел «закономерность» из двух пар значений.

### Делаем (`next-observer` 0.3.30)

- **`compare_versions` считает проверки приложения по версиям** за всю историю, а не за окно (предыдущая версия как раз перестала слать): `integrity: [{ operation, versions: [{ version, checked, failed }] }]`.
- **Карточка «Wrong data · getProductById»**: «v2 — 0 of 31, v3 — 11 of 191 answers were not the ones asked for». Одного неверного ответа достаточно для карточки.
- **`get_services`** отдаёт `versionLastSpanSecondsAgo`: список версий — это «все, что видели», и модель читала «v2, v3» как «обе работают».
- Инструкция `error_agent`: назвать версию, с которой проверки стали падать, и долю; пары «ожидали/получили» приводить как есть, не выводить закономерность из двух-трёх.

### Как тестировали

- 4 новых теста (всего 603, после ревью — 609): подсчёт по версиям в порядке выкатки и вне окна, фильтр по сервису, порядок, карточка. 8 мутаций пойманы.
- **Настоящая модель, сценарий v2 → v3**, tarball 0.3.30. Отчёт: «integrity checks on `getProductById` are **v2: 31 checked / 0 failed** vs **v3: 191 checked / 11 failed**, roughly 1 in 17, so v3 is where wrong data begins; v3 is simultaneously a big latency win (p95 2475.5ms → 454.8ms)». Карточка «Wrong data» в чате. Остальные расследования в очереди останавливал через `POST /api/chat/stop` — пригодился шаг 72.
- Правку `get_services` с настоящей моделью **не перепроверял** — в том же отчёте ещё стояло «both v2 and v3 are live»; исправление покрыто только тестом.

### Ревью (хук не успел — запущено отдельно на PR №72)

Десять замечаний; восемь исправлены, два оставлены осознанно:

- Карточка «Wrong data» появляется, только если неверные ответы есть **в последней версии** — исправленное в прошлом не выдаётся за сегодняшнюю улику.
- В «Copy prompt» карточка теперь попадает в раздел Measured (раньше молча терялась).
- Баннер регрессии больше не запускает подсчёт проверок при каждом опросе (`integrity: false`).
- Честные пометки: «старые спаны вытеснены — счётчики прежних версий неполные», «показаны 10 из N».
- Спаны без версии в подсчёт не идут; версия без времени последнего спана не выдаётся за свежую.
- Сортировка: сначала то, что падает сейчас.
- «nothing to compare» заменено на «no latency or error-rate comparison» — чтобы модель не отмахнулась от таблицы проверок.
- **Оставлено:** таблица проверок не фильтруется по названной операции — в настоящем прогоне агент спросил про «checkout», а проверка сидела в `getProductById`; фильтр спрятал бы находку. И: при повторном вызове в одном расследовании карточка остаётся с первыми цифрами.

Тестов 609; 7 мутаций на правки пойманы.

### Что узнали

- Проверка «на заглушке работает» ничего не говорила ни о стабильности самого бага, ни о том, хватает ли агенту инструментов. Оба пробела нашёл только настоящий прогон.
- Агенту мало увидеть факт — ему нужны знаменатель («сколько проверок всего») и ось версий. Это тот же урок, что в `APM_FINDINGS.md`: данные были в хранилище с самого начала, инструмент их не показывал.
- Модель по-прежнему достраивает объяснения («consistent with a caching or lookup change») — помечает как гипотезу, но на слайде про галлюцинации это пригодится.

---

## Шаг 76. Чат переживает перезагрузку страницы

**Чтобы** заданные вопросы не пропадали при перезагрузке: до сих пор они жили только в памяти вкладки (аномалии обзервер присылал заново, вопросы — нет).

### Делаем

- **Обзервер хранит историю чата** (`collector/chat-history.ts`): каждый ход — и вопрос, и собственное расследование — со всеми событиями. В памяти, как и трейсы; последние 100 ходов, до 500 событий на ход (длинное расследование теряет середину, но не отчёт).
- **`GET /api/chat/history`** → `{ seq, turns }`. Страница при открытии сначала берёт историю, потом подключается к потоку событий с номера `seq` — то, что уже пришло историей, не дублируется.
- Страница **называет свой ход** (`turnId` в `POST /api/chat`), чтобы его копия из истории узнавалась как тот же ход.
- Вопрос, восстановленный из истории, никогда не «идёт»: страница, которая его задала, ушла, а с ней и запрос, державший расследование (шаг 72). Собственное расследование обзервера может идти дальше.
- `next-observer` 0.3.31.

### Как тестировали

- 24 новых теста (всего 628): класс истории (границы, конец хода не теряется, дубликаты, копии наружу), эндпоинт (вопрос с ответами, свой и чужой `turnId`, упавший обработчик, ушедший клиент, собственные расследования, аномалия без агентов), восстановление на странице. 14 мутаций, на одну выжившую дописан тест.
- Tarball, демо-данные, браузер: два вопроса и две аномалии → **перезагрузка → те же четыре пункта**; восстановленный вопрос открывается с 11 шагами, 6 карточками и отчётом; вторая перезагрузка — без дублей; новый вопрос после перезагрузки отвечен.

### Что узнали

- Список расследований теперь общий для всех, кто открыл этот обзервер: на общем сервере коллеги видят вопросы друг друга. Для команды это скорее польза, но это изменение, а не только починка.
- Разговор после перезагрузки начинается новый: идентификатор сессии агентов страница не восстанавливает.

---

## Шаг 77. Хвост шага 75 проверен — и моя ошибка с оставленным прогоном

**Чтобы** закрыть последний непроверенный пункт: читает ли настоящая модель из `get_services`, что прежняя версия уже не работает.

### Проверка

Опубликованный `next-observer` 0.3.31, тег `block-5-incident-f`, сценарий v2 → v3, Claude через Kitana. В отчёте:

> integrity checks for `getProductById` went from v2 `checked: 131, failed: 0` to v3 `checked: 182, failed: 8`, and `workshop-ai-observability` is now running v3 only (last v3 span 1s ago, v2 silent for 176s), so this is new with v3 and not a mixed-version artifact.

До правки в том же месте стояло «both v2 and v3 are live». Карточка «Wrong data» с теми же цифрами. Хвост закрыт.

### Ошибка

После первого прогона я **не остановил** тестовый обзервер с настоящей моделью и магазин v3 и закончил ход. Они оставались запущенными около 28 часов по календарю. По журналу питания (`pmset -g log`) машина из них бодрствовала 4 ч 37 мин, ещё 45 минут набежало из 108 коротких фоновых пробуждений при закрытой крышке (Power Nap), остальные 22 ч 24 мин спала. Пока она не спала, проверки по расписанию падали (так задумано в v3), и каждая аномалия ставила в очередь настоящее расследование на подписке автора. 152 таймаута вызовов модели в логе — в основном вызовы, которые сон оборвал на середине; сколько из них успело уйти провайдеру, по логу не видно. В последних 100 ходах истории до отчёта дошли 11 расследований. Нужный отчёт к тому времени вытеснило из истории на 100 ходов, прогон пришлось повторить.

### Что узнали

- Прогон с настоящей моделью: запуск, чтение результата и остановка — **одной командой**, с `trap` на выход и строкой «left listening: 0» в конце.
- Это и довод к самому продукту: обзервер с включёнными AI-агентами, оставленный без присмотра рядом с неисправным приложением, расследует без конца. Пауза в 5 минут на проверку есть, общего потолка расследований в час — нет.

---

## Шаг 78. Бюджет расследований, которые обзервер начинает сам

**Чтобы** обзервер с `OBSERVE_AI=real`, оставленный без присмотра рядом с неисправным приложением, не расследовал без конца (шаг 77). План шагов 78–80 — `docs/AGENTS_PLAN.md`.

### Делаем

- **`OBSERVE_AUTO_INVESTIGATIONS`**: сколько расследований AI-агенты начинают сами за период — `5`, `5/30m`, `5/2h`; `0` — только по вопросу. По умолчанию **5 за 60 минут** (автор подтвердил). Непонятное значение — ошибка при старте. Строка `budget` в баннере.
- Скользящее окно (`collector/budget.ts`, чистый класс, часы снаружи): место освобождается через период после того расследования, которое его заняло. Часы, переведённые назад, места освобождают, а не держат.
- **Очередь короткая:** за идущим расследованием ждут не больше 2. Очередь проверяется до бюджета — аномалия, отвергнутая из-за очереди, бюджет не тратит.
- Сверх бюджета или очереди аномалия всё равно приходит в чат, но ход сразу заканчивается новым событием **`noted`** (`reason: budget | queue` и состояние бюджета). В списке — «noted», под аномалией — «not investigated: 5 of 5 … used in the last 60 min, next at 14:20 — ask in the chat to look into it».
- Вопросы людей в бюджет не входят.
- `GET /api/chat` отдаёт `budget`: лимит, период, сколько использовано, когда следующее, **разбивка по типам инцидентов** (`byType`) — для привязки агентов к типам позже.
- `next-observer` 0.3.32.

### Как тестировали

- Новые тесты: класс бюджета (окно, лимит 0, часы назад, разбор настройки), сервер (третья аномалия при бюджете 2 — `noted`, обработчик вызван дважды, история считает ход законченным; четвёртая при одной идущей и двух ждущих — `noted` с `queue`, бюджет использован 3), баннер и ошибка в CLI, текст и состояние хода в UI. Всего 637.
- 7 мутаций (без бюджета, бюджет до очереди, без потолка очереди, `noted` не заканчивает ход в истории и в UI, часы назад, «следующее» от последнего вместо первого) — все падают.
- Tarball в чистой папке, `OBSERVE_AI=mock`, `OBSERVE_AUTO_INVESTIGATIONS=1`, `e2e/traffic.mjs failing 20 slow 25`: ошибки расследованы с отчётом, задержка — `noted` (`budget`), `byType: { high_error_rate: 1 }`; в браузере пункт «noted» и строка с временем следующего. Обзервер остановлен по PID.

### Что узнали

- Расследование, остановленное в очереди, место в бюджете не возвращает — так проще, и при пяти в час это не мешает.
- Остальное из шага 78 по плану — счётчик «3 из 5» в шапке чата, кнопка Investigate у `noted` и пауза — следующим шагом (78b).

---

## План воркшопа переписан: сначала телеметрия по частям, обзервер в конце

**Чтобы** участники разобрали каждую часть телеметрии отдельно и руками — теория, транспорт OTLP, получение данных, инструментация, кейсы — и только потом получили обзервер как инструмент для отображения и работы с AI-агентами. Решение автора, 16–17 октября.

### Делаем

- `docs/WORKSHOP_PLAN.md`: новый тайминг (210 минут): пролог → теория → свой приёмник OTLP на порту 4318 и спан через `curl` → APM-агент руками, свой спан, `'use observe'` → шесть кейсов скриптами по файлу спанов → обзервер на том же порту (те же кейсы за секунды, проверки, свой AI-агент, бюджет) → инцидент F и прод → эпилог.
- Сквозная история «станция Porto-7»: юмористическая пародия на фантастику, герой — дежурный инженер Kevin. Персонажи, соответствие понятий, сквозные шутки и номер картинки у каждого блока. Картинки сгенерированы автором (OpenAI) по промптам из `workshop-slides/image-prompts.md`, лежат в `workshop-slides/public/Porto-7_assets/`.
- Лесенка багов: у каждого бага две колонки — как найти руками (блок 4) и где в обзервере (блок 5).
- Список подготовки: приёмник, `span.json`, скрипты кейсов в магазине, новые теги, `doctor`, README магазина, слайды, репетиция.

### Что узнали

- Простой приёмник подходит без настройки: `next-observe` по умолчанию шлёт OTLP/JSON (сервер — `OTLPHttpJsonTraceExporter`, браузер — `exporter-trace-otlp-http`) на `127.0.0.1:4318`. Браузерные спаны через прокси `/__observe` ещё надо проверить на простом приёмнике.
- Главный риск нового порядка — 80 минут блоков 2–4 без обзервера. Ответ — «для чего» в первые 5 минут через собственные клики и JSON на экране сразу после каждого понятия; проверить на репетиции с таймером.

---

## Подготовка: приёмник OTLP для блока 2 (магазин, PR №11)

**Чтобы** участники в блоке 2 сами приняли OTLP до появления обзервера.

### Делаем

- `tools/receiver.mjs` (`npm run receiver`): `POST /v1/traces`, OTLP/JSON, порт 4318 нарочно — в блоке 5 его занимает обзервер, приложение не меняется. Каждая пачка — строкой в `.telemetry/spans.ndjson` для скриптов блока 4.
- `tools/print-spans.mjs` — часть участника (одна дырка), `tools/solutions/print-spans.mjs` — решение (`--solution`); `tools/span.json` — для `curl`.
- Не падает от битого JSON или gzip (400), protobuf (415), оборванного соединения, ошибки в коде участника и ошибки диска; занятый порт — понятное сообщение. Пачка пишется в файл до печати: ошибка в `print-spans.mjs` не стоит участнику данных для блока 4.

### Как тестировали

- `curl` в обоих режимах; битый и правильный gzip; protobuf; второй приёмник на занятом порту; сломанный `print-spans.mjs` — обе пачки в файле, приёмник жив.
- Копия магазина на теге `block-3-instrumentation`, свой приёмник, браузер: серверные спаны, загрузка страницы, fetch и браузерные баги (гидратация, `null.push`, 204) через прокси `/__observe`. `npm run load` 30 с: 22 пачки, 464 КБ, ~50 МБ памяти. Процессы остановлены по PID, на портах ничего.

### Что узнали

- AI-ревью в хуке прошло в четыре круга: битый gzip ронял приёмник, не было обработчика занятого порта, обрыва соединения и ошибки записи. На третьем круге упростил: один `try/catch` на всю обработку пачки. При упрощении сам чуть не потерял данные участника (печать стояла до записи) — поймал тестом со сломанным `print-spans.mjs`.
- `dev:v1` / `dev:v2` без обзервера не запускаются — для кейса с регрессией в блоке 4 это надо поменять.

---

## Подготовка: скрипты кейсов для блока 4 (магазин, PR №12)

**Чтобы** участники в блоке 4 нашли каждый баг сами, по сырым спанам из своего приёмника, до появления обзервера.

### Делаем

- `npm run case <имя>` по `.telemetry/spans.ndjson`, каждый кейс — короткий файл, который читают: `browser-errors`, `checkout-400`, `request-loop`, `n-plus-one`, `regression [операция]`, `flaky`. Общее — `tools/cases/spans.mjs`: разворачивает пачки OTLP в плоский список спанов.
- Приёмник отвечает на `GET /health`, как обзервер, поэтому `dev:v1` / `dev:v2` запускаются с ним.

### Как тестировали

Копия магазина на теге `block-3-instrumentation` с проверкой количества внутри `placeOrder` (так будет в новом решении блока 3), свой приёмник, браузер по багам, по 30 с нагрузки на v1 и v2. Результаты:

| Кейс | Нашёл |
|---|---|
| browser-errors | гидратация, `null.push`, ошибка рендера в `<Details>`, 204 не JSON |
| checkout-400 | `order.rejected=quantity 20 > limit 10`; без атрибута — только `order.quantity=20` |
| request-loop | `GET /api/products` 42–55% |
| n-plus-one | `listProducts → getProductById ×5` в 110–167 трейсах |
| regression | `chargePayment` v1 p50 ≈ 230 мс → v2 ≈ 2030 мс; `getProductById` без изменений |
| flaky | `checkInventory` 15–38% |

Плюс: битая строка и спан с дробным временем пропускаются с предупреждением; приёмник и кейсы работают из любой папки. Процессы остановлены по PID.

### Что узнали

- На теге `block-3-instrumentation` причины 400 нет ни в одном спане: проверка стоит до `placeOrder`. Новое решение блока 3 должно её перенести — в списке подготовки.
- Хук AI-ревью трижды не ответил вовремя; два круга `/code-review` на PR. Второй круг искал крайние случаи — взял те, что влияют на воркшоп, упростив код (`Map.groupBy`, серверные спаны в кейсе 400); остальное оставлено сознательно и записано в PR.
- Финальный прогон поймал мою ошибку при упрощении (вырезал `percentile`) — без настоящего прогона она ушла бы в PR.

---

## Подготовка: README, doctor и теги магазина под новый порядок (PR магазина №13, №14)

**Чтобы** участник, отставший на любом блоке нового порядка, догонял одним `git checkout`, а `npm run doctor` проверял то, что нужно теперь.

### Делаем

- PR №13: скрипты кейсов попали в `master` — №12 был построен поверх №11 и после его мержа ушёл в ветку `receiver`, а не в `master` (урок в памяти: не строить PR поверх открытого PR или сразу переключать базу).
- PR №14: README под блоки 0 → 2 → 3 → 4 → 5; `doctor` проверяет новые теги и узнаёт на порту 4318 и обзервер, и приёмник; подсказок про `init` больше нет.
- Цепочка решений перенесена на `master` после №14: «Block 3: the APM agent» (файлы — ровно то, что генерирует `init`), решение блока 3 с `order.rejected` внутри `placeOrder`, свой Latency Agent, проверки, инцидент F.
- Теги: `block-0-start`, `block-3-instrumentation` (перенесён), `block-5-observer`, `block-6-incident-f`; старые удалены — с согласия автора.
- `PROD_DEMO.md`: ветка для деплоя — от `block-5-observer`.

### Как тестировали

- Чистый клон, каждый тег: `block-0-start` — приёмник и кейсы на месте, без `next-observe`; `block-3-instrumentation` — 400 с `order.rejected=quantity 20 > limit 10`, N+1 в кейсе; `block-5-observer` — обзервер грузит `observe.agents.ts` и 5 проверок, без нагрузки появляется аномалия `check_failed`; `block-6-incident-f` — `dev:v3` отдаёт страницы. Процессы остановлены по PID.
- Свежий клон с GitHub после пуша: `npm install`, `npm run doctor` → «All set».

### Что узнали

- Хук ревью не пропускал README с тегами, которых ещё нет, а теги должны были содержать этот README. Круг разорван без `--no-verify`: цепочка и теги сначала локально, README и `doctor` — PR, после мержа цепочка пересобрана и теги отправлены один раз.
- В слайдах две заметки ещё называют старые теги — поправить вместе с перестройкой слайдов.

---

## Подготовка: слайды под новый порядок и историю Porto-7

**Чтобы** колода шла за новым планом: телеметрия по частям и руками, обзервер в конце — и рассказывала это историей Kevin.

### Делаем

- `workshop-slides/src/deck/deck.ts` переписан: пять рядов, по ряду на часть — пролог и теория (блоки 0–1), OTLP и инструментация руками (2–3), кейсы по сырым спанам (4), обзервер и AI-агенты (5), инцидент F, прод и эпилог (6–7). 48 шагов; заметки ведущего — по-русски, с минутами из плана.
- Картинки истории — внутри карточек (`photo`), облегчённые копии в `public/porto7/` (1280 px, JPEG, ~400 КБ вместо 2,5 МБ; оригиналы не тронуты).
- Код на слайдах сверен с магазином: три файла APM-агента — ровно как на теге `block-3-instrumentation`, вывод кейсов — из настоящих прогонов, старых имён тегов не осталось.
- Высота поля (`WORLD.h` в `types.ts`) — под пять рядов.

### Как тестировали

- `tsc` и тесты колоды (8) проходят; `vite dev` на 3080 (порт был свободен), обзор: пять рядов, ничего не налезает; раскрытая карточка с картинкой и кодом читается. Сервер остановлен по PID.
- Копия прежней колоды — во временной папке сессии; папка слайдов не под git.

### Что узнали

- Счётчик кофе Kevin в углу слайда без доработки движка не сделать: у карточек нет общего слоя поверх. Пока — только в заметках.

---

## План воркшопа: пять частей и задания «Your turn»

**Чтобы** зал всегда видел, где он в истории, и делал маленькие куски руками до обзервера, а не слушал. Решения автора, 17 октября.

### Делаем

- Пять частей с заставками: **Theory** → **OpenTelemetry by hand** → **The observer** → **What arrives** → **AI**. Разбор шести багов переехал из «скриптов до обзервера» в обзервер (часть 4); до обзервера — один кейс скриптом (`checkout-400`, с дыркой) — продолжение собственного спана.
- В каждой части — задания «Your turn» с таймером на слайде, ожидаемым результатом и решением для отставших (13 заданий).
- `npm run users [секунды]` — покупатели в браузере на Playwright — в списке подготовки; вызывает браузерные баги, которые `npm run load` не вызывает.
- Теги магазина не переименованы: соответствие частям — в плане.

### Что узнали

- Порядок «всё скриптами, потом инструмент» давал 80 минут без обзервера и задания «прочитай готовый скрипт». Маленькие куски руками + один кейс скриптом сохраняют смысл (данные отдельно от инструмента) и возвращают темп.

---

## Подготовка: `npm run users`, кейс с дыркой (магазин, PR №15) и слайды по пяти частям

### Делаем

- Магазин: `npm run users [секунды]` — покупатели в установленном Chrome через `playwright-core` (без скачивания браузера): «save for later», «buy 20», отзывы, детали, поиск — вызывают браузерные баги, которых `npm run load` не вызывает. Кейс `checkout-400` с одной дыркой (`tools/cases/rejected.mjs`), решение — `--solution`. `doctor` проверяет Chrome. README — пять частей.
- Слайды: заставка в начале каждого ряда-части, название части в нижней строке (`Step.part` в движке), 14 карточек «Your turn» (жёлтая плашка с минутами + таймер), шесть багов — в обзервере (часть 4); на карточках с картинками только пункты — колонка текста у них узкая.

### Как тестировали

- Копия магазина на `block-3-instrumentation` + приёмник: 25 с `npm run users` дали все браузерные баги, отказы на 20 штук и цикл запросов; кейс без дырки ничего не находит и подсказывает, с решением — `order.rejected=quantity 20 > limit 10`. Магазин, пропавший посреди прогона: шаги падают с паузой, без холостого цикла.
- Слайды на 1920 × 1080: заставка, задание с таймером, нижняя строка с частью; `tsc` и тесты колоды проходят.
- В папке магазина у автора шёл свой `next dev` (порт 3001) — его не трогали, проверяли в отдельной копии.

### Что узнали

- Хук ревью трижды остановил `users.mjs` по делу: холостой цикл при перезапуске магазина, отсутствие предела шага, падение всего прогона из-за одного покупателя.
- Теги магазина надо пересобрать поверх PR №15.

---

## Прогон воркшопа «как слушатель» и шаг 81: обзервер перечитывает `observe.checks.*` и `observe.agents.*` на лету

**Чтобы** пройти воркшоп глазами участника и починить то, обо что он споткнётся.

### Прогон

Свежий клон магазина с GitHub, пять частей по слайдам, код — как написал бы участник по карточкам, `OBSERVE_AI=mock`. Сработало всё: приёмник с дыркой, `span.json` и дерево, APM-агент тремя файлами, свой `placeOrder` с причиной, `'use observe'`, кейс с дыркой, обзервер на том же порту, все баги в Errors / Overview / waterfall / баннере регрессии, детектор и AI-агенты сами, свой `latency_agent`. Находки:

1. Обзервер читал `observe.checks.*` и `observe.agents.*` только при старте: в частях 4–5 участник перезапускал его и терял всю историю трафика — свой агент не мог сравнить v1 и v2. → **шаг 81** (ниже).
2. На слайде с проверками не было `everySeconds: 10` — по умолчанию 60 с, аномалия через 2 минуты. → слайд.
3. На слайде «A span of your own» не было импорта `trace`, `span.end()` стоял после раннего `return` (спан всё равно дошёл, но по спецификации не обязан). → слайд: импорт и `try … finally`.
4. Приёмник после правки `print-spans.mjs` надо было перезапускать руками. → `node --watch` (PR магазина №17).
5. 12 с кликов — 842 строки в терминале. → в решении и подсказке пропускать спаны Next.js и загрузчика страницы; оставшийся поток при поиске — сам цикл запросов, хороший кейс для зала (заметка на слайде).

### Шаг 81. Делаем

- `next-observer` следит за корнем приложения (`fs.watch`, 300 мс после последнего события) и перечитывает `observe.checks.*` / `observe.agents.*` при создании, изменении, удалении — без перезапуска, история трафика остаётся.
- Проверки: новый `CheckRunner` вместо старого, `CheckWatch` общий на весь запуск (паузы не сбрасываются); collector читает проверки через объект, который следует за перезагрузками.
- AI-агенты: новый обработчик чата за стабильной обёрткой.
- Файл, который не загрузился, оставляет прежнее и пишет причину строкой лога. Перезагрузка, закончившаяся после остановки, ничего не запускает.
- При перезагрузке в URL импорта — время изменения файла (Node кэширует модули по URL); первая загрузка — без метки (vitest иначе не трансформирует `.ts`).
- `next-observer` 0.3.33.

### Как тестировали

- 3 новых теста (всего 640): файл проверок, созданный после старта, затем изменённый, — и спан, принятый до этого, на месте; битый файл оставляет прежние проверки с причиной; файл агентов после старта — новый специалист отвечает в чате. 4 мутации (без наблюдения, без метки в URL, проверки сбрасываются при ошибке, без подмены чата) — все падают.
- Tarball в чистой папке, настоящий Node: `observe.checks.ts` создан и изменён на ходу, `observe.agents.ts` создан (агент отвечает), затем сломан — прежние специалисты остались, строка с причиной.

---

## Теги магазина поверх PR №15–17 и проверка частей 4–5 без перезапуска

### Делаем

- `next-observer` 0.3.33 (шаг 81) опубликован автором.
- Цепочка решений перенесена на `master` магазина с дизайном Porto-7, `npm run users`, кейсом с дыркой и тихим приёмником; конфликт в `package.json` (скрипты `users` и `observe`) — оба оставлены. Теги `block-0-start`, `block-3-instrumentation`, `block-5-observer`, `block-6-incident-f` перенесены (force-push с согласия автора).

### Как тестировали

- Чистый клон, каждый тег: `npm ci` проходит, в каждом — дизайн, `npm run users`, кейс с дыркой, приёмник с `--watch`; APM-агент с `block-3`, проверки с `block-5`.
- Части 4–5 без перезапуска, на `block-3-instrumentation` и обзервере 0.3.33 (tarball — реестр ещё обрабатывал пакет): v1 и v2 с покупателями и нагрузкой → на ходу `observe.checks.ts` со слайда (`everySeconds: 10`) — аномалия через 22 с → на ходу `observe.agents.ts` — свой `latency_agent` выдал карточку регрессии v1 → v2: история обеих «выкаток» на месте.
- Свежий клон с GitHub: `npm run doctor` → «All set».

---

## Шаг 82: конфигурация AI-агентов принадлежит обзерверу — `next-observe/agents` убран из APM-агента

### Почему

- Обсуждали прод (сайт на Vercel, обзервер на дроплете): специалисты и проверки — это конфигурация обзервера, а не сайта. Цель — настройка в самом обзервере (вариант В), разделение на проекты — когда APM-агент начнёт слать ключ проекта; пока обзервер читает файлы из своей рабочей папки (вариант А: локально она совпадает с папкой сайта, на дроплете — своя).
- `next-observe/agents` противоречил этому: типы конфигурации обзервера жили в APM-агенте. Файл специалистов в папке обзервера на дроплете тянул бы за собой `next-observe`, а `defineSpecialist` там ничего не делал (`return spec`) — настоящая проверка всегда была в обзервере, плюс вторая копия `TOOL_NAMES` и тест на их совпадение.
- Перенести импорт в `next-observer/config` нельзя: локально обзервер запускается через npx и не стоит в сайте, `next build` упал бы на ненайденном модуле. Поэтому — как `observe.checks.ts`: обычные данные, тип прямо в файле, проверяет загрузчик обзервера.

### Делаем

- `next-observe` 0.4.0: удалены `src/agents.ts` и экспорт `./agents` (ломающее изменение — отсюда минорная версия; магазин на `^0.3.7` его не получит).
- `next-observer`: текст ошибки «export default an array of specialists { name, description, instruction, tools }», пример в README без импорта; удалён тест сверки `TOOL_NAMES` с APM-агентом.
- README обоих пакетов, `CLAUDE.md`.

### Как тестировали

- `next-observe`: typecheck, build (в `dist` нет agents), 102 теста; `next-observer`: typecheck, 640 тестов (загрузка специалистов уже проверялась на файлах без импорта).
- Мутация: старый текст ошибки в `cli.ts` → падает «fails with a clear message».
- E2E на tarball: копия магазина (`block-6-incident-f`) + `next-observe-0.4.0.tgz`. `tsc`: старый `observe.agents.ts` → `Cannot find module 'next-observe/agents'`, новый (данные) → без ошибок. `next-observer dev` из tarball (mock): баннер `observe.agents.ts: latency_agent (replaces built-in)`, проверки — 6.

### Что дальше

- Магазин: `observe.agents.ts` без импорта на тегах `block-5-observer` и `block-6-incident-f` (перенос тегов — с согласия автора); слайд со специалистом — без импорта.
- После публикации 0.4.0: магазин можно поднять на `^0.4`.

## Публикация шага 82 и счётчик слайдов

### Делаем

- `next-observer` 0.3.34 — чтобы текст ошибки и README без `next-observe/agents` из шага 82 попали в npm; `next-observe` 0.4.0 публикуется как есть.
- Слайды (`workshop-slides`, движок): счётчик показывал «54 / 59» — в `total` попадали пять веток с багами, которые стоят в массиве после последнего слайда. Новый `src/lib/step-number.ts`: считаются только шаги основной линии, ветка показывает номер шага, к которому возвращается («Errors»).
- Лог: запись шага 82 вставилась внутрь шага 34 (замена `## Дальше` как подстроки задела `### Дальше`) — перенесена на место.

### Как тестировали

- Слайды: 3 новых теста (основная линия, ветка, последний слайд колоды = total), мутация (считать все шаги) — все три падают. Chrome на сервере автора: «1 / 54» … «54 / 54» на `links`.

---

## Теги магазина на `next-observe` 0.4 и `observe.agents.ts` без импорта

### Делаем

- Опубликованы `next-observe` 0.4.0 и `next-observer` 0.3.34 (шаг 82).
- Магазин: цепочка от «Block 3: the APM agent» пересобрана — `next-observe ^0.4.0` (lock — 4 строки), решение блока 4 `observe.agents.ts` — обычные данные, как на слайде. Теги `block-3-instrumentation` (3d82b61), `block-5-observer` (ac96fc0), `block-6-incident-f` (ff0f597) перенесены (force-push сделал автор); `block-0-start` не тронут.

### Как тестировали

- Разница старых и новых тегов — только версия, lock и `observe.agents.ts`.
- Каждый новый коммит: `npm ci` (ставится 0.4.0), `tsc` без ошибок в `observe.*`. `block-5`: опубликованный `next-observer` 0.3.34 — 83 спана от магазина, баннер `latency_agent (replaces built-in)`, 5 проверок.
- Свежий клон с GitHub: на трёх тегах `^0.4.0`, импорта `next-observe/agents` нет.

---

## Шаг 83: четыре правки обзервера по итогам репетиции (`next-observer` 0.3.35)

### Почему

Репетиция «как участник» (протокол — `docs/REHEARSAL.md`) нашла в самом обзервере:
- **«New chat» визуально ничего не делал:** без выбранного разговора страница показывает последний — нажал, а экран тот же; с патрулём сверху ещё и всплывало самостоятельное расследование.
- **Карточка «v2 looks like a regression» исчезала** через 15 минут после последнего запроса к v2: `/api/regression` считал окно от «сейчас». Расширить окно нельзя — в сравнение попадают старые деплои (на демо-данных выходило v2 → v0 вместо v1 → v2).
- **Мок-модель пропускала `get_trace`** (обязательный `traceId`) — без ключа к модели специалист никогда не находил функцию, миссия 13 не показывала карточку `hotspot`.
- **Баннер при пустом `observe.agents.ts`** печатал «observe.agents.ts: ;».

### Делаем

- UI: `NEW_CHAT` — после «New chat» не показывается ни один разговор, видны подсказки и поле вопроса; список расследований на месте; следующий вопрос выбирается сам.
- `/api/regression`: то же окно, но отсчёт от последнего пришедшего спана (`createAgentQueries(storage, { now })`), а не от «сейчас».
- `MockLlm`: `traceId` для `get_trace` — самый медленный трейс из ответов этого хода (обычно `search_traces`); без такого ответа инструмент по-прежнему пропускается.
- Баннер: «no specialists of your own yet; built-in: …».

### Как тестировали

- 644 теста, typecheck, build. Новые тесты: `shownTurn(turns, NEW_CHAT)`; регрессия через полчаса тишины; мок открывает самый медленный трейс; расследование по магазину вызывает `get_trace` с настоящим id; баннер пустого файла. Мутация каждой правки роняет свой тест.
- E2E на tarball 0.3.35 в свежем клоне магазина (мок): баннер «no specialists of your own yet»; v1/v2 с нагрузкой → вопрос в чат → `latency_agent → get_trace {traceId}` и карточка `hotspot: chargePayment, lib/payment.ts`; в Chrome «New chat» → 0 разговоров, подсказки, 3 расследования в списке; новый вопрос показан.

---

## Дальше

- [x] Бюджет расследований, которые обзервер начинает сам (`OBSERVE_AUTO_INVESTIGATIONS`), шаг 78
- [ ] Шаг 78b: «использовано 3 из 5, следующее в 14:20» в шапке чата, кнопка Investigate у `noted`, пауза
- [ ] Шаг 79: счётчик токенов; шаг 80: страница Agents (`docs/AGENTS_PLAN.md`)
- [ ] Подготовка под пять частей (`WORKSHOP_PLAN.md`, «Подготовка»): кейс с дыркой, `npm run users`, README магазина, слайды с заставками и «Your turn», репетиция
- [ ] DevTools-хук (bippy) в `instrumentation-client.ts`: `actualDuration` всех компонентов в profiling-сборке.
- [ ] Связать `documentLoad` с серверным трейсом через `traceparent` в HTML.
- [x] `withObserve(nextConfig)`, шаг 5
- [x] `next-observe/server` и `next-observe/client`, шаг 6
- [x] `service.version` у браузерных спанов, шаг 45
- [x] Коллектор + хранилище + API запросов в пакете, шаг 7
- [x] `nxo dev` / `nxo collector`, шаг 8
- [x] UI трейсов: список + waterfall, шаг 9
- [x] Проверка ADK 2.x + Kitana (Claude CLI), шаг 10
- [x] Инструменты агентов поверх хранилища, шаг 11
- [x] Детектор: окно 30 с для правила по операции, шаг 36
- [x] После репетиции: шум npm от `next dev`, подписи браузерных трейсов, `git checkout -B workshop`, шапка UI, `nxo`; потеря браузерных спанов при уходе со страницы, шаг 37
- [x] Пометка холодного старта в UI, шаг 38
- [x] `next-observe` 0.3.1 и `next-observer` 0.3.2 опубликованы (шаг 38)
- [x] `next-observer` 0.3.3 опубликован; повторная репетиция, теги пересобраны на `next-observe` 0.3.1, шаг 39
- [x] Одна проблема — одно расследование (дедупликация аномалий между уровнями), шаг 40
- [x] Серверная пачка в dev — 1 с, шаг 41
- [x] UI: баннер «обзервер недоступен», шаг 41
- [x] Демо-данные: id как настоящие, шаг 45
- [x] `next-observe` 0.3.3 и `next-observer` 0.3.8 опубликованы, теги пересобраны (шаг 45)
- [x] `next-observe` 0.3.4 опубликован, теги магазина пересобраны (шаг 46)
- [x] `next-observer` 0.3.9 опубликован (тёмная тема, шаг 47)
- [x] `next-observer` 0.3.10 опубликован (дашборд и баннер регрессии, шаги 48–49)
- [x] Страница операции, шаг 50
- [x] `next-observer` 0.3.11 опубликован (страница операции, шаг 50)
- [x] `next-observer` 0.3.12 опубликован (трейс, шаг 51)
- [x] Трейс: собственное время, критический путь, сравнение с другими вызовами, шаг 51 (`next-observer` 0.3.12)
- [x] `get_trace`: собственное время по интервалам, как в UI, шаг 57
- [x] `next-observer` 0.3.18 опубликован (демо и собственное время, шаг 57)
- [x] README обоих пакетов: два пакета, APM-агент и AI-агенты, скриншоты, шаг 58
- [ ] Опубликовать `next-observer` 0.3.19 и `next-observe` 0.3.5 (README, шаг 58); после — пересобрать теги магазина.
- [x] README магазина (PR №10) и план воркшопа: те же термины, шаги 67–68
- [x] APM-агент: ошибки браузера, `console.error`, XHR, сетевые сбои, не-JSON ответы, шаг 59
- [x] `next-observe` 0.3.6 опубликован; PR магазина №8 смержен; теги пересобраны на 0.3.6 и проверены из чистого клона (10 октября)
- [x] Дефекты браузера в UI: страница, запрос по пути, метка источника, шаг 60
- [x] `next-observer` 0.3.21 опубликован (подписи дефектов, шаг 60)
- [x] Расхождение гидратации — отдельный вид дефекта, шаг 61
- [x] `next-observe` 0.3.7 и `next-observer` 0.3.22 опубликованы; теги магазина пересобраны на 0.3.7 и проверены из чистого клона (10 октября)
- [x] Магазин: шесть простых багов для первых уровней, шаг 62
- [x] PR магазина №9 смержен, теги блоков пересобраны поверх нового master и проверены из чистого клона (10 октября)
- [x] Проверки по расписанию: `observe.checks.ts`, раннер, `/api/checks`, шаг 63
- [x] Реакция на проверки: аномалия `check_failed` (два подряд / три из десяти), расследование, карточка в чате, шаг 64
- [x] `next-observer` 0.3.23 и 0.3.24 опубликованы (10 октября)
- [x] Страница Checks в UI, шаг 65
- [x] Приложение упало → одна аномалия со списком проверок, шаг 66
- [x] `next-observer` 0.3.25 и 0.3.26 опубликованы (11 октября)
- [ ] Запросы проверок убрать из Overview и страницы операции (пометка спанов при приёме).
- [x] `observe.checks.ts` в теге `block-4-agents` магазина, шаг 67
- [x] PR магазина №10 смержен, теги пересобраны на новом master (11 октября)
- [x] Диапазон в скрипте `observe`: решили не менять (шаг 69) — точная версия с `--prefer-offline` даёт тупик при устаревшем кэше
- [ ] Письмо участникам: `npm install` и `npm run doctor` накануне, не за неделю.
- [x] План воркшопа под лесенку, шаг 68
- [x] Инцидент F вживую: тег `block-5-incident-f`, плашка «Wrong data» на трейсе, шаг 70
- [x] `next-observer` 0.3.27 опубликован (11 октября)
- [x] Инцидент F с настоящей моделью; подсчёт проверок по версиям, шаг 75
- [x] `get_services` с настоящей моделью проверен: «running v3 only… v2 silent for 176s», шаг 77
- [ ] Потолок самостоятельных расследований (в час) — чтобы оставленный обзервер не расследовал без конца.
- [x] Слайды, первая версия: `observer/workshop-slides`, шаг 71
- [ ] Слайды: вычитка автором, язык заметок, git для папки; проверить `dist-deck` двойным кликом.
- [ ] Репетиция по новому плану, с таймером на блок 2a.
- [x] Остановка расследования (кнопка Stop, `POST /api/chat/stop`), шаг 72
- [x] Чат: список расследований, вопросы переживают уход со страницы, шаг 73
- [x] `next-observer` 0.3.29 опубликован (11 октября; 0.3.28 отдельно не выходила)
- [x] Чат переживает перезагрузку: история в обзервере, `GET /api/chat/history`, шаг 76
- [x] `next-observer` 0.3.31 опубликован (11 октября; 0.3.30 отдельно не выходила)
- [ ] `next-observe`: не-JSON ответ без `catch` даёт две карточки (`invalid JSON response` + `unhandled rejection`) — оставить одну.
- [ ] Блок 3: причина отказа валидации (400) в спане сервера.
- [ ] `next-observe`: страница (`url.path`) на всех спанах браузера — чтобы у упавшего запроса была страница.
- [ ] AI-агенты: `get_errors` группирует браузерные запросы по пути, а не по «GET».
- [ ] Проверки по расписанию (`observe.checks.ts`): производительность, доступность, инварианты — два шага, после правок магазина.
- [ ] Сервер: хук Next `onRequestError` — ошибки рендера серверных компонентов.
- [ ] Лесенка воркшопа «от простого к сложному»: ошибки JS → API → состояние → эксплуатация (план и магазин).
- [x] Страница Errors: дефекты, шаг 52
- [x] `next-observer` 0.3.13 опубликован (страница Errors, шаг 52)
- [x] Демо-данные: ошибка только в v2 (`sendReceiptEmail`), шаг 57
- [x] «Copy prompt» для coding-агента, шаг 53 — план дизайна (шаги 47–53) закрыт
- [x] `next-observer` 0.3.14 опубликован (Copy prompt, шаг 53)
- [ ] Стоимость по маршрутам из трейсов (`--monthly-usd`) — см. статус в `FEATURES.md`; до воркшопа, если останется время.
- [ ] После воркшопа: логи с привязкой к трейсу, метрики рантайма (`FEATURES.md`).
- [x] Повтор зависшего вызова модели, шаг 54
- [x] `next-observer` 0.3.15 опубликован (повтор зависшего вызова, шаг 54)
- [x] Gemini: работает с нашими инструментами, 429/5xx — повтор, 402/401/404 — объяснение, шаг 55
- [x] `next-observer` 0.3.16 опубликован (Gemini, шаг 55)
- [x] Воркшоп без Wi-Fi: doctor кэширует блоки, init ставит из кэша с повтором, шаг 56
- [x] `next-observer` 0.3.17 опубликован (init из кэша, шаг 56)
- [x] PR магазина №8 смержен, теги пересобраны (10 октября)
- [ ] `init`: ненулевой код выхода, когда `next-observe` установить не удалось.
- [ ] Чат: показывать «ждём лимит модели, N с» в шагах расследования (сейчас только в терминале).
- [ ] Kitana: учитывать `abortSignal` в `generateContentAsync` (убивать процесс CLI) — тогда брошенный вызов действительно прерывается.
- [x] `next-observe` 0.3.2 и `next-observer` 0.3.5 опубликованы, теги пересобраны (шаг 42)
- [x] `next-observer` 0.3.6 опубликован (шаг 43)
- [x] Пароль на UI/API/чат (`--ui-password`), шаг 43
- [x] `next-observer` 0.3.7 опубликован; инструкция к прод-демо `PROD_DEMO.md`, шаг 44
- [ ] Пробный прод-деплой по чек-листу `PROD_DEMO.md` (сервер, Gemini, Vercel, детектор).
- [x] `service.version` у браузерных спанов, шаг 45
- [ ] Перед воркшопом: после каждого выпуска `next-observe` пересобрать теги магазина.
- [x] `next-observe/agents`: оркестратор + 3 специалиста, `getModel()`, `OBSERVE_AI=mock|real`, шаг 12
- [ ] `OBSERVE_AI=record|replay` для демо без сети.
- [x] Kitana: английский протокол инструментов (0.1.10), шаг 15
- [x] `next-observe`: Kitana `^0.1.10` в dev и peer, шаг 15
- [x] Чат: `/api/chat` (поток NDJSON) + живые шаги + страница `/chat`, шаг 13
- [x] Карточки-доказательства в чате (код, не модель), шаг 14
- [x] Память диалога через сессии ADK, шаг 16
- [x] Живой `--demo`: трафик v2 каждые 2 с, детектор срабатывает сам, шаг 32
- [x] Детектор аномалий + проактивные расследования (SSE), шаг 17
- [x] «Это новое?»: история сообщения в `get_errors`, `compare_versions` агенту ошибок, шаг 42
- [ ] Демо-данные: сообщение об ошибке на корневых спанах (сейчас «(no message)»).
- [x] Инструкция: на вопрос «где время» открывать трейс, шаг 14
- [x] Стартовое приложение Porto Shop (локально, ветка `WOR-…`), шаг 18
- [x] Детектор: правило по каждой операции, шаг 19
- [x] Битые вызовы инструментов: Kitana 0.1.11 + защита в `next-observe`, шаг 19
- [x] Kitana 0.1.11 опубликована, в `next-observe` поднята (шаг 22); Porto Shop — вместе с переходом на `next-observe` из npm.
- [x] Карточки: не дублировать внутренние спаны Next (`executing api route …`), шаг 22
- [x] Обзервер — отдельный пакет `nxo` (`npx nxo dev`), в приложении только `next-observe`, шаг 23
- [x] `next-observe` 0.2.0 опубликован, 0.1.0 deprecated; `nxo` отклонён npm → `next-observer`, шаг 24
- [x] `next-observer` 0.1.0 и `next-observe` 0.2.1 опубликованы, 0.2.0 deprecated; Porto Shop без ADK, на GitHub (шаг 25)
- [ ] Kitana: обновить `@anthropic-ai/sdk` в `@kitana-sdk/core` (0.30.1).
- [x] Холодный старт не регрессия: `service.instance.id`, исключение из латентности и детектора, шаг 25
- [x] Карточки регрессий без шума: z-тест для доли ошибок, +50 мс к порогу латентности, шаг 30
- [x] `next-observer` 0.1.1 и `next-observe` 0.2.2 опубликованы, Porto Shop PR #1 (шаг 26)
- [x] `next-observe` готов к публикации (0.1.0), шаг 20
- [x] `next-observe` 0.1.0 опубликован, Porto Shop на нём (шаг 23)
- [x] Репозиторий `workshop-ai-observability` на GitHub (шаг 25)
- [x] Porto Shop: старт на `master`, решения — теги `block-3-instrumentation`, `block-4-agents`, шаг 33
- [x] Сервер: стандартные `OTEL_EXPORTER_OTLP_*` (URL, заголовки, протокол), шаг 26
- [x] Браузерный прокси: необязательный маршрут `next-observe/proxy` (адрес и заголовки при запуске), шаг 27
- [x] Несколько получателей трейсов (обзервер + OTel-бэкенд, `destinations`), шаг 28
- [x] Обзервер принимает OTLP protobuf и gzip, шаг 29
- [x] `next-observe` 0.3.0 и `next-observer` 0.2.0 опубликованы; Porto Shop на них (шаг 30)
- [x] `next-observer` 0.2.1 опубликован (шаг 31)
- [x] `compare_versions` после выхода предыдущей версии из окна, шаг 31
- [x] `next-observer` 0.2.2 опубликован (шаг 32)
- [x] `next-observer` 0.2.3 опубликован (шаг 33)
- [ ] UI: страница операций (p50/p95/p99, error rate) из `/api/operations`.
- [ ] Разобраться с зависанием `nxo` при остановке, если повторится (см. шаг 9).
- [ ] Хранилище `node:sqlite` (данные переживают перезапуск).
- [x] `npx next-observer init`: подключение одной командой, шаг 34
- [x] `next-observer` 0.3.0 опубликован; Porto Shop: старт без телеметрии, блок 2 — `init`, шаг 35
- [x] `npm run doctor` в Porto Shop, шаг 35
- [x] Свои специалисты проекта: `observe.agents.ts`, `defineSpecialist`, шаг 21
- [x] Фолбэк по имени сервиса в инструментах, шаг 21
- [ ] Porto Shop: пример `observe.agents.ts` для блока воркшопа «свой агент» (в ветке-решении, не в стартовой).
- [ ] Свои инструменты проекта (`defineTool`) — если специалистам участников не хватит шести встроенных.

---

## Статус на 9 октября 2026

**Сделано сегодня:**
- `next-observer` 0.3.20 опубликован: детектор аномалий `data_integrity` (zero-tolerance, без `minSamples`) для
  ответов, которые пришли быстро и без ошибки, но с неверными данными (инцидент F); `getTrace` отдаёт
  `integrityCheck` на конкретном спане независимо от статуса; `error_agent` и UI (`anomaly-view`) об этом знают.
  PR [#55](https://github.com/ataztech910/nextjs-observe/pull/55) смержен в `master`, пакет опубликован.
  Pre-commit review по дороге нашёл и мы закрыли 2 реальных бага: окно детектора держало только `kind: 'server'`
  спаны (событие на дочернем db.query-спане никогда бы не увиделось) и UI не знал новый тип аномалии (TS2366 +
  пустой заголовок в рантайме).
- `docs/APM_FINDINGS.md`: добавлен инцидент F целиком (настоящая причина: postgres.js + Supabase transaction-pooler
  путает ответы параллельных запросов) и раздел «Расширение обзервера» — честный ответ на вопрос «можем ли мы
  сделать кастомное событие и проверять, что пришло» для воркшопа.
- `docs/WORKSHOP_PLAN.md`: добавлен раздел «Сценарий блоков 1–2» — порядок подачи (боль → теория трейса/OTel →
  настройка → «данные нужно куда-то агрегировать, альтернативы Grafana/Dynatrace → берём next-observer, там уже
  локальный AI»).

**Открыто, не сделано (по приоритету):**
1. **Прогон демо на реальном проде по `PROD_DEMO.md`** (сервер, Gemini, Vercel, детектор) — ни разу не прогонялся целиком.
2. **`OBSERVE_AI=record|replay`** — страховка на случай отказа Wi-Fi/лимита модели на живом воркшопе; есть только `mock`/`real`.
3. **Слайды + репетиция** (неделя 6 по `WORKSHOP_PLAN.md`) — не начато.
4. **Block 5 с реальной историей predictionmarkets.exchange** — решено заменить/расширить прод-демо этим (а не только Porto Shop), но живой сценарий (флип pooler-mode, нагрузка в духе `db-pool-health.mjs`) ещё не собран.
5. Открытый PR [#8](https://github.com/ataztech910/workshop-ai-observability/pull/8) в магазине («doctor и офлайн») — не смержен.
6. Теги магазина (`block-2/3/4`) закреплены на `next-observe@0.3.4` в lockfile, опубликован уже `0.3.5` — нужно пересобрать.
7. Термины в README магазина и в `WORKSHOP_PLAN.md` не унифицированы (APM-агент vs AI-агенты).
8. По мелочи: `init` не возвращает ненулевой код при неудачной установке; чат не показывает «ждём лимит модели» в UI (только в терминале); Kitana не уважает `abortSignal`.

**Где искать:** `next-observer` живёт в `packages/next-observer` этого репозитория (`nextjs-observe`); Porto Shop — отдельный репозиторий `~/Desktop/branches/PORTO_HUB_2026/observer/workshop-ai-observability`.


---

## 11 ноября 2026 — performance T1: сохранность OTLP traces

**Чтобы** подготовить backend к экспериментам A–F, **делаем** первый отдельный шаг T1 в
`packages/next-observer/src/collector`. Сбор остаётся в Observe/приложениях, SPA не получает инструментирование.

**Изменено:**
- Добавлены типизированные поддерживаемые OTLP-поля рядом с прежней проекцией span: точные timestamps строками,
  links, resource/scope/schema, trace state/flags и dropped counts. Int64 вне safe integer не округляется в атрибутах;
  `otlp.schemaVersion = 1` сохраняет различие int64/bytes и вложенные значения.
- JSON/protobuf проходят общую ограниченную валидацию. Невалидный batch целиком получает 400 до записи;
  пустой корректный OTLP-request допустим. Ошибки кодируются как Status в формате запроса; JSON сохраняет `error`.
- MemoryStorage атомарно дедуплицирует traceId/spanId, включая вход детектора, пока span хранится.
  Старые адаптеры сохраняют контракт, новый `insertSpansOnce` необязателен.
- Trace detail API возвращает консервативные признаки eviction и отсутствующих родителей; это не доказательство
  получения всего trace. Неизвестные wire-поля не архивируются, disk capture/replay остаётся задачей T3.

**Проверено:** полный backend-прогон — 682 passed, 4 skipped (real-model e2e); typecheck backend/UI и production build
прошли. Mutation checks намеренно отключали links, дедупликацию и проверку end >= start: тесты обнаружили все три
регрессии; исходники восстановлены. Нужен был доступ к временным локальным HTTP-портам.

**Packed e2e:** `npm pack --ignore-scripts` после build → распаковка в `/private/tmp/observe-t1-*`;
`node e2e/otlp-traces.mjs <extracted-package> --serve` использовал upstream SDK/HTTP exporter и оба сериализатора.
Повторные JSON/protobuf exports оставили 2 spans и count=1 для hook. В браузере проверены built UI, вложенные
interaction/hook строки, выбор hook, attributes/event details и новые поля query API.
Зависимости для локального smoke подключались symlink к установленным node_modules; чистая установка из npm
и физические RN-устройства этим прогоном не проверяются. Публикация/commit/push не выполнялись.

**Дальше:** T2 — OTLP Metrics (Sum/Gauge/explicit Histogram); T3 — run partitions, фильтры и capture/replay.
После минимального приёма/сохранения подключаем экспериментальные приложения; новый UI расширяем на реальных данных.


---

## 11 ноября 2026 — performance T2: OTLP Metrics

**Чтобы** получать измерения A–F как настоящие metric points, **делаем** отдельный metric receiver/storage/query
в `next-observer`, поверх запушенного T1 (`0bf961e`, `step-performance-otlp-traces`). Ветка T2 —
`step-performance-otlp-metrics`, зависит от T1; master не менялся.

**Изменено:**
- `/v1/metrics`: JSON/protobuf/gzip для Sum (Counter/UpDownCounter), Gauge и explicit Histogram; точные int64,
  timestamps, resource/scope/schema, flags, metadata и exemplars. Неподдерживаемые ExponentialHistogram/Summary
  отклоняются с 400, включая пустые сообщения в protobuf. Ошибки кодируются в формате запроса.
- Общие bounded validation/protobuf-примитивы выделены из trace-модулей, новые зависимости не добавлены.
  Существующие trace/query/auth контракты сохранены.
- Независимый `MetricStorageAdapter` и MemoryMetricStorage: атомарная дедупликация, отказ при конфликте одного
  stream/interval, сохранение checkpoints/reset epochs/late arrivals без автоматического сложения cumulative.
  Клонируется batch целиком с сохранением shared resource/scope references; source hashes кешируются на batch.
- API `/api/performance/metrics`: сырые точки, фильтры name/service/time, пагинация с total/truncated/nextOffset,
  historyComplete после eviction; page ограничен также по bytes. Неподдерживаемые capability можно отключить.
- Histogram quantiles только для отдельной population: p50/p75/p90/p95/p99 с bucket bounds и approximate=true.
  Для unbounded/empty/no-recorded-value/aggregate-only данных не выдумываются точные значения.

**Проверено:** 731 passed, 4 skipped (real-model e2e); typecheck backend/UI и production build прошли.
Mutation checks: histogram count consistency, temporality, retry idempotence и quantile labeling — все обнаружены,
исходники восстановлены. Upstream JSON/protobuf fixtures плюс независимые wire fixtures проверяют signed int64,
exemplars, mixed packed/unpacked buckets и unsupported-type rejection. HTTP-тесты проверяют auth, gzip/limits,
atomicity, concurrency, conflict errors, pagination и disabled capability.

**Packed e2e:** `e2e/otlp-metrics.mjs <extracted-package> --serve` создаёт настоящий MeterProvider, Counter,
UpDownCounter, Gauge и Histogram, отправляет один snapshot обоими upstream serializers через gzip и проверяет
4 points без удвоения, temporality и buckets. Первый прогон поймал ошибочную конфигурацию smoke View:
для SDK 2.11.0 boundaries задаются в aggregation.options; после исправления smoke прошёл.
В браузере built UI загрузился, API вернул четыре точки и approximate quantiles, console errors отсутствовали.
Использованы установленные dev/transitive dependencies через symlink в распакованном пакете; clean npm install,
RN-устройства и нагрузочные измерения этим smoke не проверялись.

**Дальше:** T3 — run partitions, attribute predicates и versioned capture/replay; затем экспериментальные приложения
и ручное Observe/RN инструментирование на этом backend. Новая metric visualization относится к T4–T5.


---

## 11 ноября 2026 — performance T3: run partitions и capture/replay

**Чтобы** проводить A–F на воспроизводимых данных, **делаем** минимальное сохранение отдельных запусков до
экспериментальных приложений. Пользователь смержил T1/T2; новая ветка `step-performance-run-capture` создана от
актуального `origin/master` (`046d1c8`), без переписывания предыдущих веток.

**Изменено:**
- `--capture-dir` / `OBSERVE_CAPTURE_DIR`, `RunCapture` и `/api/performance/runs`: создать/перечислить/прочитать/
  finalize запуск. Run manifest содержит experiment/variant/platform, source availability, clock/calibration
  records, external artifact hashes, counts, schema и правила получения dedup keys из исходных OTLP-полей.
- `x-observe-run-id` выбирает изолированный partition целого OTLP batch; unknown/disabled run не попадает
  молча в live store. Авторизация ingest прежняя; управление/запросы run защищены UI Basic auth. Tagged данные
  не обучают live detector и не зависят от eviction обычных MemoryStorage/MemoryMetricStorage.
- Span/metric run queries: пагинация, total/truncated/nextOffset, byte budget, allowlisted typed equality
  predicates на resource и атрибуты одной observation. Нельзя собрать совпадение из разных spans одного trace.
- На диске исходные decompressed JSON/protobuf bytes (включая неизвестные поля), sequence/hash inventory,
  атомарная публикация/fsync, финальный marker. Gzip transport bytes и HTTP credentials не сохраняются.
  Точные request retries не создают новые файлы; эквиваленты JSON/protobuf дедуплицируются при replay.
- `replayRun()` создаёт свежие изолированные stores, проверяет schema/hash/counts/inventory и отклоняет
  повреждение/несовместимость. `exportRun()` переносит frozen archive в новую папку; `hashArtifact()` позволяет
  связать Lighthouse/profile/native report по хешу. External artifact bodies остаются отдельно.
- Незавершённый archive имеет status=incomplete; `coverage=received-requests-only` явно ограничивает смысл
  finalized. Producer omissions задаются incompleteReasons. Pending files не считаются принятыми запросами.
  Per-run queue и filesystem lock защищают запись/finalize; после crash stale lock требует проверки владельца
  перед удалением, read-only replay доступен без снятия lock.

**Проверено:** 755 passed, 4 skipped (real-model e2e), typecheck backend/UI и production build.
Четыре mutation checks поймали отключение raw hash validation, request dedup, final count validation и замену
AND-предикатов на OR; исходники восстановлены. Тесты покрывают concurrent writes/retries/finalize, detached
buffers, restart/incomplete recovery, разные runs с одинаковыми IDs/intervals, atomic conflict rejection,
raw unknown fields, corruption, limits, auth, pagination и отсутствие загрязнения live stores/detector.

**Packed e2e:** `e2e/run-capture.mjs <extracted-package> --serve`: реальные TracerProvider/MeterProvider и upstream
JSON/protobuf serializers через gzip → 2 изолированных runs → restart collector → export → два replay с одинаковыми
counts/stats/buckets. По 1 span и 1 histogram point на run, 4 raw request records, live spans/points=0. Built UI
загрузился в браузере; run API, predicate и buckets проверены из page context; console errors=0.
Packed artifact `/private/tmp/observe-t3-mi1iupyr/package`; dependencies подключены symlink к установленным
node_modules, clean npm install и физические RN-устройства не проверялись. Первый npm pack упёрся в недоступный
npm cache; повтор с временным cache прошёл. Публикация версии не выполнялась.

**Ограничения:** bounded local MVP (64 MiB/run, 10k raw requests, 200k decoded observations, 10 MiB/request);
каждый append/query валидирует replay всего run. Это решение для небольших замороженных экспериментов, без
заявлений о throughput. Existing UI показывает live dataset; run timeline/comparison относится к T4/T5.

**Дальше:** начать экспериментальное приложение и ручное Observe инструментирование поверх T1–T3, проверить
Node/browser source contracts, затем ранний RN bootstrap/native feasibility. UI T4/T5 расширять на полученных
captures, внешние отчёты связывать через manifest. Новых исследовательских спецификаций для старта не требуется.


---

## 11 ноября 2026 — первый эксперимент C и ручной Observe helper

**Чтобы** проверять UI на настоящих данных приложения, **делаем** первый вертикальный срез C после merge T3
(`f977d38`). Ветка монорепозитория `step-performance-hook-experiment` создана от свежего master. Само React-приложение
находится в ранее созданном отдельном Git repo `../performance-observability`, не в Observer frontend.

**Observe:** новый opt-in `next-observe/performance`, только OTel API, без Next/DOM/React internals и SDK bootstrap.
Явные interaction handles/context, `measureSync` для callback-body, статический source site, work/interaction
histograms в секундах. Disabled не получает instruments/clock/spans; diagnostic даёт selected-work spans;
production_like оставляет interaction spans/events и aggregates. Возврат значений/promise/cleanup identity и
throw сохраняются. Completion idempotent, late work выполняется без attribution; async context передаётся явно.
Next peer сделан optional для standalone entry; Next-specific API остаются прежними. Новых зависимостей нет.

**Приложение C:** Vite + React production profiling build, baseline/degraded/optimized вычисляют одинаковый результат
через 16/240/1 избыточных чистых проходов. useMemo callback обёрнут helper, explicit handle приходит от действия;
Profiler actualDuration — scalar, commitTime — marker; layout-effect отмечается отдельно. Completion — Profiler
onRender callback, не paint/INP. StrictMode/compiler off, источники и точные build artifact hashes записаны в run
manifest. App-local trace/metric SDK/exporters отправляют с run header. Disabled сохраняет независимые harness
samples без OTel bootstrap/export. Finish останавливает SDK до finalize, отдельно измеряет flush/shutdown; экспортная
ошибка оставляет run incomplete. `tools/report.mjs` делает детерминированный nearest-rank отчёт из выбранного frozen
capture, не складывая overlap/cumulative checkpoints и не выдавая actions одного run за независимые runs.

**Проверено:** 108 Observe tests, typecheck/build; 4 mutations (disabled collection, explicit parent, units,
idempotent completion) пойманы, исходники восстановлены. В приложении workload result test и mutation, меняющая
optimized result, пройдены; production build/typecheck. Установлен настоящий packed Observe tarball
`/private/tmp/observe-hook-packed-ie8xbt6s/next-observe-0.4.0.tgz`, затем выполнен browser smoke.

Финальная browser matrix `hook-smoke-1794430016062`: 3 variants × 3 modes × 3 actions; diagnostic = 6 spans/3 metric
points; production_like = 3 spans/3 points; disabled = 0 OTLP requests/spans/points и 3 независимых samples. Histogram
count=3, parent context корректен, результаты workload совпадают; console errors=0. Коммитимый
`tools/browser-smoke.js` воспроизводит проверки через Playwright page. Искусственный HTTP 400 на traces оставил
run incomplete и показал ошибку; оба SDK shutdown вызываются даже при отказе одного. Первый такой smoke выявил
неполную cleanup при trace shutdown rejection — исправлено и проверено повторно.

Export/replay реального degraded run сохранил counts/stats; два report outputs побайтно совпадают. Все 18 build
artifact hashes/sizes сверены с dist. UI просмотрен в браузере. Начальные ошибки smoke (favicon, ранний DOM wait,
отсутствующая parent-папка export) исправлены; это не ошибки измеряемого workload. Vite нового приложения
зафиксирован на 8.3.8 после audit; audit установленного app dependency tree = 0. Исходный monorepo Vite не менялся.
`npm ci --ignore-scripts --offline` проверяет воспроизводимую установку и возвращает file-зависимость после tarball smoke.
Порт 4318 был занят чужим процессом; тест использовал свободные 51311/51340. Тестовые серверы остановлены.

**Границы:** это первый рабочий source/pipeline slice T6/T9 и C, не завершение conference acceptance или T10.
Profiling artifact одинаков для modes; stripped/ordinary production comparison, независимые repeated/counterbalanced
runs, CPU/memory/queue/drop accounting, React attempt→commit identity и native endpoints ещё нужны. Публикация
npm не выполнялась. Новый experiment repo пока локальный, remote не настроен; TASK.md сохранён как исходный brief.

**Дальше:** независимые repeated runs/report protocol и привязка external harness samples, затем run timeline/
comparison UI T4/T5 на реальных captures; ранний RN bootstrap/native feasibility. Не переносить сбор в Observer UI.


---

## 11 ноября 2026 — Observer: просмотр performance runs и внешнего сравнения

**Чтобы** видеть результаты C в продукте, **делаем** первый экран `/performance` на реальных 27 frozen runs.
Ветка `step-performance-runs-ui` создана от свежего master `d616c6f` (Observe helper уже смержен).
Инструментирование остаётся в Observe/приложении; математический отчёт и warmup policy остаются в harness.

**UI:** run list, variant/mode filters, явный report selector, ссылки с точными run IDs, source/clock/build metadata,
paginated spans/events/links и typed metric points. Сравнение показывает externally computed median-of-run-medians
и диапазон run medians, число measured actions и ограничения. Для выбранного run отдельно видны 5 measured +
2 excluded warmup; raw OTLP сохраняет все 7. Disabled-run с пустым OTLP получает реальные external samples из
отчёта; отсутствие телеметрии не превращается в нулевую latency. При отказе повторной integrity-проверки UI скрывает
cached report/derived samples, Refresh восстанавливает их только после успеха.

**Backend:** отдельный read-only `PerformanceReports`, generic contract `observe.performance-report/v1`, features /
report list/detail API. CLI `--performance-report-dir` / env OBSERVE_PERFORMANCE_REPORT_DIR требует capture directory.
Schema/finite values/ordered quantiles/unique membership, bounded stream reads, sample/protocol/manifest hashes,
variant/mode/protocol associations и raw OTLP replay проверяются до выдачи. Это integrity/association checks, а не
доказательство статистической корректности чужого producer. API защищён UI Basic auth, старые routes/contracts и
StorageAdapter не менялись. Run/report типы выделены в browser-safe модули с backend schema type checks: Node-код
receiver/storage не попадает в UI bundle. Новых зависимостей нет.

**External adapter:** отдельная ветка experiment repo `step-observer-report-export` добавляет
`tools/observer-report.mjs`; он валидирует frozen session старым pinned decoder, публикует typed summary и
hash-addressed protocol/sample artifacts вне исходного archive. Источники/manifest/протокол старой сессии не
редактировались. Для session hook-repeats-03 использован сохранённый T3 tarball
`/private/tmp/observe-t3-mi1iupyr/package`: новый backend закономерно меняет fingerprint harness.

**Проверено:** полный Observer test run — 764 passed, 4 skipped; backend/UI typecheck и production build.
Новые tests покрывают hashes, raw OTLP corruption, schema/empty/zero semantics, group membership, association,
limits, auth, disabled feature API и CLI flags. Четыре mutations (artifact hash, manifest hash, run association,
zero-vs-missing formatting) обнаружены. Финальная проверка mutations запускалась от passing baseline с исключённым
HTTP-тестом, чтобы sandbox port permissions не создавали ложный положительный результат; источники восстановлены.
Внешний experiment repo сохранил 6 passing tests.

**Packed/browser:** `e2e/performance-runs.mjs <package> <captures> <reports> --serve` на финальном artifact
`/private/tmp/observer-runs-ui-final-sdwda06e/package`: 27 runs / 9 groups, disabled captures пусты при реальных sample
counts, diagnostic raw spans=14 и metric points=3. Built Performance page проверен в браузере: фильтры 9→3→1,
переход по run link/reload, source/observations, warmup label, disabled feature state. Искусственный HTTP 400 на
report refetch скрыл cached table и selected sample stats; после снятия отказа Refresh восстановил данные.
Healthy navigation после проверки — console errors=0; ошибки намеренного HTTP 400 ожидаемы. Скриншот просмотрен.
Зависимости tarball smoke подключены symlink к установленным node_modules, clean install tarball не проверялся.
Тестовые серверы остановлены. npm publish не выполнялся.

**Дальше:** richer run timeline/tracks, metric bucket/exemplar navigation и дальнейшие экспериментальные источники;
RN/native feasibility остаётся ранним отдельным шагом. Это первый UI increment T4/T5/T8, без заявления о прохождении
conference release gate, fleet-scale throughput, causal critical path или статистической значимости различий.

### 11 ноября — Performance run timeline: action → hook и исходные события

В той же ветке `step-performance-runs-ui` продолжен первый UI increment: выбранный archived run теперь имеет
явный trace selector с `trace` в URL, дерево interval spans, кликабельные event markers и raw source details.
Показываются все captured interactions, включая warmup; disabled-run не получает выдуманную шкалу из external samples.
Profiler actualDuration/commitTime остаются атрибутами события. Parentage не объявляется causal critical path;
выравнивание Unix clocks разных источников явно не верифицировано. Observe instrumentation не менялась.

**Backend:** run-isolated `GET /api/performance/runs/:id/traces` строит полный индекс после integrity replay,
пагинирует по 1–1000 traces; detail `/traces/:traceId` ограничен 2,000 spans / 16 MiB span JSON с total/truncated
и missing-parent count in view. Он не использует legacy recursive waterfall sorting, поэтому циклы не зависают
и не исчезают. UI Basic auth и run isolation сохранены. При integrity-refetch error cached timeline скрывается.

**Layout:** exact source nanoseconds вычитаются до Number conversion, legacy millisecond projection явно подписана.
Нулевые spans остаются нулевыми (point marker), orphan/cyclic components видны; duplicates, missing parents и
out-of-span events считаются явно. Traversal итеративный, проверена цепочка 12,000 spans. Это tree/event projection,
без calibrated native tracks, metric overlay, zoom/virtualization и без закрытия conference release gate.

**Проверено:** 773 tests passed, 4 skipped; backend/UI typecheck и production build. Новые 9 tests покрывают 101 ns,
exact events, zero/legacy/empty, cycles/orphans/deep chains/cross-trace IDs, внеинтервальные events, full index,
run isolation, pagination/detail truncation и HTTP auth. Четыре mutations пойманы: Number conversion до subtraction,
пропуск cyclic components, удаление events, отключение traceId filter. Mutation runs исключали HTTP test, чтобы
sandbox port failures не давали ложного результата; все источники восстановлены, focused suite и build повторены.

**Packed/browser:** финальный `/private/tmp/observer-timeline-final-8jp22njo/package`, расширенный
`e2e/performance-runs.mjs` на frozen hook-repeats-03: 27 runs / 9 groups, diagnostic 7 traces × 2 spans,
parent-child, commit events и exact source timestamps; disabled — 0 traces. В браузере проверены 2 bars / 2 events,
выбор обоих совпадающих timestamps, span resource/source details, URL/reload, disabled external 5 measured +
2 excluded warmup, скрытие cached timeline при намеренном HTTP 400 и восстановление после Refresh.
Browser обнаружил перекрытие layout-effect/commit markers; исправлено вертикальными event lanes без смещения
временной позиции, оба события затем выбраны обычными pointer clicks. Screenshot просмотрен. Намеренные 400 и
первоначальный неверный тестовый run ID дали ожидаемые console errors; успешная навигация не дала page errors.
Tarball dependencies подключены symlink к установленным node_modules; clean install не проверялся.
Оба временных packed smoke сервера остановлены после проверки process command; npm publish не выполнялся.

**Дальше:** metric bucket/exemplar navigation и дальнейшие источники для экспериментов; calibrated tracks и ранняя
RN/native feasibility остаются отдельными незакрытыми пунктами плана.

### 11 ноября — Histogram buckets и exemplar → archived trace/span

После merge #94 (`8e1bf21`) создана свежая ветка `step-performance-metric-evidence`. Следующий небольшой T5 increment
добавляет раскрываемый metric inspector на Performance page: source interval/checkpoint, unit/temporality,
Gauge/Sum values, Histogram count/sum/min/max, explicit bucket intervals/counts и relative-count bars.
Границы buckets — lower-exclusive / upper-inclusive; infinity tails явно подписаны. Count/int64 строки не теряют
точность выше 2^53, BigInt используется для геометрии. Отдельные cumulative checkpoints не объединяются.

Approximate p50/p75/p90/p95/p99 используют существующий `metric-query.ts` и показывают containing-bucket bounds
с source min/max, когда они заданы. Unbounded tails получают unavailable estimate; empty distribution,
no-recorded-value flag и count/sum-only point различаются. Исходные resource/scope/attributes остаются доступны.
Exemplars показывают исходные time/value/filtered attributes и ссылку в **тот же run** на trace/optional span.
Нулевой/отсутствующий trace ID не создаёт ссылку; trace-only reference не придумывает span. Выбранный captured span
подсвечивается и раскрывается по `span` URL parameter, в том числе после reload. Отсутствующий span в bounded
response обозначен явно; нет fallback в live dataset или другой run. Смена run/trace сбрасывает старый span.
Exemplars не объявляются полной population или causal metric overlay.

Observe, OTLP receiver, storage и их контракты в этом шаге не менялись; новых dependencies нет.

**Проверено:** полный Observer suite — 778 passed, 4 skipped; backend/UI typecheck и production build.
5 новых tests покрывают upstream-serialized histogram, interval boundaries, exact large counts, zero/empty bars,
раздельные checkpoint counts, approximate bounds/unbounded/missing semantics, valid/zero/absent exemplar IDs,
zero/int64/nonfinite value tokens. Четыре mutations (округление count, приём zero trace ID, zero→missing,
неверная lower boundary) обнаружены; исходники восстановлены, focused tests и build повторены.

**Packed/browser:** `/private/tmp/observer-metric-evidence-5m7h73u_/package`, dependencies через symlink к
установленным node_modules, без clean install. Новый `e2e/metric-evidence.mjs` начинает с upstream serializer fixtures,
добавляет явно синтетические OTLP exemplar/edge cases и отправляет их через packed HTTP receiver/capture:
10 metric points, 7 histogram checkpoints, 5 exemplars, отдельный empty run. Это не экспериментальные measurements.
Браузер проверил distribution/count 10 и 20 раздельно, count 9007199254740993, missing/empty/aggregate/unbounded,
5 exemplar cards / 4 valid links, span selection+reload, trace-only/absent-reference states, missing span/trace,
run isolation и сброс span при смене trace. Screenshot inspector просмотрен. Healthy navigation: page errors=0;
missing-trace/run-isolation проверки закономерно вызывают HTTP 404.

Тот же artifact прошёл `e2e/performance-runs.mjs` на неизменённом реальном hook-repeats-03 archive/report:
27 runs / 9 groups, diagnostic 3 histogram points → 3 bucket tables / 3 quantile tables, exemplars=0 честно показаны;
report selection и external 5 measured / 2 excluded warmup сохранены. Старые captures, sample artifacts и pinned
analysis не редактировались. Оба временных сервера остановлены после проверки process command;
синтетический capture удалён smoke cleanup. npm publish не выполнялся.

**Дальше:** перейти к следующему экспериментальному источнику по плану и раннему RN/native feasibility.
Metric window aggregation/aligned overlays, source/device filtering, calibrated/native tracks и оставшиеся
conference acceptance gates по-прежнему открыты; текущая визуализация — per-point evidence browsing.

### 11 ноября — Native bootstrap feasibility, целевой стенд iPhone

Merge #95 подтверждён (`ce5c771`). Вместо следующего расширения Observer начат ранний T6 gate в отдельном
experiment repo: app-local `native/bootstrap.js`, runtime-port probe, сериализованный lifecycle/flush/shutdown
helper и standalone Metro iOS entry. Observe performance helper переиспользуется через его настоящий public entry;
SDK/provider/transport принадлежат экспериментальному приложению, receiver/storage/UI остаются отдельными.
Новый RN SDK package и перенос instrumentation в Observer не требуются.

**Стенд:** пользователь подтвердил только iPhone. На Mac выбран Command Line Tools, полного Xcode нет; JDK,
Android SDK и adb отсутствуют. Приоритет физического gate изменён на iOS. Native host/подпись/сборка пока не созданы;
инструменты системы не устанавливались. Android остаётся отдельным неподтверждённым вариантом.

**Feasibility:** pinned Metro 0.88 + RN Babel preset/transformer 0.88 собирают iOS bundle для SDK 2.11.0 /
exporters 0.222.0; BasicTracerProvider dependency объявлен явно. Использован установленный Node 24.11.1:
Metro исключает текущий default Node 25. npm после установки сообщает zero vulnerabilities. Это не pin RN runtime:
сам RN/Hermes host ещё отсутствует. 331 source modules включают browser fetch delegates и не включают Node-platform
реализации. Bundle выполняется в Node VM с явно переданными web-standard ports и numeric timer handles, без DOM,
Node process APIs, Buffer/crypto. Metro добавляет собственный process.env stub. Проверка VM не доказывает RN globals.

Адаптер явно проверяет clocks/transport ports, не регистрирует global SDK/context manager, сохраняет async parentage
через explicit interaction. Disabled не инициализирует SDK и не трогает clocks/export; код SDK всё ещё входит в bundle.
Diagnostic/production_like сохраняют прежнюю семантику. Trace queue ограничена 256 spans / batch 64; drop accounting
и metric cardinality accounting не измерены. Lifecycle port нужно привязать к RN AppState; доставку при suspension/
termination не обещаем. Export errors sticky, оба shutdown ожидаются, active slot освобождается после cleanup.
Native frames/input, calibrated clock uncertainty и физический Hermes не подменяются моделированием.

**Проверено:** 13 experiment tests pass, web typecheck/production build pass. Новые 7 cases покрывают missing ports,
backwards/nonfinite clocks, Hermes presence отдельно от native support и очередь lifecycle/manual/shutdown на deferred
providers: order, rejection recovery, unsubscribe failure, idempotence. Три mutations (clock monotonicity,
serialization, release cleanup) пойманы, источники восстановлены; tests/build повторены.

**Packed pipeline/browser:** `tools/native-preflight.mjs` против сохранённого packed Observer
`/private/tmp/observer-metric-evidence-5m7h73u_/package`. Две overlapping actions после await, раздельные roots/body
parents, errors/events: diagnostic 4 spans, production_like 2; по 4 metric streams × 3 cumulative checkpoints
(12 points, не 12 новых observations). Disabled 0 exports; trace HTTP 400 оставляет run incomplete, metric shutdown
всё равно завершён, session можно открыть заново. Финальные bundle/map/receipts/raw captures:
`.../T/native-bootstrap-preflight-WdwO61`; SHA bundle
`375506c7540088860c547b09611f2e1dd2b93325961286e0b678644f076f859f`, lockfile
`b8dbef12d68657c6785d94a462006e4c7c43b932608c53a49623576bc314aadc`.
Receipt прямо фиксирует physicalDevice=false, nativeFrames=unavailable, calibration=unverified, queueDrops=null.
Browser подтвердил timeline/event/error, cumulative count=1/checkpoint, disabled empty и failure incomplete;
healthy page errors=0, screenshot просмотрен. Ранние pilots выявили нужду в RN Babel transformer и node_modules
fallback для file dependency; они исправлены. Неверная начальная harness-проверка суммы cumulative checkpoints
заменена проверкой отдельных streams. Старые frozen web captures/reports не редактировались.

Observer runtime в этом шаге не менялся, монорепо содержит только status/plan/log. Отдельный experiment repo
содержит код и validation notes, commit `6434d89`; remote у него пока отсутствует. Оба временных preflight
collectors остановлены после проверки process commands; raw evidence оставлена. npm publish не выполнялся.

**Дальше:** pinned RN/Hermes iOS host + полный Xcode/platform support/signing и физический release run на iPhone.
Сначала runtime/transport/lifecycle/clock availability gate, затем JS scheduling-lateness/native-driven animation
и независимо проверенные Instruments/XCTest cadence/hitch evidence. CADisplayLink не объявлять presentation proof;
T6/T7 и D/E/F acceptance остаются открытыми. Инструкции следующего gate записаны в experiment `native/README.md`.

### 12 ноября — RN iOS host и реальный Release Simulator gate

Merge #96 подтверждён (`e6812ab`). В отдельном experiment repo добавлен официальный RN 0.88.0 / React 19.3.0
host: AppRegistry, iOS project/workspace, runtime/export screen, AppState lifecycle port и controller
create → shutdown → verify → finalize. Instrumentation остаётся app-local, Observe helper переиспользуется через
public entry; receiver/storage/UI — отдельный процесс. В монорепо меняются только docs, Observer runtime не тронут.

Пользователь установил Xcode и выбрал Simulator вместо физического iPhone. Xcode 26.3 (17C529), выделенный
Simulator iPhone 17 Pro, runtime сообщает iOS 26.3.1. System Ruby 2.6 не смог собрать gems против нового SDK;
установлен keg-only Ruby 3.3.13, Bundler 4.0.23, gems хранятся в ignored vendor/bundle. CocoaPods установил 86 pods;
Gemfile.lock/Podfile.lock сохраняются. Для доступных bottles обновлены brew metadata, установлены libyaml/OpenSSL4/
CA certificates; исходные глобальные OpenSSL3 links восстановлены. System Ruby/default PATH не заменены;
Apple account/signing team не настраивались. Для Simulator используется CODE_SIGNING_ALLOWED=NO.

**Проверено:** 19 experiment tests pass, web typecheck/production build pass, native plist/project lint pass.
Шесть новых controller cases проверяют input identity/origin до side effects, shutdown перед finalize, corrupted
parentage, failed shutdown без повторного вызова/finalize, control HTTP failure без SDK init и Simulator provenance.
Три mutations (убрать parent check, проглотить shutdown failure, убрать identity validation) пойманы; код восстановлен,
tests повторены. Host Metro 0.87.3 выбран настоящим RN CLI plugin; standalone preflight остаётся на Metro 0.88.0.
Production host bundle/macOS Hermes compiler и restricted-JS controller model также прошли; модель явно помечена
restricted-js-host-model и не подменяет следующий native результат.

**Реальный native run:** Xcode Release compile/link прошёл; финальная пересборка включает source identity с npm/Ruby/
pod lockfiles, native config и фактически импортированным Observe helper. Приложение установлено и запущено на
Simulator. Hermes обнаружен, все required runtime ports доступны без дополнительных polyfills. Три свежих процесса
одного Release artifact: disabled 0 OTLP requests / 0 spans / 0 metric points; diagnostic 4 spans / 4 points;
production_like 2 spans / 4 points. Histogram points — четыре отдельных streams с count=1, не сумма checkpoints.
Две overlapping actions после await сохраняют разные trace roots/body parents, controlled error и completion marker.
Все три archives finalized только после shutdown и проверок. Disabled сохраняет UI/runtime/control traffic.

Session `reports/ios-simulator-1794439442864` хранит screenshots, query snapshots, raw archives, matching source
manifest body, build log и hashes executable/embedded bundle/plist/backend. Source SHA
`2c79fd59ad5639e961f0891bfd0673b2dab15bb31dbec67f930db3c7f176afa0`; embedded bundle SHA
`786176d9c7b514fd04afb36694bbb694bb862b70ee346ce39d8b52a7a44a0b12`. Built .app сохранён в ignored reports.
Packed backend `/private/tmp/observer-metric-evidence-5m7h73u_/package` использует symlink к установленным dependencies,
не clean install. Browser проверил actual Simulator metadata, diagnostic timeline/event/parentage, disabled empty,
production-like 2/4; fresh diagnostic page errors=0. Экран Simulator с receipt просмотрен.

npm audit: 4 low findings в CLI/deepmerge path, предложенный forced downgrade CLI несовместим с host pin;
force fix не применялся. Старые frozen web sessions не менялись, npm publish не выполнялся. Временный VM collector
остановлен после проверки process command; Simulator и loopback collector `127.0.0.1:4319` оставлены для просмотра.

Experiment repo: local commit `c819f2a` на `step-ios-host`; remote пока отсутствует. Commit hook сообщил, что AI review
недоступен/истёк timeout, и продолжил по своему fail-open правилу; hooks не обходились.

**Дальше:** JS scheduling-lateness/native-driven animation workload в host, независимый iOS cadence/hitch source.
Simulator закрывает функциональный bootstrap gate; физический Release/signing, suspend/resume/export-failure delivery,
calibrated clocks, native input/frames и drop accounting требуют отдельных проверок. T6/T7 и D/E/F conference
acceptance остаются открытыми; durations из этого smoke не используются как performance/overhead результат.

### 12 ноября — Независимый native callback cadence при JS stall

Merges #97/#98 подтверждены в master (`af9c4ed`). В отдельном experiment repo добавлен app-local Objective-C++
CADisplayLink source через проверенный RN 0.88 interop. Main/common run loop сохраняет native callback/display/target
timestamps без JS dispatch/export на callback. Новый `cadence` scenario расширяет прежний JS workload; старые
scheduling/bootstrap остаются доступны. Instrumentation/aggregation/OTel exporter принадлежат app, collector/storage
и Observer UI — отдельному процессу. Монорепо меняется только в docs. Контракт: [native cadence](research/performance-observability/IOS_NATIVE_CADENCE.md).

Native buffer ограничен 1024 records, overflow counter явный; session IDs/generation защищают разные captures.
Background/invalidated module останавливают source. Monotonic deadline 8 s проверяется tick/stop плюс scheduled cleanup;
это не hard real-time гарантия при заблокированном main loop. Первое expiry-only self-check не прошло до создания
experiment capture; проверки deadline усилены. Финальная native проверка реальными bridge methods отклоняет duplicate
start/wrong-session stop, получает expired, открывает Settings Simulator и возвращается для настоящего background stop,
затем проверяет restart. Настройки не менялись. Self-check выполняется вне measured workload первого idle-disabled run.

Clock model сохраняет 7 JS/native ping pairs до и 7 после, epoch anchors и body bracket. Intersect native-minus-JS
offset bounds при constant-offset assumption; несовместимые endpoints отклоняются. Interior callback засчитывается,
только если весь возможный диапазон его JS-time строго внутри body. Transport half-width не является полной clock
uncertainty: precision/drift остаются неизвестными. Native timestamp tracks/epoch alignment не объявляются точными.

**Проверено:** 33 experiment tests pass, web typecheck/build pass, Xcode native Release compile/link pass. Новые tests
покрывают seconds/source/raw bounds, partial/drop/unsupported rejection, несовместимые clocks, strict interior test,
handshake clocks и missing-module cleanup. Три mutations (игнорировать drops, заменить bounds на midpoint,
принять несовместимые clocks) пойманы; исходники восстановлены, full tests повторены.

Финальная session `reports/ios-cadence-1794441662289`: 6 свежих процессов одного Release artifact,
idle/blocked × disabled/diagnostic/production_like. Native callbacks idle 50/51/51, blocked 74/74/74;
внутри blocked body при принятой модели — 24/25/24 callbacks, buffer drops=0 во всех runs. Это не доказательство
zero dropped frames/producer losses. Disabled 0 OTLP requests, diagnostic 2 spans/4 metric points, production_like
1/4; JS delay count=16, native interval count=callbacks−1. Native raw sums совпали с OTLP seconds; native deadline/
stop bounds/source attributes проверены. Raw acquisition independent of JS; агрегирование/export выполняется через JS
после сбора. SDK histogram reporting times не являются исходными callback timestamps.

Source SHA `82e7c41ad512dfd0b587c047705a7c1f993109084179d1088f456fd727ce68d8`; native executable SHA
`0f24380dfb4b67ee2cabeaed5baf0d20eb7fcc92477e1d70ea644ab53569df98`; embedded bundle SHA
`928b8ff93094451871c5b6cec5483c3e99e55c586bfa4f562f18eef0d289b01a`. Matching source body, .app snapshot, raw
archives, clock/native receipts, screenshots, build/backend hashes/log сохранены. Packed backend прежний, installed
dependencies symlinked, не clean install. Browser проверил selected work/root timeline, отдельные JS/native histograms,
count=73 и explicit buckets в выбранном diagnostic run, ios.cadisplaylink/proxy raw attributes, disabled empty;
fresh diagnostic page errors=0. Screenshot native UI просмотрен. Временный artifact receiver закрыт.

Регрессии на том же artifact: `ios-scheduling-1794441745819` (6 conditions), `ios-bootstrap-1794441761192` (3 modes)
pass; raw captures и matching identity сохранены. Старые web sessions не менялись. Experiment commit `70e69cf` локален,
remote пока отсутствует. AI review hook сообщил unavailable/timeout и сам продолжил fail-open; hooks не обходились.
Новых pods/JS dependencies, публикаций, physical-device signing/account changes нет. Collector/Simulator оставлены.

**Дальше:** независимая Instruments/XCTest hitch/presentation проверка с исходными system artifacts; physical Release/
signing и повторные matched-device runs. CADisplayLink здесь — callback cadence proxy. Native input, compositor frames,
hitches и полноценная calibration остаются открытыми; T7 закрыт частично, D/E/F не объявляются conference-complete.

### 11 декабря — Semantic replay для Predictboard

Локальный прототип добавляет `next-observe/semantic` и опциональный `--semantic-db` в коллектор.
Полные чеки состояния ограничены 64 КиБ и связываются с существующим ID сессии Predictboard и OTLP trace ID.
SQLite проверяет предыдущий чекпоинт и монотонный номер в одной транзакции, защищая историю от дубликатов
и записей с пропущенными предшественниками. Тайл Semantic в Observer показывает сцену и открывает replay
в стенде Predictboard. Replay воспроизводит строки из чекпоинта.

Стенд использует синтетические данные и детерминированное уточнение требований. Браузерный сценарий
проверил генерацию таблицы, смену фильтра, replay обеих сцен, связь с OTLP trace, два согласованных
feedback, видимый конфликт, ручное утверждение задачи и экспорт чекпоинта, Markdown и JSON. Backend
и SDK проверены из двух локально упакованных tarball. Код основной интеграции Predictboard в этот прогон
не входил.

**Дальше:** проверка для нескольких пользователей и вкладок, долговременная политика хранения,
универсальные адаптеры рендеринга и отдельная оценка реального AI-провайдера для анализа требований.

### 11 декабря — Вкладка задач и боковая навигация

Консолидация в Semantic открывает черновик в отдельной вкладке Tasks. Утверждённая задача получает
готовый промпт с критериями и абсолютными ссылками на чекпоинты текущего Observer. Markdown и JSON
доступны в карточке. Навигация на широком экране располагается слева, на узком раскрывается кнопкой.

**Проверено:** Vitest и typecheck, сборка npm-архива, затем Playwright на распакованной версии с временной
SQLite. Прогон проверил переход от отзыва к задаче, утверждение, привязку промпта к источнику, clipboard,
сохранение ссылки при перезагрузке и мобильное меню.

### 11 декабря — Посещаемость на Overview

Overview показывает записанные сессии и уникальные браузеры за выбранное окно. Predictboard вычисляет
отдельный идентификатор браузера из существующего cookie и связывает его с сессией в одной транзакции.
Связка хранится отдельно от экспортируемых чекпоинтов. Сессии без связки считаются отдельно.
Проверено через API и Playwright на распакованном архиве с окнами 5 минут и 1 час.

### 11 декабря — Сравнение посещаемости по периодам

Overview сравнивает два последовательных окна одинаковой длины. Карточки показывают текущие итоги,
предыдущие итоги и относительное изменение, когда есть база для сравнения. График переключается между
сессиями и браузерами и сопоставляет одинаковые интервалы внутри каждого окна. Браузеры и сессии
дедуплицируются по всему окну для карточек и отдельно по каждому интервалу для графика.

### 11 декабря — Длинные периоды и фильтр приложения

Overview принимает окна 7, 30 и 90 дней, год и произвольный диапазон до пяти лет. Для выбранной
даты браузер передаёт местные полуночи как точные UTC-границы. События на следующей полуночи
относятся к следующему дню. Фильтр сервиса сопоставляется с идентификатором приложения при подсчёте
записанной посещаемости и применяется к обоим периодам. В Playwright проверены второй app, 30 дней,
23-часовой день перехода на летнее время в Вене и диапазон с включённым последним днём.

### 11 декабря — Экран разбора семантической сессии

Semantic показывает первый промпт или маршрут, время, длительность и число отзывов. Индекс сессий
поддерживает поиск по промптам и маршрутам, фильтр приложения и период. Timeline разделяет отправку
промпта, ответ Studio, отрисовку, ошибки, навигацию и отзывы. В Conversation склеиваются части диалога,
а Details показывает выбранный чекпоинт. Replay ведёт на выбранный момент приложения. Отзывы
вынесены на собственную вкладку, сохранён переход к задачам. Проверены поиск с кириллицей, история
Studio, ссылки replay, экспорт чекпоинта, сохранение выбора сессии и мобильная раскладка.

### 11 декабря — Переиспользуемый Timeline

Семантическая лента использует локальные `Timeline` и `TimelineItem` из `components/ui`. Вертикальная
линия связывает маркеры событий, выбранный чекпоинт выделен и по-прежнему открывает replay.

### 11 декабря — Раскрытие событий Timeline

Клик или Enter раскрывает событие на месте. В строке показываются записанный текст и компоненты
чекпоинта, а также действия replay, перехода к деталям и диалогу.

### 11 декабря — GitHub и локальный кодящий воркер

У утверждённой задачи появились отдельные действия для публикации GitHub issue и запуска Kitana.
Локальная очередь хранит статусы в SQLite. Kitana использует подписку через Codex CLI либо Claude CLI.
Воркер применяет изменения к исходникам в отдельном checkout, проверяет их и показывает локальный
коммит. Браузерный тест использует тестовый GitHub CLI и проверяет исправление синтетического бага
через авторизованный Codex.

### 11 декабря — Закрытие шага step-semantic-replay

**Проверено перед коммитом:** typecheck обоих пакетов; Vitest — `next-observe` 112 тестов, `next-observer`
794 (4 пропущены: настоящая модель). Мутационные проверки: снятое условие «предшественник и следующий номер»
в `SemanticStore.append` роняет тест на дыры и повторы; лимит чекпоинта, поднятый вчетверо, роняет тест
на 64 КиБ. E2E на упакованных tarball в чистой папке (`next-observe` ставится без `next`, нужен только
`/semantic`): рекордер записал три чекпоинта, коллектор с `--semantic-db` отдал сессию, ленту по порядку,
индекс сессий и `recordedVisits` в Overview; чекпоинт с чужим предшественником — 409; `/tasks` открывается.

**Дальше:** подключение на проде требует поддержки Next 15 в `next-observe` (peer `next >= 16`, правило
`'use observe'` только для Turbopack); классификация людей и ботов поверх сессий (план predictionmarkets,
этап H).

### 11 декабря — Действия пользователя в ленте Semantic

Приложение может записать явное действие: `action: { type, componentId?, payload: { label, … } }` с причиной
`action`. В ленте такое событие получает вид `action` («User action», своя иконка), а подписью становится
`payload.label`. Автоматические снимки состояния (`view-changed`) по-прежнему показываются как «State changed»
без подписи. Схема чекпоинта не менялась: `action.payload` уже допускался.

**Проверено:** Vitest 795 (4 пропущены: настоящая модель), typecheck; мутация — без новой ветки `kind`
тест на действия падает. E2E: коллектор из tarball, Predictboard из ветки `feat/observer-actions` в `next dev`.
Клики по ссылкам на площадку («Opened Polymarket at 100%»), ползунок сценария в Studio
(«2027 NBA Champion: Polymarket: San Antonio Spurs → 40% (market 21%)») и сброс сценария пришли в ленту
как «User action» с этими подписями.
