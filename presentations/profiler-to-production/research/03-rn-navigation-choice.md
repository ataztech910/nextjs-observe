# Выбор навигации для расследования 02

Проверено 19 ноября 2026. Это **кандидат для сборки**, не подтверждённая работоспособность
на нашем Simulator и не результат исследования lifecycle.

## Исходная среда

Существующий `performance-observability/native/host` использует React 19.3.0, React Native 0.88.0,
Hermes и New Architecture. В исходниках и зависимостях workspace готовый React Navigation stack
не найден. Есть ранее собранный iOS host, но добавление native-модулей потребует новой сборки;
замены одного JS bundle для этого недостаточно.

## Кандидат: React Navigation 7, native stack

Предлагаемые фиксированные версии для первой изолированной проверки:

| Пакет | Версия | Основание |
| --- | --- | --- |
| `@react-navigation/native` | 7.5.2 | npm metadata: React ≥ 18.2; React Native `*` |
| `@react-navigation/native-stack` | 7.21.0 | npm metadata: native `^7.5.1`, screens ≥ 4 и safe-area-context ≥ 4 |
| `react-native-screens` | 4.30.1 | metadata `latest` на момент проверки; документация 4.x указывает Fabric 4.26+ для RN 0.84+ |
| `react-native-safe-area-context` | 5.11.1 | metadata `latest` на момент проверки; peer dependencies React и RN указаны как `*` |

Metadata означает только, что заявленные peer ranges не противоречат React 19.3/RN 0.88;
`*` **не является подтверждением сборки или работы на iOS**. Все четыре версии необходимо
закрепить в отдельном lockfile и проверить вместе. Следить за конкретной версией `screens` и
конфигурацией Fabric, а не переносить поведение с другой архитектуры или версии.

Источники: [React Navigation: Getting started](https://reactnavigation.org/docs/getting-started/),
[native stack](https://reactnavigation.org/docs/hello-react-navigation/),
[react-native-screens: таблица совместимости](https://github.com/software-mansion/react-native-screens/blob/main/README.md).
Значения npm `version` и `peerDependencies` проверены командой `npm view` для перечисленных версий.

## Ожидаемый lifecycle — гипотеза для проверки

При переходе A → B в stack A может остаться mounted, чтобы сохранить состояние. Но это **не
доказывает**, что его UI продолжает перерисовываться или что effects остаются активными:
это зависит от версии, опций navigator/screens и фактической конфигурации. React Navigation 8.x
дополнительно описывает paused screens; не переносим это поведение на выбранную 7.x-сборку без
проверки. См. [navigation lifecycle](https://reactnavigation.org/docs/navigation-lifecycle/) и
[lifecycle 8.x](https://reactnavigation.org/docs/8.x/navigation-lifecycle/).

Перед экспериментом в одном функциональном запуске фиксируем:

1. Mount/unmount и focus/blur A и B при переходах A → B → A.
2. Продолжаются ли события модели и какие именно updates/render происходят в A, пока виден B.
3. Состояние списка, выбранного заказа и позицию после возврата.
4. Версию navigator/screens, настройки detach/freeze и поведение в реальной запущенной сборке.

Это проверка lifecycle, не доказательство влияния A на производительность B. Если A не выполняет
лишнюю работу, не добавляем её искусственно ради заранее выбранного ответа.

## Минимальная изоляция

- Подготовить отдельную копию iOS host **в папке этого доклада**, с собственными JS-зависимостями,
  lockfile, Podfile.lock/Pods и своим bundle ID; исходный host и workshop не менять.
- Установить и зафиксировать перечисленные версии, затем выполнить iOS autolinking/`pod install`
  и новую Simulator native build. Перед использованием подтвердить, что новые Pods действительно
  вошли в собранное приложение. Метаданные исходного host не выдавать за identity новой сборки.
- Добавить только два экрана и функциональный сценарий A → B → A. Не создавать заранее нагрузку,
  систему отчётности или CI до проверки навигации и наблюдаемого lifecycle.
- Сохранить реальные версии, lockfiles, команды, вывод сборки и функциональные события. Если установка,
  Pods или сборка не сработают, зафиксировать конкретную ошибку и не говорить о совместимости как о факте.

## Результат подготовки host — 19 ноября 2026

Изолированная копия находится в `hidden-screen-host/`; исходный host не менялся. У неё
собственные `package-lock.json`, `Podfile.lock`, Pods и bundle ID
`dev.observability.hiddenscreen`. Ruby 3.3 и установленный набор gems использованы из
существующего host без установки gems в него. JavaScript-пакеты установлены отдельно.

- `npm install --no-audit --no-fund` завершился успешно; версии закреплены в lockfile.
- `bundle exec pod install` завершился успешно: autolinking обнаружил `RNScreens 4.30.1`
  и `react-native-safe-area-context 5.11.1`.
- `xcodebuild` собрал Release для iOS Simulator с New Architecture и Hermes.
- Приложение установлено и запущено на симуляторе PerformanceLab-iPhone (iOS 26.3).
  Maestro прошёл `hidden-screen-host/navigation-smoke.yaml`: Home → Details → Home,
  каждый экран проверен на видимость.

Это только проверка установки, сборки и простого перехода. Mount/unmount, focus/blur,
работа скрытого экрана, сохранение состояния и влияние на производительность ещё не
измерены. Для эксперимента сначала нужен функциональный сценарий и проверка lifecycle.
Лог текущей локальной сборки: `/private/tmp/hidden-screen-build.log` (временный файл).

