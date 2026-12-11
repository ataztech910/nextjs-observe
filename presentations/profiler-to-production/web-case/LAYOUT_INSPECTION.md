# Короткий React render, дорогой browser layout

18 ноября 2026. Одна диагностическая страница на вариант, не принятый before/after benchmark.

## Сцена и изменение

SSR-каталог из 120 текстовых карточек. После подключения React пользователь нажимает
«Expand cards to full width». `useLayoutEffect` подгоняет ширину карточек к контейнеру.
Это контролируемый учебный пример DOM-паттерна, не production incident.
Нет sleep, пустого вычислительного цикла или лишних проходов ради задержки.
Каждая карточка получает одну запись ширины; число карточек по результатам не увеличивали.

Interleaved:

```tsx
for (const row of rows) row.style.width = `${container.offsetWidth}px`;
```

Batched:

```tsx
const width = container.offsetWidth;
for (const row of rows) row.style.width = `${width}px`;
```

Один production profiling JS artifact, переключается конфигурация. Для каждой из 120 карточек
проверены одинаковые текст, порядок, конечные ширина (720 px) и высота.

## Наблюдения

React 19.3.0, Chrome 157.0.8103.79, headless 1280×800, CPU slowdown 4×,
без запрошенного сетевого ограничения. По одной странице/нажатию, общий browser process,
tracing включён. StrictMode выключен; profiling build имеет собственную стоимость.

| Наблюдение | Interleaved | Batched |
| --- | ---: | ---: |
| Profiler actualDuration, update | 4.2 ms | 4.5 ms |
| Bracket layout effect, wall | 39.483 ms | 3.199 ms |
| Layout events внутри effect | 120 | 1 |
| Layout events после handler во всём записанном окне | 121 | 2 |
| Сумма wall duration этих Layout events во всём окне | 33.165 ms | 3.910 ms |

В batched остаётся layout после записей ширины: он включён в полное записанное окно,
не скрыт за коротким effect. Границы записи включают браузерную автоматизацию;
суммы не называем чистым пользовательским временем или CPU. Ошибок страницы нет, TypeScript check прошёл.

**Вывод шага:** render duration не описывает найденную browser layout работу.
Механизм виден, итог одинаковый. Стабильный выигрыш, INP, paint latency и performance budget
по этой одной паре не принимаем. Не утверждаем, что весь React DevTools скрывает effects.

## Основания и материалы

[React Profiler](https://react.dev/reference/react/Profiler) определяет actualDuration как render time.
[useLayoutEffect](https://react.dev/reference/react/useLayoutEffect) блокирует repaint своей работой.
[Chrome разбирает layout thrashing](https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing)
и группировку DOM reads/writes. Это источники механизма; числа выше получены на нашем примере.
Замена hook на useEffect сама по себе не объявляется универсальным исправлением.

- http://127.0.0.1:4350/layout?mode=interleaved
- http://127.0.0.1:4350/layout?mode=batched
- [Компонент](LayoutCase.tsx), [JSON наблюдений](layout-inspection-result.json).
- [DevTools: interleaved](figures/layout-interleaved.png), [DevTools: batched](figures/layout-batched.png).

Raw traces, app screenshots и однократный скрипт локально в игнорируемой `artifacts/layout-inspection/`.
Повторный запуск перезаписывает файлы; новую серию сохранять отдельно.
Git хранит вывод, JSON и настоящие скриншоты импортированных Chrome traces, не raw traces.

## Следующий маленький шаг

Посмотреть действие и выбрать browser endpoint ответа/paint, затем записать небольшой повторный протокол
до следующей серии. Текущие Profiler API observations не заменяют обещанный проход в самом React DevTools.
Это layout после действия, не стоимость SSR hydration. Mismatch и «Visible ≠ interactive» остаются
отдельными короткими объяснениями. Пример уже добавлен в визуальный deck как `mini-layout`.

[Endpoint и условия следующей серии](LAYOUT_COMPARISON_PLAN.md) записаны отдельно:
пилот подтвердил получение Event Timing нажатия.
19 ноября [повторная серия выполнена](LAYOUT_COMPARISON.md): 6/6 пар ниже, медианы 88 → 64 ms,
0 missing/invalid, одинаковый конечный результат. Это отдельные записи, не дополнение этих Chrome traces.
