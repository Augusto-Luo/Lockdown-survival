#!/bin/bash
set -eu
cd -- "$(dirname -- "$0")"

python_path="$(command -v python3 || true)"
if [[ -z "$python_path" ]] || { [[ "$python_path" == /usr/bin/python3 ]] && ! /usr/bin/xcode-select -p >/dev/null 2>&1; }; then
    printf '没有找到可用的 Python 3。请安装 Python 3 后再双击 start.command。\n' >&2
    exit 1
fi

# dist/ is a snapshot: rebuild whenever the source, map or assets changed after it was built,
# otherwise an old map keeps loading after a new export.
needs_build=0
if [[ ! -f dist/index.html ]]; then
    needs_build=1
elif [[ -d src ]] && [[ -n "$(find src public index.html vite.config.js package.json -newer dist/index.html -not -name .DS_Store -print -quit 2>/dev/null)" ]]; then
    needs_build=2
fi

if [[ "$needs_build" != 0 ]]; then
    if ! command -v npm >/dev/null 2>&1; then
        if [[ "$needs_build" == 1 ]]; then
            printf '缺少 dist/ 构建，且没有找到 npm。请安装 Node.js 20.19+ 后重试，或下载 Release 中的预构建包。\n' >&2
            exit 1
        fi
        printf '源码或地图比 dist/ 新，但没有找到 npm，继续使用旧构建。\n' >&2
    else
        if [[ "$needs_build" == 1 ]]; then
            printf '首次运行：正在安装依赖并构建，可能需要几分钟……\n'
        else
            printf '源码或地图已更新：正在重新构建……\n'
        fi
        if [[ ! -d node_modules ]]; then
            npm ci
        fi
        npm run build
    fi
fi

exec "$python_path" scripts/serve.py --open
