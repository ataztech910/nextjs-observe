# Streaming: существующие трейсы в Chrome DevTools Performance

Скриншоты сняты 2026-11-21. Новые измерения не запускались. Открыты исходные `artifacts/trace-module.json` и `artifacts/trace-async.json`, записанные скриптом `research/streaming-lighthouse-trace.mjs`.

Просмотрщик — настоящий Chrome DevTools, `devtools://devtools/bundled/inspector.html`, панель Performance. Версия установленного браузера просмотра по `Browser.getVersion`: **Chrome/157.0.8103.79**. В метаданных исходных записей указан **HeadlessChrome/157.0.0.0**; полного patch-номера записывавшего браузера в этих метаданных нет. Версию просмотрщика не следует приписывать исходной записи.

## Измеренные события

Время ниже отсчитывается от `navigationStart` соответствующего HTTP-документа. Длительность — `dur` исходного события, а не время ожидания загрузки, гидратации или полной готовности приложения.

| Вариант | Событие | Начало от navigationStart | Длительность |
| --- | --- | ---: | ---: |
| module | `EventDispatch`, type `click` | 748.412 ms | 0.102 ms |
| module | `v8.evaluateModule`, URL `/client.js` | 3008.135 ms | 2.266 ms |
| async | `v8.evaluateModule`, URL `/client.js` | 36.001 ms | 2.524 ms |
| async | `EventDispatch`, type `click` | 745.000 ms | 1.594 ms |

DevTools называет запуск **Evaluate module**. В Summary длительности округлены до **2.27 ms** и **2.52 ms**, для клика module — **0.10 ms**. URL `/client.js` виден во всплывающей подсказке выбранного события на увеличенных снимках. Это начало выполнения модуля, не момент установки всех обработчиков.

Начало записи предшествует navigationStart на 8.432 ms для module и 4.516 ms для async. От начала всей записи соответствующие координаты: module click 756.844 ms, module evaluate 3016.567 ms; async click 749.516 ms, async evaluate 40.517 ms. Поэтому нельзя смешивать линейки записи, навигации и округлённые значения `performance.now()`. Машинная выписка с исходными timestamp и SHA-256 файлов — `trace-facts.json`.

## Что видно в интерфейсе

- В обеих записях есть filmstrip, Network, Frames, **Interactions**, Main, Thread pool и GPU. Клик не отсутствует: в Interactions есть короткая полоса, а на Main доступно исходное `Event: click`.
- В раннем кадре module уже видны `Small catalog`, кнопка `Price: low to high`, исходный список и `Loading recommendations`. Отдельный снимок `module-filmstrip.png` раскрывает этот кадр через штатное наведение на filmstrip. В исходном трейсе всего четыре Screenshot-события; повторяющиеся миниатюры не означают непрерывную видеозапись.
- На module-overview виден длительный промежуток до всплеска работы около 3 s. **Main не пустой**: есть начальная работа браузера, короткие задачи, клик и другая активность. Утверждение здесь конкретнее: выполнение `/client.js` начинается только около 3 s, уже после раннего клика. Загрузка и компиляция модуля видны раньше и не равнозначны его выполнению.
- На async тот же модуль выполняется в начале навигации. Снимок async-zoom показывает Evaluate script, затем выбранное Evaluate module и следующие Function call. Не следует называть все эти соседние события запуском `/client.js`: выбран именно `v8.evaluateModule` с нужным URL.
- Insights показывает **LCP 0.04 s, INP 10 ms, CLS 0** для module и **LCP 0.04 s, INP 72 ms, CLS 0** для async. Это показатели именно импортированных trace-записей, не Lighthouse-отчётов. Хороший INP сам по себе не доказывает выполнение сортировки: в module обработчик измерительного probe также получает клик, но клиентский модуль ещё не запущен.

Существующий `research/streaming-lighthouse-result.json` отдельно фиксирует итог действия: module — `sortedMs: null`, `statusAtEnd: Original order`; async — `sortedMs: 747`, `statusAtEnd: Sorted by price`. Эти факты взяты из сохранённого probe-отчёта, а не выведены из длительности EventDispatch. Профиль показывает порядок событий; сам по себе он не доказывает корректность бизнес-действия.

## Передаваемые снимки

Все PNG — прямые снимки интерфейса размером 1440 × 1000, без дорисованных полос, подписей или изменения данных трейса.

- `module-overview.png` — весь интервал записи, filmstrip, дорожки, Insights; в Summary выбран поздний Evaluate module.
- `module-zoom.png` — увеличение около 3 s; выбран Evaluate module, раскрыта подсказка `/client.js`.
- `module-click.png` — увеличение около раннего клика; выбран Event: click, видна полоса Interactions.
- `module-filmstrip.png` — общий вид с раскрытым ранним кадром каталога.
- `async-overview.png` — весь интервал async, выбран ранний Evaluate module.
- `async-zoom.png` — увеличение раннего запуска с подсказкой `/client.js`.

Масштаб, выбор исходных событий и границы окна менялись только в просмотрщике. Для точного выбора использован API самого DevTools TimelinePanel; исходные события не заменялись и не редактировались. Карточки, генератор и файлы колоды в рамках этой задачи не менялись.
