#!/bin/sh
# Проставляет номер версии: в подвал (VERSION в js/ui.js) и в ссылки на CSS/JS,
# чтобы браузер не брал старые файлы из кэша после обновления сайта.
# Запуск из корня репозитория: sh tools/release.sh
set -e
V=$(git rev-parse --short HEAD)
sed -i '' -E "s/const VERSION = \"[0-9a-z]+\";/const VERSION = \"$V\";/" js/ui.js
for f in index.html tests.html; do
  sed -i '' -E "s#(src|href)=\"((js|css|tests)/[a-z0-9/]+\.(js|css))(\?v=[0-9a-z]+)?\"#\1=\"\2?v=$V\"#g" "$f"
done
echo "Версия $V"
