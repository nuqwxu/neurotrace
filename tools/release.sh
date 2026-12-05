#!/bin/sh
# Выпуск версии NEUROTRACE. Запуск из корня репозитория, когда все изменения уже закоммичены:
#   sh tools/release.sh
#
# Номер версии — 1.0.N, где N — порядковый номер коммита в main (git rev-list --count).
# Скрипт сам делает коммит «Версия 1.0.N» — его номер и есть N, поэтому один и тот же
# номер стоит везде: в подвале сайта, в ссылках на CSS/JS (?v=1.0.N, сброс кэша
# GitHub Pages), в теге v1.0.N на этом коммите и в релизе на GitHub.
# (Короткий SHA для этого не годится: коммит не может содержать собственный SHA.)
set -e

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Сначала закоммитьте изменения: git status показывает незакоммиченные файлы" >&2
  exit 1
fi

N=$(( $(git rev-list --count HEAD) + 1 ))
V="1.0.$N"

sed -i '' -E "s/const VERSION = \"[0-9a-z.]+\";/const VERSION = \"$V\";/" js/ui.js
for f in index.html tests.html; do
  sed -i '' -E "s#(src|href)=\"((js|css|tests)/[a-z0-9/]+\.(js|css))(\?v=[0-9a-z.]+)?\"#\1=\"\2?v=$V\"#g" "$f"
done

git add js/ui.js index.html tests.html
git commit -q -m "Версия $V"

# Проверка: номер в файлах = номер этого коммита
test "$(git rev-list --count HEAD)" = "$N" || { echo "Номер коммита не совпал с версией $V" >&2; exit 1; }
git tag -a "v$V" -m "NEUROTRACE $V"
echo "Версия $V"
