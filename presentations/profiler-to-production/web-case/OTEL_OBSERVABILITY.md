# От профиля к наблюдению за действием

18 ноября 2026. Для доклада используем OpenTelemetry и backend с поддержкой нужного OTLP signal/protocol.
Собственный инструмент — экран примера, не предмет архитектурной экскурсии.

## История для зрителя

1. Browser/React profile объясняет, почему конкретное действие задерживается.
2. Выбираем метрику этого действия и оставляем измерение в приложении.
3. Передаём наблюдение и контекст через OTel в совместимый backend.
4. После релиза сравниваем поведение по версии, платформе и нужным сегментам.
5. При регрессии получаем сигнал и возвращаемся к диагностике; за разбор отвечает человек/команда.

OTel не выбирает границы hydration/готовности и не гарантирует, что любой SDK соберёт их автоматически.
Лабораторный Playwright/Maestro workflow и постоянная app instrumentation дополняют друг друга.
Histogram и OTLP exporter — [стандартные возможности OTel](https://opentelemetry.io/docs/languages/js/exporters/);
имя метрики и action attributes ниже — наши custom names, не готовая semantic convention.

## Что реально сделано на этом шаге

Сохранённые browser Event Timing значения endpoint pilot переданы настоящим Node OTel SDK через
OTLP/HTTP в существующий backend на отдельном :4351. В источнике выбраны именно наблюдения нажатия,
а не Profiler duration или effect wall. Приложение/Observe и UI runtime не изменялись.

| Поле | Значение |
| --- | --- |
| Metric | `talk.ui.interaction.duration`, histogram, unit `s` |
| Action | `ui.action=catalog.expand` |
| Source | `measurement.source=browser-event-timing` |
| Variant | `experiment.variant=interleaved` / `batched` |
| Environment | `deployment.environment.name=lab` |
| Evidence mode | `talk.observation.mode=retained-pilot-replay` |
| Service | `talk-layout-observations` |
| Export demo version | `pilot-export-v1` — не версия приложения |

Backend принял 1 HTTP request / 2 metric points. Для каждого проверены имя, ресурс, unit,
count 1 и sum: 0.120 / 0.096 s, с соответствием исходным 120 / 96 ms.
Raw OTLP сохранён backend-архивом; [полученный результат](otel-delivery-proof.json) сохранён в Git.
Run: `otel-pilot-1795037446093`.

**Это proof of delivery сохранённых lab-данных**, не новое измерение и не live production RUM.
SDK timestamps отражают время экспорта, исходные клики были раньше. Не строим из этого исторический
график кликов. Одна compiled fixture имеет две конфигурации; не называем их двумя production releases.
Spans, parentage и trace IDs для browser durations не выдумывались. Backend показывает histogram quantiles,
но count 1 не позволяет обсуждать population p95 или стабильный выигрыш.

Пример кода, относящийся к выполненному экспорту:

```js
histogram.record(eventMs / 1000, {
  'ui.action': 'catalog.expand',
  'measurement.source': 'browser-event-timing',
  'experiment.variant': variant,
});
```

Для production app версия должна означать реальный app release. Дальше потребуются реальная сборка
наблюдений в приложении, политика выборки/доставки, подходящие ограниченные dimensions и достаточно данных.
Не прикрепляем raw user ID или interactionId как metric dimensions. Смена endpoint требует явно сохранять смысл метрики.

## Посмотреть и повторить

- В презентации: http://127.0.0.1:4349/#step=slide-05 — вместо прежней архитектурной карточки.
- Backend: http://127.0.0.1:4351/performance?run=otel-pilot-1795037446093
- [Настоящий screenshot метрик](figures/otel-backend-metrics.png).
- [Экспортирующий скрипт](export-otel-pilot.mjs).

Из корня `web-case/`, Node 24, при запущенном backend на :4351:

```sh
node export-otel-pilot.mjs
```

Скрипт использует уже установленные зависимости соседнего `performance-observability`, создаёт новый run,
экспортирует replay двух observations и проверяет архив через query API. Новых пакетов не установлено.
Backend запущен существующим `performance-observability/tools/collector.mjs`; capture directory —
`web-case/artifacts/otel-captures`. Это локальная лабораторная конфигурация, не production deployment recipe.
Файлы попыток и `latest-otel-proof.json` лежат в игнорируемой `artifacts/`.

Первая проверка `otel-pilot-1795037382317` обратилась к live metric storage и не нашла tagged points:
они намеренно записываются только в архив запуска. Raw request был принят и остался в незавершённой попытке.
Проверку исправили на существующий run metrics API, backend не меняли. Новый run выше полностью сверили
и finalized; ранний не выдаём за успешную верификацию или новый performance-run.

## Что ещё должно стать показом

Повторные пары layout ещё не выполнены. App-owned постоянное наблюдение, сравнение реальных релизов
и regression alert остаются следующими этапами. На слайде этот workflow явно обозначен как to build.
Не называть финализированный OTLP-архив доказательством ускорения или готовой measurement culture.
