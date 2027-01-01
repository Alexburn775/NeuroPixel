# NeuroPixel 0.5 · Материалы для независимого аудита

Объект проверки — [снимок 0.5](https://github.com/Alexburn775/NeuroPixel/tree/dc9b6734013429ae6a441efb98c005daa021ff35), 96 файлов. Все они лежат в корне этого архива и его подкаталогах на исходных местах. Файл AUDIT-START.md и каталог audit/0.5 добавлены поверх снимка для проверки. Код продукта не менялся. Технический аудит в AUDIT.md и REPORT.html относится к 0.2.

## Начало работы

1. Откройте [README.md](README.md), [RESULTS-0.5.md](RESULTS-0.5.md), [DEDUP.md](DEDUP.md), [MIX.md](MIX.md) и [карту проекта](audit/0.5/MAP.md).
2. Найдите цепочку от ввода до восстановления в container.cjs. Проверьте селектор, форматы и кодеки отдельно. Не расходуйте контекст модели на Base64 в wasm/np2.json или сводный historical-text.json. Их обрабатывают инструменты.
3. Проверьте, что исследуется нужная ревизия. Если доступен GitHub, независимо сравните снимок с коммитом выше. Самопроверка в ZIP подтверждает внутреннюю согласованность. Подписи издателя нет.
4. После чтения скриптов выполните проверки в отдельной рабочей копии без секретов. Сначала запускайте короткие проверки. Не меняйте объект проверки до фиксации результатов.
5. Отделяйте опубликованные числа от собственных повторов. Вердикт составьте по [заданию](audit/0.5/REVIEW.md).

Все команды ниже запускаются из корня распакованного архива. Для статической проверки достаточно Python 3.10+. Использовались Python 3.12.16 и Node.js 24.24.0 в Linux. Базовые тесты работают без сети, npm install и GPU.

## Проверка и восстановление версий

    python audit/0.5/verify.py
    python audit/0.5/verify.py --smoke
    python audit/0.5/verify.py --export 0.4 ../np04
    python audit/0.5/verify.py --export 0.5 ../np05
    python audit/0.5/measurements.py > measurements.csv

Без параметров verify.py пересчитывает SHA-256 исходных файлов и идентификаторы деревьев Git для девяти состояний. Он не запускает код продукта. Ключ --smoke дополнительно собирает HTML, повторяет тесты и воспроизводит большой PNG с DEDUP во временном каталоге. Временный каталог не обеспечивает изоляцию процесса. Скрипт не устанавливает пакеты. [Журнал контрольного запуска](audit/0.5/verification.log) сохранён отдельно.

Ключ --export создаёт новый каталог. Возможные версии: init, 0.1, 0.2, pce, 0.3, 0.4-core, 0.4, 0.5-core, 0.5. Версия 0.5 восстанавливает ровно 96 файлов без аудитных дополнений. Это снимки файлов, без .git и авторских метаданных. Полная история коммитов доступна в GitHub. Все старые байты собираются из неизменённых файлов 0.5 и 41 исторического текстового объекта. Список файлов, хеши, коммиты и сообщения находятся в [snapshots.json](audit/0.5/snapshots.json).

## Короткое независимое воспроизведение

    node cli.cjs info Demo-DEDUP-100MB.png
    node cli.cjs unpack Demo-DEDUP-100MB.png restored-versions.bin
    node lab/versions.cjs . DEDUP reproduced.png
    node audit/0.5/controls.cjs
    node worker-test.cjs --full
    python lab/browser_test.py
    python lab/browser_versions.py

Два последних скрипта требуют Playwright и Chromium. При необходимости передайте путь к Chromium первым аргументом. Для пересборки wasm/np2.json в копии нужны POSIX shell и Zig 0.13.0. Сначала сохраните эталонные байты, затем вызовите sh wasm/build.sh и node build.cjs. Сравните результаты с исходниками. Для запуска приложения компилятор не нужен.

## Долгие проверки и внешние наборы

    node lab/versions.cjs ../np04 AUTO
    node lab/versions.cjs ../np05 AUTO
    node lab/stage5.cjs ../np04 corpora AUTO shift edited splice unique log mix04 photos
    node lab/stage5.cjs ../np05 corpora AUTO shift edited splice unique log mix04 photos telemetry
    python audit/0.5/verify.py --corpora corpora
    node lab/stage5.cjs ../np05 corpora DEDUP enwik8
    node lab/stage5.cjs ../np05 corpora AUTO enwik8
    node lab/stage4.cjs ../np05 corpora canterbury AUTO
    node lab/stage4.cjs ../np05 corpora calgary AUTO

Сначала экспортируйте версии и подготовьте наборы. Для загрузки и одновременного запуска матрицы 0.2 используйте lab/reproduce.py по README. Если нужны только файлы, вызовите команду ниже при разрешённом доступе к сети в новом каталоге corpora. Она использует зафиксированные URL из lab/reproduce.py. Проверьте условия соответствующих корпусов и доступность источников.

    python -c "import sys,pathlib; sys.path.insert(0,'lab'); import reproduce as r; [r.get(g,pathlib.Path('corpora')/('' if g=='enwik8' else g)) for g in r.urls]"

После загрузки обязательно проверьте локальные файлы ключом --corpora. Ожидаются 38 позиций, 37 различных SHA-256. Корпуса в архив не включены. Внешний PAQ8L также не включён, его источник и ожидаемая контрольная сумма указаны в README. Для повторения прошлых этапов запускайте их скрипты в соответствующей версии, иначе значение AUTO или MAX будет зависеть от нового кода.

Полный AUTO 0.5 на enwik8 включён в список как новый эксперимент. В сохранённых данных 0.5 есть только отдельный прогон DEDUP для enwik8. Не объявляйте эту строку результатом AUTO. Проводите длительные замеры по одному и сохраняйте входные и выходные хеши, время, пиковую память, точные команды и сведения о машине.
